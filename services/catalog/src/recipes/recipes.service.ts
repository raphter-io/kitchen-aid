import type { AccessTokenClaims } from "@app/contracts";
import { ApiError, withScope } from "@app/shared";
import { Inject, Injectable } from "@nestjs/common";
import pg from "pg";
import { nameCursor, readNameCursor } from "../cursors.ts";
import { insertItem } from "../items/items.service.ts";
import { actorOf } from "../stock/history.ts";
import { convert } from "../stock/quantities.ts";
import {
  type Creation,
  change,
  checkVersion,
  create,
  refuseArchived,
  updateRow,
} from "../writes.ts";
import type {
  ChangedRecipe,
  NewRecipe,
  Recipe,
  RecipeLine,
  RecipeQuery,
} from "./recipes.schemas.ts";

/** The ingredients of a revision `v`. */
const LINES = `ARRAY(
  SELECT json_build_object('itemId', l.item_id, 'name', ing.name, 'baseUnit', ing.base_unit_code,
    'quantity', l.entered_quantity, 'packagingId', l.packaging_id, 'packagingLabel', p.label,
    'unit', l.entered_unit_code, 'lossPercent', l.loss_percent,
    'netQuantity', l.net_quantity, 'grossQuantity', l.gross_quantity,
    'recipeId', (SELECT sub.id FROM recipes sub
      WHERE sub.item_id = l.item_id AND sub.archived_at IS NULL),
    'archived', ing.archived_at IS NOT NULL)
  FROM recipe_lines l JOIN items ing ON ing.id = l.item_id
  LEFT JOIN item_packagings p ON p.id = l.packaging_id
  WHERE l.revision_id = v.id ORDER BY l.position
)`;

// Built by the database, so that decimals reach JSON without going through text.
const RECIPE = `json_build_object(
  'id', r.id, 'itemId', i.id, 'name', i.name, 'categoryId', i.category_id,
  'baseUnit', i.base_unit_code, 'itemArchived', i.archived_at IS NOT NULL,
  'yieldQuantity', v.yield_quantity, 'method', v.method, 'isStocked', r.is_stocked,
  'lines', ${LINES}, 'revision', v.number, 'revisedAt', v.created_at,
  'actor', (SELECT actor FROM (SELECT ${actorOf("v")}) a),
  'archived', r.archived_at IS NOT NULL, 'version', r.version
) AS recipe
FROM recipes r JOIN items i ON i.id = r.item_id
JOIN recipe_revisions v ON v.recipe_id = r.id AND v.number = r.revision`;

const NAME = `i.name COLLATE "fr-x-icu"`;

/** How the kitchen makes its dishes. A recipe bears the name of the item that it makes. */
@Injectable()
export class RecipesService {
  readonly #pool: pg.Pool;

  constructor(@Inject(pg.Pool) pool: pg.Pool) {
    this.#pool = pool;
  }

  /** Sorted by name. An archived item takes its recipe with it. */
  async list(access: AccessTokenClaims, query: RecipeQuery) {
    const [afterName, afterId] = readNameCursor(query.cursor);
    const { rows } = await withScope(this.#pool, { establishmentId: access.establishment }, (db) =>
      db.query<{ recipe: Recipe }>(
        `SELECT ${RECIPE}
         WHERE (r.archived_at IS NOT NULL OR i.archived_at IS NOT NULL) = $1
           AND ($2::text IS NULL OR position(name_key($2) IN name_key(i.name)) > 0 OR EXISTS (
             SELECT FROM item_aliases a
             WHERE a.item_id = i.id AND position(name_key($2) IN name_key(a.alias)) > 0))
           AND ($3::uuid IS NULL OR EXISTS (
             SELECT FROM recipe_lines l WHERE l.revision_id = v.id AND l.item_id = $3))
           AND ($4::uuid IS NULL OR r.item_id = $4)
           AND ($5::text IS NULL OR (${NAME}, r.id) > ($5, $6::uuid))
         ORDER BY ${NAME}, r.id LIMIT $7`,
        [
          query.archived,
          query.search,
          query.ingredientId,
          query.itemId,
          afterName,
          afterId,
          query.limit + 1,
        ],
      ),
    );
    const recipes = rows.slice(0, query.limit).map((row) => row.recipe);
    const last = recipes.at(-1);
    return {
      recipes,
      nextCursor: rows.length > query.limit && last ? nameCursor(last.name, last.id) : null,
    };
  }

  get(access: AccessTokenClaims, id: string): Promise<Recipe> {
    return withScope(this.#pool, { establishmentId: access.establishment }, (db) =>
      readRecipe(db, id),
    );
  }

  /** What the recipe said over time, the latest first. */
  async revisions(access: AccessTokenClaims, id: string) {
    return withScope(this.#pool, { establishmentId: access.establishment }, async (db) => {
      await readRecipe(db, id);
      const { rows } = await db.query<{ revision: object }>(
        `SELECT json_build_object('revision', v.number, 'revisedAt', v.created_at,
           'actor', (SELECT actor FROM (SELECT ${actorOf("v")}) a),
           'yieldQuantity', v.yield_quantity, 'method', v.method, 'lines', ${LINES}) AS revision
         FROM recipe_revisions v WHERE v.recipe_id = $1 ORDER BY v.number DESC`,
        [id],
      );
      return rows.map((row) => row.revision);
    });
  }

  add(access: AccessTokenClaims, creation: Creation<NewRecipe>): Promise<Recipe> {
    const { itemId, newItem, isStocked = true, yieldQuantity, method, lines } = creation.body;
    if (newItem && !access.permissions.includes("item.create")) {
      throw new ApiError(403, "forbidden", "Adding the item needs item.create");
    }
    return create(this.#pool, access, creation, async (db) => {
      const made = newItem
        ? (await insertItem(db, access, { ...newItem, kind: "produced" })).id
        : await checkProduced(db, itemId as string);
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO recipes (establishment_id, item_id, is_stocked) VALUES ($1, $2, $3)
         RETURNING id`,
        [access.establishment, made, isStocked],
      );
      const id = rows[0]?.id ?? "";
      const revisionId = await addRevision(db, access, id, 1, yieldQuantity, method ?? null);
      await addLines(db, access, revisionId, lines);
      await refuseLoop(db, made);
      return readRecipe(db, id);
    });
  }

  /** Changing what the recipe says adds a revision, and leaves the previous ones alone. */
  update(access: AccessTokenClaims, id: string, body: ChangedRecipe): Promise<Recipe> {
    const { version, yieldQuantity, method, lines, isStocked } = body;
    return change(this.#pool, access, async (db) => {
      const recipe = checkVersion(await find(db, id), version);
      refuseHidden(recipe);
      const revised = yieldQuantity !== undefined || method !== undefined || lines !== undefined;
      const number = recipe.revision + (revised ? 1 : 0);
      if (revised) {
        const revisionId = await addRevision(
          db,
          access,
          id,
          number,
          yieldQuantity ?? recipe.yieldQuantity,
          method === undefined ? recipe.method : method,
        );
        if (lines) await addLines(db, access, revisionId, lines);
        else await copyLines(db, id, recipe.revision, revisionId);
      }
      await updateRow(db, "recipes", id, { is_stocked: isStocked, revision: number });
      if (lines) await refuseLoop(db, recipe.itemId);
      return readRecipe(db, id);
    });
  }

  archive(access: AccessTokenClaims, id: string, version: number): Promise<Recipe> {
    return change(this.#pool, access, async (db) => {
      refuseArchived(checkVersion(await find(db, id), version));
      await updateRow(db, "recipes", id, { archived_at: new Date() });
      return readRecipe(db, id);
    });
  }

  restore(access: AccessTokenClaims, id: string, version: number): Promise<Recipe> {
    return change(this.#pool, access, async (db) => {
      const recipe = checkVersion(await find(db, id), version);
      await checkProduced(db, recipe.itemId);
      await updateRow(db, "recipes", id, { archived_at: null });
      await refuseLoop(db, recipe.itemId);
      return readRecipe(db, id);
    });
  }
}

async function find(db: pg.PoolClient, id: string): Promise<Recipe | undefined> {
  const { rows } = await db.query<{ recipe: Recipe }>(`SELECT ${RECIPE} WHERE r.id = $1`, [id]);
  return rows[0]?.recipe;
}

export async function readRecipe(db: pg.PoolClient, id: string): Promise<Recipe> {
  const recipe = await find(db, id);
  if (!recipe) throw new ApiError(404, "not_found", "Nothing here has this id");
  return recipe;
}

/** Neither the recipe nor its item can be archived. */
export function refuseHidden(recipe: Recipe): void {
  refuseArchived({ version: recipe.version, archived: recipe.archived || recipe.itemArchived });
}

/** Only what is made here has a recipe. */
async function checkProduced(db: pg.PoolClient, itemId: string): Promise<string> {
  const { rows } = await db.query<{ kind: string }>(
    "SELECT kind FROM items WHERE id = $1 AND archived_at IS NULL",
    [itemId],
  );
  if (!rows[0]) throw new ApiError(400, "unknown_item", `No such active item (item ${itemId})`);
  if (rows[0].kind !== "produced") {
    throw new ApiError(400, "not_produced", "This item is bought: say that it is made here first");
  }
  return itemId;
}

async function addRevision(
  db: pg.PoolClient,
  access: AccessTokenClaims,
  recipeId: string,
  number: number,
  yieldQuantity: number,
  method: string | null,
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO recipe_revisions
       (establishment_id, recipe_id, number, yield_quantity, method, actor_id, actor_type)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [access.establishment, recipeId, number, yieldQuantity, method, access.sub, access.actor],
  );
  return rows[0]?.id ?? "";
}

async function addLines(
  db: pg.PoolClient,
  access: AccessTokenClaims,
  revisionId: string,
  lines: RecipeLine[],
): Promise<void> {
  const converted = await convert(
    db,
    lines.map(({ lossPercent: _, ...quantity }) => quantity),
  );
  const tooSmall = converted.find(({ base }) => Number(base) === 0);
  if (tooSmall) {
    throw new ApiError(
      400,
      "quantity_too_small",
      `Less than a thousandth of the base unit (item ${tooSmall.itemId})`,
    );
  }
  await db.query(
    `INSERT INTO recipe_lines (establishment_id, revision_id, position, item_id,
       entered_quantity, packaging_id, entered_unit_code, loss_percent, net_quantity,
       gross_quantity)
     SELECT $1, $2, l.position, l.item_id, l.entered, l.packaging_id, l.unit, l.loss, l.net,
       round(l.net / (1 - l.loss / 100), 3)
     FROM unnest($3::uuid[], $4::numeric[], $5::uuid[], $6::text[], $7::numeric[], $8::numeric[])
       WITH ORDINALITY AS l(item_id, entered, packaging_id, unit, loss, net, position)`,
    [
      access.establishment,
      revisionId,
      converted.map((line) => line.itemId),
      converted.map((line) => line.entered),
      converted.map((line) => line.packagingId),
      converted.map((line) => line.unit),
      lines.map((line) => line.lossPercent),
      converted.map((line) => line.base),
    ],
  );
}

const copyLines = (db: pg.PoolClient, recipeId: string, from: number, revisionId: string) =>
  db.query(
    `INSERT INTO recipe_lines (establishment_id, revision_id, position, item_id,
       entered_quantity, packaging_id, entered_unit_code, loss_percent, net_quantity,
       gross_quantity)
     SELECT l.establishment_id, $3, l.position, l.item_id, l.entered_quantity, l.packaging_id,
       l.entered_unit_code, l.loss_percent, l.net_quantity, l.gross_quantity
     FROM recipe_lines l JOIN recipe_revisions v ON v.id = l.revision_id
     WHERE v.recipe_id = $1 AND v.number = $2`,
    [recipeId, from, revisionId],
  );

/** A sauce cannot be made of itself, not even through another recipe. */
async function refuseLoop(db: pg.PoolClient, itemId: string): Promise<void> {
  const { rowCount } = await db.query(
    `WITH RECURSIVE used AS (
       SELECT $1::uuid AS item_id, false AS inside
       UNION
       SELECT l.item_id, true FROM used
       JOIN recipes r ON r.item_id = used.item_id AND r.archived_at IS NULL
       JOIN recipe_revisions v ON v.recipe_id = r.id AND v.number = r.revision
       JOIN recipe_lines l ON l.revision_id = v.id
     )
     SELECT FROM used WHERE inside AND item_id = $1`,
    [itemId],
  );
  if (rowCount) throw new ApiError(400, "recipe_loop", "This recipe would end up using itself");
}
