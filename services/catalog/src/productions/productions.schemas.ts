import { z } from "zod";
import { quantity } from "../fields.ts";
import { pageQuery } from "../stock/history.ts";
import { moment, spokenQuantity } from "../stock/quantities.ts";

const notBoth = (it: { packagingId?: string | undefined; unit?: string | undefined }) =>
  !(it.packagingId && it.unit);

export const needsQuery = z
  .strictObject({
    quantity: z.coerce.number().positive().max(1_000_000_000).multipleOf(0.001),
    packagingId: z.uuid().optional(),
    unit: z.string().max(20).optional(),
  })
  .refine(notBoth, "Give a packaging or a unit, not both");

export const newProduction = z
  .strictObject({
    recipeId: z.uuid(),
    quantity: quantity.positive(),
    packagingId: z.uuid().optional(),
    unit: z.string().max(20).optional(),
    madeAt: moment.optional(),
    isStocked: z.boolean().optional(),
    zoneId: z.uuid().nullish(),
    /** Only what differed from the recipe. 0 for what was left out. */
    used: z.array(spokenQuantity).max(200).default([]),
  })
  .refine(notBoth, "Give a packaging or a unit, not both")
  .refine(
    ({ used }) => new Set(used.map(({ itemId }) => itemId)).size === used.length,
    "Say each item once in `used`",
  );

export const productionQuery = pageQuery.extend({ recipeId: z.uuid().optional() });

export type NeedsQuery = z.infer<typeof needsQuery>;
export type NewProduction = z.infer<typeof newProduction>;
export type ProductionQuery = z.infer<typeof productionQuery>;

export interface Production {
  id: string;
  cancelled: boolean;
  [field: string]: unknown;
}
