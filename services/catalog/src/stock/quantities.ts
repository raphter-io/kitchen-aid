import { ApiError } from "@app/shared";
import type pg from "pg";
import { z } from "zod";
import { quantity } from "../fields.ts";

/** A quantity the way it was said: "4 plaquettes", "1.5 kg", or in the item's base unit. */
export const spokenQuantity = z
  .strictObject({
    itemId: z.uuid(),
    quantity,
    packagingId: z.uuid().optional(),
    unit: z.string().max(20).optional(),
  })
  .refine((line) => !(line.packagingId && line.unit), "Give a packaging or a unit, not both");

export type SpokenQuantity = z.infer<typeof spokenQuantity>;

export interface ConvertedQuantity {
  itemId: string;
  entered: string;
  packagingId: string | null;
  unit: string | null;
  /** In the base unit of the item. Kept as text: decimals stay exact. */
  base: string;
}

const LARGEST = 1_000_000_000;

/** Converts quantities into the base unit of each item. Refuses what cannot be converted. */
export async function convert(
  db: pg.PoolClient,
  lines: SpokenQuantity[],
): Promise<ConvertedQuantity[]> {
  // Between a weight, a volume and a number of pieces, everything goes through grams.
  const { rows } = await db.query<
    ConvertedQuantity & { knownItem: boolean; knownPackaging: boolean; knownUnit: boolean }
  >(
    `SELECT l.item_id AS "itemId", l.quantity AS entered, l.packaging_id AS "packagingId",
       CASE WHEN l.packaging_id IS NULL THEN coalesce(l.unit, i.base_unit_code) END AS unit,
       i.id IS NOT NULL AS "knownItem",
       l.packaging_id IS NULL OR p.id IS NOT NULL AS "knownPackaging",
       u.code IS NOT NULL AS "knownUnit",
       round(CASE
         WHEN l.packaging_id IS NOT NULL THEN l.quantity * p.base_quantity
         WHEN u.code = b.code THEN l.quantity
         WHEN u.dimension = b.dimension THEN l.quantity * u.factor / b.factor
         ELSE l.quantity * CASE
             WHEN u.dimension = 'mass' THEN u.factor
             WHEN u.dimension = 'volume' THEN u.factor * i.density
             WHEN u.code = 'pc' THEN i.piece_weight
           END / CASE
             WHEN b.dimension = 'mass' THEN b.factor
             WHEN b.dimension = 'volume' THEN b.factor * i.density
             WHEN b.code = 'pc' THEN i.piece_weight
           END
       END, 3) AS base
     FROM unnest($1::uuid[], $2::numeric[], $3::uuid[], $4::text[])
       WITH ORDINALITY AS l(item_id, quantity, packaging_id, unit, position)
     LEFT JOIN items i ON i.id = l.item_id AND i.archived_at IS NULL
     LEFT JOIN item_packagings p
       ON p.id = l.packaging_id AND p.item_id = i.id AND p.archived_at IS NULL
     LEFT JOIN units b ON b.code = i.base_unit_code
     LEFT JOIN units u ON u.code = coalesce(l.unit, i.base_unit_code)
     ORDER BY l.position`,
    [
      lines.map((line) => line.itemId),
      lines.map((line) => line.quantity),
      lines.map((line) => line.packagingId ?? null),
      lines.map((line) => line.unit ?? null),
    ],
  );
  return rows.map(({ knownItem, knownPackaging, knownUnit, ...line }) => {
    const refuse = (code: string, message: string) =>
      new ApiError(400, code, `${message} (item ${line.itemId})`);
    if (!knownItem) throw refuse("unknown_item", "No such active item");
    if (!knownPackaging) throw refuse("unknown_packaging", "No such active packaging");
    if (!knownUnit) throw refuse("unknown_unit", "No such unit");
    if (line.base === null) throw refuse("unit_not_convertible", "The item lacks a conversion");
    if (Number(line.base) > LARGEST) throw refuse("quantity_too_large", "Too large");
    return line;
  });
}

const CLOCK_DIFFERENCE_MS = 5 * 60_000;

/** When it happened: now unless told otherwise. A phone's clock can be a little ahead. */
export function happenedAt(told: string | undefined): Date {
  const now = Date.now();
  const time = told === undefined ? now : Date.parse(told);
  if (time > now + CLOCK_DIFFERENCE_MS) {
    throw new ApiError(400, "in_the_future", "This has not happened yet");
  }
  return new Date(Math.min(time, now));
}

export const moment = z.iso.datetime({ offset: true });
