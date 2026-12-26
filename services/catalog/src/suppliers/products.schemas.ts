import { z } from "zod";
import { flag, name, quantity, version } from "../fields.ts";
import { pageQuery } from "../stock/history.ts";

/** Before VAT, at most 4 decimals, which is what the database keeps. */
export const price = z.number().positive().max(1_000_000).multipleOf(0.0001);

const packaging = z.strictObject({
  /** Of a packaging to keep. Without it, the packaging is added. */
  id: z.uuid().optional(),
  label: name,
  baseQuantity: quantity.positive(),
  isOrdered: z.boolean().default(true),
  orderMultiple: quantity.positive().default(1),
  minOrder: quantity.positive().nullish(),
  isInvoiceUnit: z.boolean().default(false),
  /** Its price from today on. */
  price: price.optional(),
});

const packagings = z
  .array(packaging)
  .min(1)
  .max(20)
  .refine((all) => new Set(all.map((it) => it.label.toLowerCase())).size === all.length, {
    error: "Two packagings have the same label",
  })
  .refine((all) => all.filter((it) => it.isInvoiceUnit).length <= 1, {
    error: "Only one packaging is the one on the invoice",
  });

const product = z.strictObject({
  label: name,
  brand: name.nullish(),
  reference: name.nullish(),
  ean: z
    .string()
    .regex(/^\d{8,14}$/)
    .nullish(),
  isPreferred: z.boolean().optional(),
  packagings,
});

export const newProduct = product.extend({ supplierId: z.uuid(), itemId: z.uuid() });
export const changedProduct = product.partial().extend({ version });
export const newPrice = z.strictObject({
  packagingId: z.uuid(),
  price,
  validFrom: z.iso.date().optional(),
  source: z.enum(["entered", "price_list", "invoice"]).default("entered"),
});
export const productQuery = z.strictObject({
  supplierId: z.uuid().optional(),
  itemId: z.uuid().optional(),
  /** Only what costs more since that day. */
  risenSince: z.iso.date().optional(),
  archived: flag,
  cursor: z.string().max(1000).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export const priceQuery = pageQuery;

export type NewProduct = z.infer<typeof newProduct>;
export type ChangedProduct = z.infer<typeof changedProduct>;
export type Packaging = z.infer<typeof packaging>;
export type NewPrice = z.infer<typeof newPrice>;
export type ProductQuery = z.infer<typeof productQuery>;

export interface SupplierProduct {
  id: string;
  itemId: string;
  itemName: string;
  packagings: { id: string }[];
  archived: boolean;
  version: number;
  [field: string]: unknown;
}
