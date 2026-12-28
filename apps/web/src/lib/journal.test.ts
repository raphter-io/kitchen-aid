import { expect, test } from "vitest";
import type { JournalEntry } from "./api.ts";
import { detailsOf, groupByDay, pageOf, titleOf } from "./journal.ts";

const plain = (texts: string[]) => texts.map((text) => text.replaceAll(/\s/g, " "));

const entry = (
  action: JournalEntry["action"],
  type: JournalEntry["subject"]["type"],
  more: Partial<JournalEntry> = {},
  name: string | null = "Beurre",
): JournalEntry => ({
  id: "e",
  recordedAt: "2026-12-28T12:00:00.000Z",
  occurredAt: null,
  actor: { type: "agent", id: "a", name: "Muse" },
  action,
  subject: { type, id: "s", name },
  changes: [],
  lines: [],
  ...more,
});
const line = (quantity: number, more = {}) => ({
  itemId: "i",
  itemName: "Beurre",
  baseUnit: "g",
  quantity,
  previous: null,
  zone: "Frigo",
  fromZone: null,
  ...more,
});

test("titles", () => {
  expect(titleOf(entry("changed", "item"))).toBe("Article modifié : Beurre");
  expect(titleOf(entry("added", "count", {}, null))).toBe("Inventaire : toute la cuisine");
  expect(titleOf(entry("cancelled", "receipt", {}, null))).toBe("Livraison annulée");
});

test("leads to what has a page", () => {
  expect(pageOf(entry("added", "price"))).toBe("/produits/s");
  expect(pageOf(entry("added", "zone"))).toBeUndefined();
});

test("says what a value was and what it became", () => {
  const changes = [
    { field: "minStock", from: 500, to: 2000, unit: "g" },
    { field: "kind", from: "purchased", to: "produced", unit: null },
    { field: "vatRate", from: null, to: "fr-5.5", unit: null },
    { field: "zones", from: ["Frigo", "Cave"], to: ["Cave", "Bar"], unit: null },
    { field: "contacts", from: null, to: null, unit: null },
  ];
  expect(plain(detailsOf(entry("changed", "item", { changes })))).toEqual([
    "Alerte sous : 500 g → 2 kg",
    "Origine : acheté → fait maison",
    "TVA : rien → 5,5 %",
    "Zones, enlevé : Frigo",
    "Zones, ajouté : Bar",
    "Contacts modifiés",
  ]);
});

test("something new only says what it has", () => {
  const changes = [
    { field: "name", from: null, to: "Beurre", unit: null },
    { field: "baseUnit", from: null, to: "g", unit: null },
  ];
  expect(detailsOf(entry("added", "item", { changes }))).toEqual(["Unité : g"]);
});

test("a price shows the one before, and from when", () => {
  const changes = [
    { field: "price", from: 40, to: 45.5, unit: "EUR" },
    { field: "validFrom", from: null, to: "2026-12-28", unit: null },
  ];
  expect(plain(detailsOf(entry("changed", "price", { changes })))).toEqual([
    "Prix : 40,00 € → 45,50 €",
    "À partir du : 28 décembre 2026",
  ]);
});

test("counts, movements and transfers", () => {
  const told = (type: JournalEntry["subject"]["type"], one: ReturnType<typeof line>) =>
    plain(detailsOf(entry("added", type, { lines: [one] })))[0];
  expect(told("count", line(1500, { previous: 2000 }))).toBe("Beurre : 1,5 kg au lieu de 2 kg");
  expect(told("count", line(10, { previous: 10 }))).toBe("Beurre : 10 g");
  expect(told("waste", line(-2000))).toBe("Beurre : -2 kg");
  expect(told("receipt", line(5))).toBe("Beurre : +5 g");
  expect(told("transfer", line(5, { fromZone: "Cave" }))).toBe("Beurre : 5 g, de Cave vers Frigo");
});

test("goes day by day", () => {
  const now = new Date(2026, 11, 28, 9);
  const at = (day: number, hour: number) =>
    entry("added", "count", { recordedAt: new Date(2026, 11, day, hour).toISOString() });
  const days = groupByDay([at(28, 8), at(28, 0), at(27, 23), at(24, 12)], now);
  expect(days.map(({ day, entries }) => [day, entries.length])).toEqual([
    ["Aujourd’hui", 2],
    ["Hier", 1],
    ["Jeudi 24 décembre", 1],
  ]);
});
