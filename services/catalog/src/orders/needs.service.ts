import type { AccessTokenClaims } from "@app/contracts";
import { withScope } from "@app/shared";
import { Inject, Injectable } from "@nestjs/common";
import pg from "pg";
import { describeLines } from "./lines.ts";

interface Need {
  itemId: string;
  supplierId: string | null;
  packagingId: string | null;
  quantity: string | null;
  [field: string]: unknown;
}

/** What to order, from what runs low. Computed each time: nothing here is stored. */
@Injectable()
export class NeedsService {
  readonly #pool: pg.Pool;

  constructor(@Inject(pg.Pool) pool: pg.Pool) {
    this.#pool = pool;
  }

  /** With a supplier, only what they sell, even when the item is usually ordered elsewhere. */
  list(access: AccessTokenClaims, supplierId?: string) {
    return withScope(this.#pool, { establishmentId: access.establishment }, async (db) => {
      const { rows: watched } = await db.query<{ id: string }>(
        `SELECT id FROM items i WHERE archived_at IS NULL AND min_stock IS NOT NULL
           AND ($1::uuid IS NULL OR EXISTS (SELECT FROM supplier_products p
             WHERE p.item_id = i.id AND p.supplier_id = $1 AND p.archived_at IS NULL))`,
        [supplierId],
      );
      // What is already on its way counts, drafts included: asking twice orders once.
      // Below zero, a delivery was not recorded: that is not a need.
      const { rows } = await db.query<Need>(
        `WITH known AS (
           SELECT item_id, sum(quantity) AS stock
           FROM stock_at(now(), $1::uuid[]) GROUP BY item_id
         ), ordered AS (
           SELECT p.item_id, sum(greatest(l.quantity * coalesce(l.base_quantity, k.base_quantity)
             - (SELECT coalesce(sum(m.quantity), 0) FROM stock_movements m
                WHERE m.source_id = l.id AND m.source_type = 'purchase_order_line'), 0)) AS quantity
           FROM purchase_orders o JOIN purchase_order_lines l ON l.order_id = o.id
           JOIN supplier_product_packagings k ON k.id = l.packaging_id
           JOIN supplier_products p ON p.id = k.product_id
           WHERE o.status IN ('draft', 'sent') GROUP BY p.item_id
         ), low AS (
           SELECT i.id, i.name, i.base_unit_code, n.stock, coalesce(o.quantity, 0) AS on_order,
             greatest(i.min_stock, i.par_level) - greatest(n.stock, 0) - coalesce(o.quantity, 0)
               AS missing
           FROM items i JOIN known n ON n.item_id = i.id LEFT JOIN ordered o ON o.item_id = i.id
           WHERE greatest(n.stock, 0) + coalesce(o.quantity, 0) < i.min_stock
         )
         SELECT low.id AS "itemId", low.name AS "itemName", low.base_unit_code AS "baseUnit",
           low.stock::float AS stock, low.on_order::float AS "onOrder",
           low.missing::float AS missing,
           offer.supplier_id AS "supplierId", offer.name AS "supplierName",
           offer.packaging_id AS "packagingId", offer.quantity
         FROM low LEFT JOIN LATERAL (
           SELECT p.supplier_id, s.name, k.id AS packaging_id,
             ceil(greatest(low.missing / k.base_quantity, k.min_order) / k.order_multiple)
               * k.order_multiple AS quantity
           FROM supplier_products p
           JOIN suppliers s ON s.id = p.supplier_id AND s.archived_at IS NULL
           -- The first packaging of the sheet that can be ordered.
           JOIN LATERAL (
             SELECT * FROM supplier_product_packagings x
             WHERE x.product_id = p.id AND x.archived_at IS NULL AND x.is_ordered
             ORDER BY x.position LIMIT 1
           ) k ON true
           LEFT JOIN current_supplier_prices r ON r.product_id = p.id AND r.is_reference
           WHERE p.item_id = low.id AND p.archived_at IS NULL
             AND ($2::uuid IS NULL OR p.supplier_id = $2)
           ORDER BY p.is_preferred DESC, r.unit_price NULLS LAST, p.id LIMIT 1
         ) offer ON true
         WHERE $2::uuid IS NULL OR offer.packaging_id IS NOT NULL
         ORDER BY low.name COLLATE "fr-x-icu", low.id`,
        [watched.map(({ id }) => id), supplierId],
      );
      const lines = await describeLines(
        db,
        access,
        rows.flatMap(({ packagingId, quantity }) =>
          packagingId && quantity ? [{ packagingId, quantity }] : [],
        ),
      );
      return {
        needs: rows.map(({ packagingId, quantity: _, ...need }) => ({
          ...need,
          line: lines.find((line) => line.packagingId === packagingId) ?? null,
        })),
      };
    });
  }
}
