import { expect, test } from "vitest";
import { callLink, describeDelivery, readWebsite, whomToCall } from "./suppliers.ts";

test.each([
  [[], undefined],
  [[1], "Livre le lundi"],
  [[2, 5], "Livre le mardi et le vendredi"],
  [[1, 3, 5], "Livre le lundi, le mercredi et le vendredi"],
  [[1, 2, 3, 4, 5, 6, 7], "Livre tous les jours"],
])("delivery days %j read « %s »", (days, text) => {
  expect(describeDelivery(days)).toBe(text);
});

test.each([
  ["01 23.45-67 89", "tel:0123456789"],
  ["+33 (0)1 23 45 67 89", "tel:+33123456789"],
])("« %s » dials %s", (phone, link) => {
  expect(callLink(phone)).toBe(link);
});

const contact = (
  name: string,
  phone: string | null,
  takesOrdersBy: ("phone" | "email")[] = [],
) => ({
  id: name,
  name,
  phone,
  takesOrdersBy,
  role: null,
  email: null,
  note: null,
});

test("the one who takes orders is called first", () => {
  const office = contact("Accueil", "01");
  const sales = contact("Camille", "02", ["phone"]);
  expect(whomToCall({ contacts: [office, sales] })).toBe(sales);
  expect(whomToCall({ contacts: [contact("Sans", null), office] })).toBe(office);
  expect(whomToCall({ contacts: [contact("Sans", null)] })).toBeUndefined();
});

test.each([
  ["", null],
  ["example.com", "https://example.com/"],
  ["http://example.com/pro", "http://example.com/pro"],
  ["javascript://example.com/%0Aalert(1)", undefined],
  ["ftp://example.com", undefined],
  ["pas un site", undefined],
  ["grossiste", undefined],
])("the website typed « %s » gives %s", (typed, address) => {
  expect(readWebsite(typed)).toBe(address);
});
