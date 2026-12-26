import { type AccessTokenClaims, itemSaved } from "@app/contracts";
import { ApiError, appendEvent, withScope } from "@app/shared";
import { Inject, Injectable } from "@nestjs/common";
import pg from "pg";
import { nameCursor, readNameCursor } from "../cursors.ts";
import {
  type Creation,
  change,
  checkVersion,
  create,
  refuseArchived,
  updateRow,
} from "../writes.ts";
import type {
  ChangedItem,
  ChangedPackaging,
  Item,
  ItemQuery,
  NewItem,
  NewPackaging,
} from "./items.schemas.ts";

// Built by the database, so that decimals reach JSON without going through text.
const ITEM = `json_build_object(
  'id', i.id, 'name', i.name, 'kind', i.kind, 'categoryId', i.category_id,
  'baseUnit', i.base_unit_code, 'vatRate', i.vat_rate_code, 'minStock', i.min_stock,
  'parLevel', i.par_level, 'shelfLifeDays', i.shelf_life_days, 'density', i.density,
  'pieceWeight', i.piece_weight,
  'aliases', ARRAY(SELECT a.alias FROM item_aliases a WHERE a.item_id = i.id ORDER BY a.alias),
  'zoneIds', ARRAY(SELECT z.zone_id FROM item_storage_zones z WHERE z.item_id = i.id ORDER BY 1),
  'packagings', ARRAY(
    SELECT json_build_object('id', p.id, 'label', p.label, 'baseQuantity', p.base_quantity,
      'isCountDefault', p.is_count_default)
    FROM item_packagings p WHERE p.item_id = i.id AND p.archived_at IS NULL ORDER BY p.id
  ),
  'archived', i.archived_at IS NOT NULL, 'version', i.version, 'updatedAt', i.updated_at
) AS item`;

/** Alphabetical order as a French dictionary has it, accents included. */
const NAME = `i.name COLLATE "fr-x-icu"`;

@Injectable()
export class ItemsService {
  readonly #pool: pg.Pool;

  constructor(@Inject(pg.Pool) pool: pg.Pool) {
    this.#pool = pool;
  }

  async list(access: AccessTokenClaims, query: ItemQuery) {
    const [afterName, afterId] = readNameCursor(query.cursor);
    const rows = await withScope(
      this.#pool,
      { establishmentId: access.establishment },
      async (db) =>
        (
          await db.query<{ item: Item }>(
            `SELECT ${ITEM} FROM items i
             WHERE (i.archived_at IS NOT NULL) = $1
               AND ($2::uuid IS NULL OR i.category_id = $2)
               AND ($3::uuid IS NULL OR EXISTS (
                 SELECT FROM item_storage_zones z JOIN storage_zones s ON s.id = z.zone_id
                 WHERE z.item_id = i.id AND $3 IN (s.id, s.parent_zone_id)))
               AND ($4::text IS NULL OR position(name_key($4) IN name_key(i.name)) > 0 OR EXISTS (
                 SELECT FROM item_aliases a
                 WHERE a.item_id = i.id AND position(name_key($4) IN name_key(a.alias)) > 0))
               AND ($5::text IS NULL OR (${NAME}, i.id) > ($5, $6::uuid))
             ORDER BY ${NAME}, i.id LIMIT $7`,
            [
              query.archived,
              query.categoryId,
              query.zoneId,
              query.search,
              afterName,
              afterId,
              query.limit + 1, // one more tells whether there is a next page
            ],
          )
        ).rows,
    );
    const items = rows.slice(0, query.limit).map((row) => row.item);
    const last = items.at(-1);
    return {
      items,
      nextCursor: rows.length > query.limit && last ? nameCursor(last.name, last.id) : null,
    };
  }

  async get(access: AccessTokenClaims, id: string): Promise<Item> {
    const item = await withScope(this.#pool, { establishmentId: access.establishment }, (db) =>
      find(db, id),
    );
    if (!item) throw new ApiError(404, "not_found", "Nothing here has this id");
    return item;
  }

  add(access: AccessTokenClaims, creation: Creation<NewItem>): Promise<Item> {
    const { body } = creation;
    checkThresholds(access, body);
    return create(this.#pool, access, creation, (db) => insertItem(db, access, body));
  }

  update(access: AccessTokenClaims, id: string, body: ChangedItem): Promise<Item> {
    checkThresholds(access, body);
    return change(this.#pool, access, async (db) => {
      const item = checkVersion(await find(db, id), body.version);
      refuseArchived(item);
      const name = body.name ?? item.name;
      if (body.name !== undefined || body.aliases) {
        const aliases = body.aliases ?? (item.aliases as string[]);
        await claimNames(db, id, [name, ...aliases]);
        // People, invoices and agents keep using the previous name.
        const previous = name === item.name ? [] : [item.name];
        await replaceAliases(db, access, id, name, [...aliases, ...previous]);
      }
      if (body.kind === "purchased") await refuseWithRecipe(db, id);
      if (body.categoryId !== item.categoryId) await checkCategory(db, body.categoryId);
      if (body.zoneIds) await replaceZones(db, access, id, body.zoneIds);
      await updateRow(db, "items", id, {
        name: body.name,
        kind: body.kind,
        category_id: body.categoryId,
        vat_rate_code: body.vatRate,
        min_stock: body.minStock,
        par_level: body.parLevel,
        shelf_life_days: body.shelfLifeDays,
        density: body.density,
        piece_weight: body.pieceWeight,
      });
      return announce(db, access, id);
    });
  }

  archive(access: AccessTokenClaims, id: string, version: number): Promise<Item> {
    return change(this.#pool, access, async (db) => {
      refuseArchived(checkVersion(await find(db, id), version));
      await updateRow(db, "items", id, { archived_at: new Date() });
      return announce(db, access, id);
    });
  }

  restore(access: AccessTokenClaims, id: string, version: number): Promise<Item> {
    return change(this.#pool, access, async (db) => {
      const item = checkVersion(await find(db, id), version);
      if (!item.archived) return item;
      await claimNames(db, id, [item.name, ...(item.aliases as string[])]);
      await db.query(
        `DELETE FROM item_storage_zones WHERE item_id = $1 AND zone_id IN (
           SELECT id FROM storage_zones WHERE archived_at IS NOT NULL)`,
        [id],
      );
      await db.query(
        `UPDATE items i SET archived_at = NULL, category_id = (
           SELECT c.id FROM categories c WHERE c.id = i.category_id AND c.archived_at IS NULL)
         WHERE id = $1`,
        [id],
      );
      return announce(db, access, id);
    });
  }

  addPackaging(
    access: AccessTokenClaims,
    id: string,
    creation: Creation<NewPackaging>,
  ): Promise<Item> {
    return create(this.#pool, access, creation, async (db) => {
      const item = await find(db, id);
      refuseArchived(checkVersion(item, item?.version ?? 0));
      await insertPackaging(db, access, id, creation.body);
      await updateRow(db, "items", id, {});
      return announce(db, access, id);
    });
  }

  updatePackaging(
    access: AccessTokenClaims,
    id: string,
    packagingId: string,
    body: ChangedPackaging,
  ): Promise<Item> {
    return this.#changePackaging(access, id, packagingId, body.version, async (db) => {
      if (body.isCountDefault) await clearCountDefault(db, id);
      await updateRow(db, "item_packagings", packagingId, {
        label: body.label,
        base_quantity: body.baseQuantity,
        is_count_default: body.isCountDefault,
      });
    });
  }

  archivePackaging(
    access: AccessTokenClaims,
    id: string,
    packagingId: string,
    version: number,
  ): Promise<Item> {
    return this.#changePackaging(access, id, packagingId, version, (db) =>
      updateRow(db, "item_packagings", packagingId, { archived_at: new Date() }),
    );
  }

  /** A packaging is part of its item: changing one raises the version of the item. */
  #changePackaging(
    access: AccessTokenClaims,
    id: string,
    packagingId: string,
    version: number,
    work: (db: pg.PoolClient) => Promise<void>,
  ): Promise<Item> {
    return change(this.#pool, access, async (db) => {
      const item = checkVersion(await find(db, id), version);
      refuseArchived(item);
      if (!(item.packagings as { id: string }[]).some((it) => it.id === packagingId)) {
        throw new ApiError(404, "not_found", "This item has no such packaging");
      }
      await work(db);
      await updateRow(db, "items", id, {});
      return announce(db, access, id);
    });
  }
}

/** Adds an item with its names, zones and packagings. */
export async function insertItem(
  db: pg.PoolClient,
  access: AccessTokenClaims,
  body: NewItem,
): Promise<Item> {
  const aliases = body.aliases ?? [];
  await claimNames(db, undefined, [body.name, ...aliases]);
  await checkCategory(db, body.categoryId);
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO items (establishment_id, name, kind, base_unit_code, category_id,
       vat_rate_code, min_stock, par_level, shelf_life_days, density, piece_weight)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
    [
      access.establishment,
      body.name,
      body.kind,
      body.baseUnit,
      body.categoryId,
      body.vatRate,
      body.minStock,
      body.parLevel,
      body.shelfLifeDays,
      body.density,
      body.pieceWeight,
    ],
  );
  const id = rows[0]?.id ?? "";
  await replaceAliases(db, access, id, body.name, aliases);
  await replaceZones(db, access, id, body.zoneIds ?? []);
  for (const packaging of body.packagings ?? []) {
    await insertPackaging(db, access, id, packaging);
  }
  return announce(db, access, id);
}

async function find(db: pg.PoolClient, id: string): Promise<Item | undefined> {
  const { rows } = await db.query<{ item: Item }>(`SELECT ${ITEM} FROM items i WHERE i.id = $1`, [
    id,
  ]);
  return rows[0]?.item;
}

/** Records the change for the other services. Returns the item as it now stands. */
async function announce(db: pg.PoolClient, access: AccessTokenClaims, id: string): Promise<Item> {
  const item = await find(db, id);
  if (!item) throw new Error("The item just written is missing");
  await appendEvent(db, {
    type: itemSaved.shape.type.value,
    data: {
      establishmentId: access.establishment,
      itemId: id,
      name: item.name,
      kind: item.kind,
      archived: item.archived,
      version: item.version,
      actor: { type: access.actor, id: access.sub },
    },
  });
  return item;
}

async function refuseWithRecipe(db: pg.PoolClient, id: string): Promise<void> {
  const { rowCount } = await db.query(
    "SELECT FROM recipes WHERE item_id = $1 AND archived_at IS NULL",
    [id],
  );
  if (rowCount) throw new ApiError(409, "has_recipe", "Archive its recipe first");
}

/** Alert levels have their own permission: changing one changes what gets ordered. */
function checkThresholds(access: AccessTokenClaims, body: ChangedItem | NewItem): void {
  const touched =
    "version" in body
      ? [body.minStock, body.parLevel]
      : [body.minStock ?? undefined, body.parLevel ?? undefined];
  if (touched.some((it) => it !== undefined) && !access.permissions.includes("threshold.update")) {
    throw new ApiError(403, "forbidden", "Needs threshold.update to set minStock or parLevel");
  }
}

/** Refuses names that already lead to another item, so that each leads to one item only. */
async function claimNames(
  db: pg.PoolClient,
  itemId: string | undefined,
  names: string[],
): Promise<void> {
  const { rowCount } = await db.query(
    `SELECT FROM items i LEFT JOIN item_aliases a ON a.item_id = i.id
     WHERE i.archived_at IS NULL AND i.id IS DISTINCT FROM $1
       AND (name_key(i.name) = ANY (SELECT name_key(n) FROM unnest($2::text[]) n)
         OR name_key(a.alias) = ANY (SELECT name_key(n) FROM unnest($2::text[]) n))
     LIMIT 1`,
    [itemId, names],
  );
  if (rowCount) throw new ApiError(409, "name_taken", "Another item has this name or alias");
  // What an archived item was also called is free again.
  await db.query(
    `DELETE FROM item_aliases a USING items i
     WHERE i.id = a.item_id AND i.archived_at IS NOT NULL AND i.id IS DISTINCT FROM $1
       AND name_key(a.alias) = ANY (SELECT name_key(n) FROM unnest($2::text[]) n)`,
    [itemId, names],
  );
}

async function replaceAliases(
  db: pg.PoolClient,
  access: AccessTokenClaims,
  itemId: string,
  name: string,
  aliases: string[],
): Promise<void> {
  await db.query("DELETE FROM item_aliases WHERE item_id = $1", [itemId]);
  await db.query(
    `INSERT INTO item_aliases (establishment_id, item_id, alias)
     SELECT DISTINCT ON (name_key(alias)) $1::uuid, $2::uuid, alias FROM unnest($3::text[]) alias
     WHERE name_key(alias) <> name_key($4)`,
    [access.establishment, itemId, aliases, name],
  );
}

async function checkCategory(db: pg.PoolClient, id: string | null | undefined): Promise<void> {
  if (!id) return;
  const { rowCount } = await db.query(
    "SELECT FROM categories WHERE id = $1 AND archived_at IS NULL",
    [id],
  );
  if (!rowCount) throw new ApiError(400, "unknown_category", "No such active category");
}

async function replaceZones(
  db: pg.PoolClient,
  access: AccessTokenClaims,
  itemId: string,
  zoneIds: string[],
): Promise<void> {
  const wanted = [...new Set(zoneIds)];
  await db.query("DELETE FROM item_storage_zones WHERE item_id = $1", [itemId]);
  const { rowCount } = await db.query(
    `INSERT INTO item_storage_zones (establishment_id, item_id, zone_id)
     SELECT $1, $2, id FROM storage_zones WHERE id = ANY ($3::uuid[]) AND archived_at IS NULL`,
    [access.establishment, itemId, wanted],
  );
  if (rowCount !== wanted.length) {
    throw new ApiError(400, "unknown_zone", "No such active storage zone");
  }
}

const clearCountDefault = (db: pg.PoolClient, itemId: string) =>
  db.query(
    `UPDATE item_packagings SET is_count_default = false
     WHERE item_id = $1 AND is_count_default AND archived_at IS NULL`,
    [itemId],
  );

async function insertPackaging(
  db: pg.PoolClient,
  access: AccessTokenClaims,
  itemId: string,
  { label, baseQuantity, isCountDefault = false }: NewPackaging,
): Promise<void> {
  if (isCountDefault) await clearCountDefault(db, itemId);
  await db.query(
    `INSERT INTO item_packagings (establishment_id, item_id, label, base_quantity, is_count_default)
     VALUES ($1, $2, $3, $4, $5)`,
    [access.establishment, itemId, label, baseQuantity, isCountDefault],
  );
}
