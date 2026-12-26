import type { Item, NewProduction, RecipeNeed } from "./api.ts";
import { type Entry, toLine, totalOf, unitsFor } from "./count.ts";
import { editQuantity, formatAbout, parseQuantity } from "./quantities.ts";

type Used = NonNullable<NewProduction["used"]>;
type Ingredient = Pick<Item, "id" | "name" | "baseUnit" | "packagings">;

/** What the cook did otherwise: another quantity, or something that the recipe does not name. */
export interface Correction extends Entry {
  item: Ingredient;
}

/** Starts from about a quantity in the base unit, in the largest unit that keeps it above 1. */
export function correct(item: Ingredient, quantity: number): Correction {
  const [measure, size] = unitsFor(item.baseUnit)
    .filter(([, size]) => size <= quantity)
    .sort(([, one], [, other]) => other - one)[0] ?? [item.baseUnit, 1];
  return { item, text: editQuantity(Number((quantity / size).toPrecision(3))), measure };
}

/** What to send, or why it cannot be. What was archived since does not leave the stock. */
export function readUsed(
  needs: RecipeNeed[],
  corrections: Correction[],
): { used: Used } | { problem: string } {
  const used: Used = needs
    .filter((need) => need.archived)
    .map(({ itemId }) => ({ itemId, quantity: 0 }));
  for (const { item, text, measure } of corrections) {
    const quantity = parseQuantity(text);
    if (quantity === null || Number.isNaN(quantity)) {
      return { problem: `Écris combien tu as pris de « ${item.name} », ou 0.` };
    }
    used.push(toLine(item, quantity, measure));
  }
  return { used };
}

/** How much is taken of an ingredient, and how much of it is not there. */
export function weigh(need: RecipeNeed, correction?: Correction) {
  const typed = correction && totalOf(correction.item, [correction]);
  const quantity = typed == null || Number.isNaN(typed) ? need.quantity : typed;
  const missing =
    need.stock === null || need.archived ? 0 : Math.max(quantity - Math.max(need.stock, 0), 0);
  return { quantity, missing };
}

/** « Il manque 1 kg, il en reste 2 kg », or nothing when the stock is unknown. */
export function describeStock(need: RecipeNeed, missing: number): string | undefined {
  if (need.stock === null) return undefined;
  const left = need.stock > 0 ? formatAbout(need.stock, need.baseUnit) : null;
  if (missing === 0) return left ? `Il en reste ${left}` : undefined;
  return `Il manque ${formatAbout(missing, need.baseUnit)}${left ? `, il en reste ${left}` : ""}`;
}
