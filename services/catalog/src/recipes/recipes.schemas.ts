import { z } from "zod";
import { flag, quantity, version } from "../fields.ts";
import { newItem } from "../items/items.schemas.ts";
import { spokenQuantity } from "../stock/quantities.ts";

const line = spokenQuantity.safeExtend({
  quantity: quantity.positive(),
  /** What peeling, trimming or cooking takes away: 15 for 15 %. */
  lossPercent: z.number().min(0).max(99).multipleOf(0.01).default(0),
});

const recipe = z.strictObject({
  yieldQuantity: quantity.positive(),
  method: z.string().trim().min(1).max(10_000).nullish(),
  isStocked: z.boolean().optional(),
  lines: z.array(line).min(1).max(200),
  /** For one base unit of the dish, VAT included. */
  sellingPrice: z.number().positive().max(100_000).multipleOf(0.01).nullish(),
  vatRate: z.string().max(20).optional(),
});

export const newRecipe = recipe
  .extend({
    itemId: z.uuid().optional(),
    newItem: newItem.pick({ name: true, baseUnit: true, categoryId: true }).optional(),
  })
  .refine((it) => !it.itemId !== !it.newItem, "Give either itemId or newItem");
export const changedRecipe = recipe.partial().extend({ version });
export const recipeQuery = z.strictObject({
  search: z.string().trim().min(1).max(100).optional(),
  /** The recipe that makes this item. */
  itemId: z.uuid().optional(),
  /** The recipes that use this item. */
  ingredientId: z.uuid().optional(),
  archived: flag,
  cursor: z.string().max(1000).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export type NewRecipe = z.infer<typeof newRecipe>;
export type ChangedRecipe = z.infer<typeof changedRecipe>;
export type RecipeQuery = z.infer<typeof recipeQuery>;
export type RecipeLine = z.infer<typeof line>;

export interface Recipe {
  id: string;
  itemId: string;
  name: string;
  yieldQuantity: number;
  method: string | null;
  revision: number;
  itemArchived: boolean;
  archived: boolean;
  version: number;
  [field: string]: unknown;
}
