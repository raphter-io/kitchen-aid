import type { ChangeRecipe, Item, RecipeLine } from "./api.ts";
import { type Entry, toLine, totalOf, unitsFor, usualMeasure } from "./count.ts";
import { editQuantity, formatAbout, formatQuantity, parseQuantity } from "./quantities.ts";

type NewLine = NonNullable<ChangeRecipe["lines"]>[number];
type Ingredient = Pick<Item, "id" | "name" | "baseUnit" | "packagings" | "archived">;

/** An ingredient being written. */
export interface Row extends Entry {
  key: string;
  item: Ingredient;
  /** What peeling takes away, in percent, as it was typed. */
  loss: string;
}

export const newRow = (item: Ingredient): Row => ({
  key: crypto.randomUUID(),
  item,
  text: "",
  measure: usualMeasure(item),
  loss: "",
});

/**
 * The line of a recipe, to change it. If it was said in a packaging that was archived since, it
 * goes on in the base unit.
 */
export function toRow(line: RecipeLine, item: Ingredient): Row {
  const measure = line.packagingId ?? line.unit ?? item.baseUnit;
  const known =
    item.packagings.some((it) => it.id === measure) ||
    unitsFor(item.baseUnit).some(([code]) => code === measure);
  return {
    key: crypto.randomUUID(),
    item,
    text: editQuantity(known ? line.quantity : line.netQuantity),
    measure: known ? measure : item.baseUnit,
    loss: line.lossPercent ? editQuantity(line.lossPercent) : "",
  };
}

const LARGEST_LOSS = 99;

/** What to send, or why it cannot be. */
export function readRows(rows: Row[]): { lines: NewLine[] } | { problem: string } {
  if (rows.length === 0) return { problem: "Ajoute au moins un ingrédient." };
  const lines: NewLine[] = [];
  for (const { item, text, measure, loss } of rows) {
    const quantity = parseQuantity(text);
    if (!quantity) {
      return { problem: `Écris combien il faut de « ${item.name} », comme 2,5.` };
    }
    const lossPercent = parseQuantity(loss) ?? 0;
    if (Number.isNaN(lossPercent) || lossPercent > LARGEST_LOSS) {
      return { problem: `La perte de « ${item.name} » n’est pas lisible. Écris-la comme 15.` };
    }
    lines.push({
      ...toLine(item, quantity, measure),
      // Two decimals are what the API keeps.
      lossPercent: Math.round(lossPercent * 100) / 100,
    });
  }
  return { lines };
}

/** What leaves the stock for a line that loses something. Nothing to say otherwise. */
export function describeGross({ item, text, measure, loss }: Row): string | undefined {
  const net = totalOf(item, [{ text, measure }]);
  const percent = parseQuantity(loss);
  if (!net || !percent || percent > LARGEST_LOSS) return undefined;
  return `${formatAbout(net / (1 - percent / 100), item.baseUnit)} à sortir du stock`;
}

/** « 3 kg », or « 2 × Boîte 5/1 (8,2 kg) ». */
export function describeQuantity(
  line: Pick<RecipeLine, "quantity" | "packagingLabel" | "unit" | "netQuantity" | "baseUnit">,
): string {
  const { quantity, packagingLabel, unit, netQuantity, baseUnit } = line;
  if (!packagingLabel) return formatQuantity(quantity, unit ?? baseUnit);
  return `${editQuantity(quantity)} × ${packagingLabel} (${formatQuantity(netQuantity, baseUnit)})`;
}
