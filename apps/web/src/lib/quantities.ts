const number = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 3 });

const LARGER: Readonly<Record<string, string>> = { g: "kg", ml: "L" };
const SYMBOLS: Readonly<Record<string, string>> = { l: "L", pc: "pièce", portion: "portion" };

/** `2500` in `g` reads « 2,5 kg ». */
export function formatQuantity(quantity: number, unit: string): string {
  const larger = LARGER[unit];
  if (larger && quantity >= 1000) return `${number.format(quantity / 1000)} ${larger}`;
  const symbol = SYMBOLS[unit] ?? unit;
  const plural = quantity >= 2 && symbol.length > 2 ? "s" : "";
  return `${number.format(quantity)} ${symbol}${plural}`;
}

export const formatUnit = (unit: string) => SYMBOLS[unit] ?? unit;

/** Reads what a French keyboard gives, such as « 1 250,5 ». Empty is `null`, nonsense `NaN`. */
export function parseQuantity(text: string): number | null {
  const compact = text.replaceAll(/\s/g, "").replace(",", ".");
  if (!compact) return null;
  return /^\d+(\.\d{1,3})?$/.test(compact) ? Number(compact) : Number.NaN;
}

export const editQuantity = (quantity: number | null) =>
  quantity === null ? "" : String(quantity).replace(".", ",");
