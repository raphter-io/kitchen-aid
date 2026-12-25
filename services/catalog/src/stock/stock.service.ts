import type { AccessTokenClaims } from "@app/contracts";
import { ApiError, withScope } from "@app/shared";
import { Inject, Injectable } from "@nestjs/common";
import pg from "pg";
import { z } from "zod";
import { flag } from "../fields.ts";

export const stockQuery = z.strictObject({
  // A parameter given once arrives as a text, several times as a list.
  itemId: z
    .preprocess(
      (value) => (typeof value === "string" ? [value] : value),
      z.array(z.uuid()).max(200),
    )
    .optional(),
  low: flag,
});

/** What is left, computed each time: nothing here is stored. */
@Injectable()
export class StockService {
  readonly #pool: pg.Pool;

  constructor(@Inject(pg.Pool) pool: pg.Pool) {
    this.#pool = pool;
  }

  overview(access: AccessTokenClaims, { itemId, low }: z.infer<typeof stockQuery>) {
    return withScope(this.#pool, { establishmentId: access.establishment }, async (db) => {
      // Chosen first: computing the stock of the whole kitchen is what takes time.
      const { rows: chosen } = await db.query<{ id: string }>(
        `SELECT id FROM items WHERE archived_at IS NULL
           AND ($1::uuid[] IS NULL OR id = ANY ($1)) AND (NOT $2 OR min_stock IS NOT NULL)`,
        [itemId, low],
      );
      const { rows } = await db.query(
        `SELECT i.id AS "itemId", i.name, i.category_id AS "categoryId",
           ARRAY(SELECT z.zone_id FROM item_storage_zones z WHERE z.item_id = i.id ORDER BY 1)
             AS "zoneIds",
           i.base_unit_code AS "baseUnit", s.quantity::float AS quantity,
           i.min_stock::float AS "minStock",
           i.par_level::float AS "parLevel", s.counted_at AS "lastCountedAt"
         FROM items i LEFT JOIN (
           SELECT item_id, sum(quantity) AS quantity, max(counted_at) AS counted_at
           FROM stock_at(now(), $1::uuid[]) GROUP BY item_id
         ) s ON s.item_id = i.id
         WHERE i.id = ANY ($1::uuid[]) AND (NOT $2 OR s.quantity < i.min_stock)
         ORDER BY i.name COLLATE "fr-x-icu", i.id`,
        [chosen.map(({ id }) => id), low],
      );
      return { items: rows };
    });
  }

  async ofItem(access: AccessTokenClaims, id: string) {
    const { rows } = await withScope(this.#pool, { establishmentId: access.establishment }, (db) =>
      db.query(
        `SELECT i.id AS "itemId", i.base_unit_code AS "baseUnit",
           coalesce(sum(s.quantity), 0)::float AS quantity,
           max(s.counted_at) AS "lastCountedAt",
           coalesce(json_agg(json_build_object('zoneId', s.zone_id,
             'quantity', s.quantity::float, 'countedAt', s.counted_at) ORDER BY s.zone_id)
             FILTER (WHERE s.item_id IS NOT NULL), '[]') AS places
         FROM items i LEFT JOIN stock_at(now(), ARRAY[$1::uuid]) s ON s.item_id = i.id
         WHERE i.id = $1 GROUP BY i.id`,
        [id],
      ),
    );
    if (!rows[0]) throw new ApiError(404, "not_found", "Nothing here has this id");
    return rows[0];
  }
}
