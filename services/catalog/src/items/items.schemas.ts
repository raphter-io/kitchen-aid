import { z } from "zod";
import { flag, name, quantity, version } from "../fields.ts";

const packaging = z.strictObject({
  label: name,
  baseQuantity: quantity.positive(),
  isCountDefault: z.boolean().optional(),
});

const item = z.strictObject({
  name,
  kind: z.enum(["purchased", "produced"]),
  categoryId: z.uuid().nullish(),
  vatRate: z.string().max(20).nullish(),
  minStock: quantity.nullish(),
  parLevel: quantity.nullish(),
  shelfLifeDays: z.int().min(0).max(10_000).nullish(),
  density: z.number().positive().max(1000).multipleOf(0.0001).nullish(),
  pieceWeight: quantity.positive().nullish(),
  aliases: z.array(name).max(50).optional(),
  zoneIds: z.array(z.uuid()).max(50).optional(),
});

export const newPackaging = packaging;
export const changedPackaging = packaging.partial().extend({ version });
export const newItem = item.extend({
  baseUnit: z.string().max(20),
  packagings: z.array(packaging).max(50).optional(),
});
export const changedItem = item.partial().extend({ version });
export const itemQuery = z.strictObject({
  search: z.string().trim().min(1).max(100).optional(),
  categoryId: z.uuid().optional(),
  zoneId: z.uuid().optional(),
  archived: flag,
  cursor: z.string().max(1000).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export type NewPackaging = z.infer<typeof newPackaging>;
export type ChangedPackaging = z.infer<typeof changedPackaging>;
export type NewItem = z.infer<typeof newItem>;
export type ChangedItem = z.infer<typeof changedItem>;
export type ItemQuery = z.infer<typeof itemQuery>;

export interface Item {
  id: string;
  name: string;
  kind: "purchased" | "produced";
  archived: boolean;
  version: number;
  [field: string]: unknown;
}
