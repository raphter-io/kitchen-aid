import { formatUnit } from "./quantities.ts";

const euros = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
/** A price as it was entered: up to 4 decimals, when a supplier gives that many. */
const exactEuros = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 4,
});
const percent = new Intl.NumberFormat("fr-FR", {
  style: "percent",
  maximumFractionDigits: 1,
  signDisplay: "exceptZero",
});

const wholePercent = new Intl.NumberFormat("fr-FR", { style: "percent" });

/** A sum of money, to the cent. */
export const formatAmount = (amount: number) => euros.format(amount);
export const formatPrice = (price: number) => exactEuros.format(price);

// People compare by the kilo and the liter, whatever the item is kept in.
const COMPARED: Readonly<Record<string, { unit: string; times: number }>> = {
  g: { unit: "kg", times: 1000 },
  ml: { unit: "l", times: 1000 },
  cl: { unit: "l", times: 100 },
};

/** `0.0084` per `g` reads « 8,40 €/kg ». */
export function formatUnitPrice(unitPrice: number, baseUnit: string): string {
  const { unit, times } = COMPARED[baseUnit] ?? { unit: baseUnit, times: 1 };
  return `${euros.format(unitPrice * times)}/${formatUnit(unit)}`;
}

/** « +12,5 % ». Nothing when there is nothing to compare, or no difference to speak of. */
export function describeChange(
  before: number | null,
  now: number | null,
): { text: string; up: boolean } | undefined {
  if (!before || !now) return undefined;
  const change = now / before - 1;
  if (Math.abs(change) < 0.0005) return undefined;
  return { text: percent.format(change), up: change > 0 };
}

/** Reads « 12,50 » or « 12.5 € ». Empty is `null`, nonsense or zero `NaN`. */
export function parsePrice(text: string): number | null {
  const compact = text.replaceAll(/[\s€]/g, "").replace(",", ".");
  if (!compact) return null;
  const price = /^\d+(\.\d{1,4})?$/.test(compact) ? Number(compact) : Number.NaN;
  return price > 0 ? price : Number.NaN;
}

/** On a menu, to the cent. */
export function parseSellingPrice(text: string): number | null {
  const price = parsePrice(text);
  return price !== null && Math.round(price * 100) / 100 !== price ? Number.NaN : price;
}

/** `14.5` is typed « 14,50 ». */
export const editPrice = (price: number | null) => price?.toFixed(2).replace(".", ",") ?? "";

/** `0.2836` reads « 28 % ». */
export const formatRatio = (ratio: number) => wholePercent.format(ratio);

/** The cheapest first, those without a price last. */
export const byPrice = (a: { unitPrice: number | null }, b: { unitPrice: number | null }) =>
  (a.unitPrice ?? Number.POSITIVE_INFINITY) - (b.unitPrice ?? Number.POSITIVE_INFINITY) || 0;

const day = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "UTC" });
/** `2026-12-23` reads « 23 décembre 2026 ». */
export const formatDay = (date: string) => day.format(new Date(date));

/** Today or another day, in the time of the phone, as `2026-12-23`. */
export function dayFromNow(shift = 0, now = new Date()): string {
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + shift, 12);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
