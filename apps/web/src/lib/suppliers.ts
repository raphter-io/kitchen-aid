import type { Supplier } from "./api.ts";

/** From Monday, 1, to Sunday, 7. */
export const DAYS = [
  "Lundi",
  "Mardi",
  "Mercredi",
  "Jeudi",
  "Vendredi",
  "Samedi",
  "Dimanche",
] as const;

const list = new Intl.ListFormat("fr-FR");

/** « Livre le mardi et le vendredi ». Nothing when nobody said when. */
export function describeDelivery(days: readonly number[]): string | undefined {
  if (days.length === 0) return undefined;
  if (days.length === DAYS.length) return "Livre tous les jours";
  const names = days.map((day) => `le ${DAYS[day - 1]?.toLowerCase()}`);
  return `Livre ${list.format(names)}`;
}

/** What a phone dials: no spaces, dots or brackets, nor the « (0) » of +33 (0)1. */
export const callLink = (phone: string) =>
  `tel:${phone.replace(/^(\+.*?)\(0\)/, "$1").replaceAll(/[^\d+]/g, "")}`;

/** Whom to call from the list: whoever takes orders by phone, otherwise the first number. */
export function whomToCall({ contacts }: Pick<Supplier, "contacts">) {
  return (
    contacts.find((it) => it.phone && it.takesOrdersBy.includes("phone")) ??
    contacts.find((it) => it.phone)
  );
}

/** The address as it was typed, often without « https:// ». Undefined if it is not one. */
export function readWebsite(typed: string): string | null | undefined {
  if (!typed) return null;
  const address = /^[a-z][a-z\d+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`;
  if (!URL.canParse(address)) return undefined;
  const { protocol, hostname, href } = new URL(address);
  return /^https?:$/.test(protocol) && hostname.includes(".") ? href : undefined;
}
