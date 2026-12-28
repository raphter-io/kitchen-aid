import type { AccessTokenClaims } from "@app/contracts";
import { ApiError, withScope } from "@app/shared";
import { Inject, Injectable } from "@nestjs/common";
import pg from "pg";
import { record } from "../journal/record.ts";
import type { Recipe } from "../recipes/recipes.schemas.ts";
import { readRecipe, refuseHidden } from "../recipes/recipes.service.ts";
import { seesCosts } from "../stock/costs.ts";
import { actorOf, readCursor, toPage } from "../stock/history.ts";
import { convert, happenedAt } from "../stock/quantities.ts";
import { checkZones, insert, reverse, usualZones } from "../stock/stock-movements.service.ts";
import { type Creation, change, create } from "../writes.ts";
import type {
  NeedsQuery,
  NewProduction,
  Production,
  ProductionQuery,
} from "./productions.schemas.ts";

/** What a quantity `$2` of recipe `$1` takes. An ingredient that is there twice is added up. */
const NEEDED = `
  SELECT l.item_id, min(l.position) AS position,
    round(sum(l.gross_quantity) * $2::numeric / v.yield_quantity, 3) AS quantity
  FROM recipes r
  JOIN recipe_revisions v ON v.recipe_id = r.id AND v.number = r.revision
  JOIN recipe_lines l ON l.revision_id = v.id
  WHERE r.id = $1 GROUP BY l.item_id, v.yield_quantity`;

/** `$1` tells whether the reader may see what things cost. */
const SELECT = `
  SELECT p.id, p.recipe_id AS "recipeId", p.revision, r.item_id AS "itemId", i.name,
    i.base_unit_code AS "baseUnit", p.quantity::float AS quantity, p.is_stocked AS "isStocked",
    p.occurred_at AS "madeAt", p.recorded_at AS "recordedAt",
    p.service_date::text AS "serviceDate", took.used,
    CASE WHEN $1 THEN took.cost::float END AS cost,
    EXISTS (SELECT FROM stock_movements m WHERE m.source_type = 'production'
      AND m.source_id = p.id AND m.reverses_id IS NOT NULL) AS cancelled,
    ${actorOf("p")}
  FROM productions p JOIN recipes r ON r.id = p.recipe_id JOIN items i ON i.id = r.item_id
  CROSS JOIN LATERAL (
    SELECT coalesce(json_agg(json_build_object('itemId', m.item_id, 'name', ing.name,
        'baseUnit', ing.base_unit_code, 'quantity', -m.quantity) ORDER BY m.id), '[]') AS used,
      CASE WHEN bool_and(m.unit_cost IS NOT NULL)
        THEN round(sum(-m.quantity * m.unit_cost), 4) END AS cost
    FROM stock_movements m JOIN items ing ON ing.id = m.item_id
    WHERE m.source_type = 'production' AND m.source_id = p.id
      AND m.movement_type = 'production_out' AND m.reverses_id IS NULL
  ) took`;

/** What the kitchen makes: its ingredients leave the stock, and the dish enters it. */
@Injectable()
export class ProductionsService {
  readonly #pool: pg.Pool;

  constructor(@Inject(pg.Pool) pool: pg.Pool) {
    this.#pool = pool;
  }

  /** What to take out for a given quantity, and what is missing. Changes nothing. */
  needs(access: AccessTokenClaims, recipeId: string, { quantity, packagingId, unit }: NeedsQuery) {
    return withScope(this.#pool, { establishmentId: access.establishment }, async (db) => {
      const recipe = await readRecipe(db, access, recipeId);
      refuseHidden(recipe);
      const made = await convertMade(db, recipe, { quantity, packagingId, unit });
      const { rows: lines } = await db.query(
        `WITH needed AS (${NEEDED}), present AS (
           SELECT s.item_id, sum(s.quantity) AS quantity
           FROM stock_at(now(), ARRAY(SELECT item_id FROM needed)) s
           WHERE $3 GROUP BY s.item_id
         )
         SELECT n.item_id AS "itemId", i.name, i.base_unit_code AS "baseUnit",
           n.quantity::float AS quantity, s.quantity::float AS stock,
           greatest(n.quantity - greatest(s.quantity, 0), 0)::float
             * CASE WHEN s.item_id IS NOT NULL THEN 1 END AS missing,
           (SELECT sub.id FROM recipes sub
             WHERE sub.item_id = n.item_id AND sub.archived_at IS NULL) AS "recipeId",
           i.archived_at IS NOT NULL AS archived
         FROM needed n JOIN items i ON i.id = n.item_id
         LEFT JOIN present s ON s.item_id = n.item_id ORDER BY n.position`,
        [recipeId, made, access.permissions.includes("stock.view")],
      );
      return { recipeId, revision: recipe.revision, quantity: Number(made), lines };
    });
  }

  /** Never refused because something is missing: a delivery can be recorded later. */
  record(access: AccessTokenClaims, creation: Creation<NewProduction>): Promise<Production> {
    const { recipeId, quantity, packagingId, unit, madeAt, zoneId, used } = creation.body;
    const time = happenedAt(madeAt);
    return create(this.#pool, access, creation, async (db) => {
      const recipe = await readRecipe(db, access, recipeId);
      refuseHidden(recipe);
      if (zoneId) await checkZones(db, [zoneId]);
      const made = await convertMade(db, recipe, { quantity, packagingId, unit });
      const taken = await whatWasUsed(db, recipe, made, used);
      const isStocked = creation.body.isStocked ?? recipe.isStocked;
      if (!isStocked && taken.length === 0) {
        throw new ApiError(400, "nothing_to_record", "Nothing was used and nothing is kept");
      }

      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO productions (establishment_id, recipe_id, revision, quantity, is_stocked,
           occurred_at, actor_id, actor_type)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [
          access.establishment,
          recipeId,
          recipe.revision,
          made,
          isStocked,
          time,
          access.sub,
          access.actor,
        ],
      );
      const id = rows[0]?.id ?? "";
      const source = { type: "production" as const, id };
      const usual = await usualZones(db, [recipe.itemId, ...taken.map(({ itemId }) => itemId)]);
      if (taken.length > 0) {
        const out = taken.map(({ itemId, base }) => ({
          itemId,
          zoneId: usual.get(itemId) ?? null,
          quantity: `-${base}`,
          transferId: null,
          source,
        }));
        await insert(db, access, "production_out", time, out);
      }
      if (isStocked) {
        const dish = {
          itemId: recipe.itemId,
          zoneId: zoneId ?? usual.get(recipe.itemId) ?? null,
          quantity: made,
          transferId: null,
          totalPrice: await costOf(db, id),
          source,
        };
        await insert(db, access, "production_in", time, [dish]);
      }
      await record(db, access, {
        action: "added",
        subject: { type: "production", id, name: recipe.name },
        occurredAt: time,
        lines: { production: id },
      });
      return readProduction(db, access, id);
    });
  }

  async list(access: AccessTokenClaims, query: ProductionQuery) {
    const { rows } = await withScope(this.#pool, { establishmentId: access.establishment }, (db) =>
      db.query<Production & { madeAt: Date }>(
        `${SELECT}
         WHERE ($2::uuid IS NULL OR p.recipe_id = $2)
           AND ($3::timestamptz IS NULL OR (p.occurred_at, p.id) < ($3, $4::uuid))
         ORDER BY p.occurred_at DESC, p.id DESC LIMIT $5`,
        [seesCosts(access), query.recipeId, ...readCursor(query.cursor), query.limit + 1],
      ),
    );
    const page = toPage(rows, query.limit, (row) => row.madeAt);
    return { productions: page.rows, nextCursor: page.nextCursor };
  }

  get(access: AccessTokenClaims, id: string): Promise<Production> {
    return withScope(this.#pool, { establishmentId: access.establishment }, (db) =>
      readProduction(db, access, id),
    );
  }

  /** Puts everything back at once: the ingredients in, the dish out. */
  cancel(access: AccessTokenClaims, id: string): Promise<Production> {
    return change(this.#pool, access, async (db) => {
      const { cancelled, name, madeAt } = await readProduction(db, access, id);
      if (cancelled) {
        throw new ApiError(409, "already_cancelled", "This production is already cancelled");
      }
      await reverse(db, access, "source_id", id);
      await record(db, access, {
        action: "cancelled",
        subject: { type: "production", id, name: name as string },
        occurredAt: madeAt as Date,
        lines: { production: id },
      });
      return readProduction(db, access, id);
    });
  }
}

async function readProduction(
  db: pg.PoolClient,
  access: AccessTokenClaims,
  id: string,
): Promise<Production> {
  const { rows } = await db.query<Production>(`${SELECT} WHERE p.id = $2`, [seesCosts(access), id]);
  if (!rows[0]) throw new ApiError(404, "not_found", "Nothing here has this id");
  return rows[0];
}

/** How much is made, in the base unit of the dish. */
async function convertMade(db: pg.PoolClient, { itemId }: Recipe, said: NeedsQuery) {
  const [made] = await convert(db, [{ itemId, ...said }]);
  if (!made || Number(made.base) === 0) {
    throw new ApiError(400, "quantity_too_small", "Less than a thousandth of the base unit");
  }
  return made.base;
}

/** What the recipe says, except where the cook says otherwise. */
async function whatWasUsed(
  db: pg.PoolClient,
  recipe: Recipe,
  made: string,
  used: NewProduction["used"],
): Promise<{ itemId: string; base: string }[]> {
  if (used.some(({ itemId }) => itemId === recipe.itemId)) {
    throw new ApiError(400, "recipe_loop", "A dish is not one of its own ingredients");
  }
  const corrected = new Set(used.map(({ itemId }) => itemId));
  const { rows } = await db.query<{ itemId: string; base: string; archived: boolean }>(
    `SELECT n.item_id AS "itemId", n.quantity AS base, i.archived_at IS NOT NULL AS archived
     FROM (${NEEDED}) n JOIN items i ON i.id = n.item_id ORDER BY n.position`,
    [recipe.id, made],
  );
  const asWritten = rows.filter(({ itemId, base }) => !corrected.has(itemId) && Number(base) > 0);
  const gone = asWritten.find(({ archived }) => archived);
  if (gone) {
    throw new ApiError(
      409,
      "ingredient_archived",
      `Change the recipe, or say that none was used (item ${gone.itemId})`,
    );
  }
  const said = await convert(
    db,
    used.filter(({ quantity }) => quantity > 0),
  );
  // In the order of the recipe, then what it does not name.
  const order = rows.map(({ itemId }) => itemId);
  const placeOf = (itemId: string) =>
    order.includes(itemId) ? order.indexOf(itemId) : order.length;
  return [...asWritten, ...said].sort((one, other) => placeOf(one.itemId) - placeOf(other.itemId));
}

/** Everything that was taken for it, or nothing when one cost is unknown. */
async function costOf(db: pg.PoolClient, id: string): Promise<string | null> {
  const { rows } = await db.query<{ cost: string | null }>(
    `SELECT CASE WHEN bool_and(unit_cost IS NOT NULL) THEN sum(-quantity * unit_cost) END AS cost
     FROM stock_movements WHERE source_type = 'production' AND source_id = $1`,
    [id],
  );
  return rows[0]?.cost ?? null;
}
