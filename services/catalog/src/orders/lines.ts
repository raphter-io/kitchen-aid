import type { AccessTokenClaims } from "@app/contracts";
import type pg from "pg";
import { seesCosts } from "../stock/costs.ts";
import type { OrderLine } from "./orders.schemas.ts";

/**
 * A line the way people read it. `l` is the line, `$1` tells whether the reader sees prices.
 * A draft follows the supplier's sheet, a sent order keeps what was ordered.
 */
const LINE = `
  k.id AS "packagingId", coalesce(l.packaging_label, k.label) AS "packagingLabel",
  coalesce(l.base_quantity, k.base_quantity)::float AS "baseQuantity",
  p.id AS "productId", p.label AS "productLabel", p.reference,
  i.id AS "itemId", i.name AS "itemName", i.base_unit_code AS "baseUnit",
  l.quantity::float AS quantity, asked.price::float AS price,
  round(asked.price * l.quantity, 2)::float AS total,
  k.order_multiple::float AS "orderMultiple", k.min_order::float AS "minOrder",
  k.is_ordered AND k.archived_at IS NULL AND p.archived_at IS NULL AND s.archived_at IS NULL
    AND i.archived_at IS NULL AS orderable,
  round(arrived.quantity / coalesce(l.base_quantity, k.base_quantity), 3)::float AS received`;

const JOINS = `
  JOIN supplier_product_packagings k ON k.id = l.packaging_id
  JOIN supplier_products p ON p.id = k.product_id
  JOIN suppliers s ON s.id = p.supplier_id
  JOIN items i ON i.id = p.item_id
  LEFT JOIN current_supplier_prices c ON c.packaging_id = k.id
  CROSS JOIN LATERAL (SELECT CASE WHEN $1 THEN
    CASE WHEN l.packaging_label IS NULL THEN c.price ELSE l.price END END AS price) asked
  CROSS JOIN LATERAL (SELECT coalesce(sum(m.quantity), 0) AS quantity FROM stock_movements m
    WHERE m.source_id = l.id AND m.source_type = 'purchase_order_line') arrived`;

/** Lines that are not in an order yet. */
export async function describeLines(
  db: pg.PoolClient,
  access: AccessTokenClaims,
  lines: { packagingId: string; quantity: string }[],
): Promise<OrderLine[]> {
  const { rows } = await db.query<OrderLine>(
    `SELECT ${LINE} FROM (
       SELECT *, NULL::uuid AS id, NULL::text AS packaging_label, NULL::numeric AS base_quantity,
         NULL::numeric AS price
       FROM unnest($2::uuid[], $3::numeric[]) x(packaging_id, quantity)
     ) l ${JOINS}`,
    [seesCosts(access), lines.map((it) => it.packagingId), lines.map((it) => it.quantity)],
  );
  return rows;
}

/** The lines of each order, in the order they were given. */
export async function linesOf(
  db: pg.PoolClient,
  access: AccessTokenClaims,
  orderIds: string[],
): Promise<Map<string, OrderLine[]>> {
  const { rows } = await db.query<OrderLine & { orderId: string }>(
    `SELECT l.order_id AS "orderId", ${LINE} FROM purchase_order_lines l ${JOINS}
     WHERE l.order_id = ANY ($2::uuid[]) ORDER BY l.position`,
    [seesCosts(access), orderIds],
  );
  const lines = new Map<string, OrderLine[]>(orderIds.map((id) => [id, []]));
  for (const { orderId, ...line } of rows) lines.get(orderId as string)?.push(line as OrderLine);
  return lines;
}
