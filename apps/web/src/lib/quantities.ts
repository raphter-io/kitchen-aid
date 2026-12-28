import type { Actor } from "./api.ts";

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

/** For what is worked out: « 889 g » rather than « 888,889 g ». */
export const formatAbout = (quantity: number, unit: string) =>
  formatQuantity(Number(quantity.toPrecision(3)), unit);

export const formatUnit = (unit: string) => SYMBOLS[unit] ?? unit;

/** Reads what a French keyboard gives, such as « 1 250,5 ». Empty is `null`, nonsense `NaN`. */
export function parseQuantity(text: string): number | null {
  const compact = text.replaceAll(/\s/g, "").replace(",", ".");
  if (!compact) return null;
  return /^\d+(\.\d{1,3})?$/.test(compact) ? Number(compact) : Number.NaN;
}

export const editQuantity = (quantity: number | null) =>
  quantity === null ? "" : String(quantity).replace(".", ",");

const day = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" });
const hour = new Intl.DateTimeFormat("fr-FR", { hour: "numeric", minute: "2-digit" });

/** « mercredi 23 décembre à 14:05 », in the time of the phone. */
export function formatMoment(iso: string): string {
  const date = new Date(iso);
  return `${day.format(date)} à ${hour.format(date)}`;
}

export const formatHour = (iso: string) => hour.format(new Date(iso));

export const nameOfActor = ({ type, name }: Actor) =>
  name ?? (type === "agent" ? "un agent" : "quelqu’un");
