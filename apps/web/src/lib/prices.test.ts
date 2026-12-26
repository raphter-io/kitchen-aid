import { expect, test } from "vitest";
import {
  byPrice,
  dayFromNow,
  describeChange,
  editPrice,
  formatAmount,
  formatDay,
  formatPrice,
  formatRatio,
  formatUnitPrice,
  parsePrice,
  parseSellingPrice,
} from "./prices.ts";

/** Intl puts narrow and non-breaking spaces. */
const plain = (text: string | undefined) => text?.replaceAll(/\s/g, " ");

test.each([
  [0.0084, "g", "8,40 €/kg"],
  [0.037, "cl", "3,70 €/L"],
  [4, "l", "4,00 €/L"],
  [0.25, "pc", "0,25 €/pièce"],
])("%d per %s reads « %s »", (price, unit, text) => {
  expect(plain(formatUnitPrice(price, unit))).toBe(text);
});

test("a sum of money is rounded to the cent", () => {
  expect(plain(formatAmount(1234.567))).toBe("1 234,57 €");
});

test.each([
  [12.5, "12,50 €"],
  [0.1234, "0,1234 €"],
])("the price %d reads « %s »", (price, text) => {
  expect(plain(formatPrice(price))).toBe(text);
});

test.each([
  [8, 9, "+12,5 %", true],
  [10, 9, "-10 %", false],
])("from %d to %d is « %s »", (before, now, text, up) => {
  const change = describeChange(before, now);
  expect(plain(change?.text)).toBe(text);
  expect(change?.up).toBe(up);
});

test("no change is announced without a difference or something to compare", () => {
  expect(describeChange(null, 9)).toBeUndefined();
  expect(describeChange(9, null)).toBeUndefined();
  expect(describeChange(9, 9.0001)).toBeUndefined();
});

test.each([
  ["", null],
  ["12,50", 12.5],
  ["1 250 €", 1250],
  ["0", Number.NaN],
  ["cher", Number.NaN],
  ["1,23456", Number.NaN],
])("the price typed « %s » is %d", (text, price) => {
  expect(parsePrice(text)).toBe(price);
});

test("the cheapest comes first, and what has no price last", () => {
  const offers = [{ unitPrice: null }, { unitPrice: 4 }, { unitPrice: 3.7 }, { unitPrice: null }];
  expect(offers.toSorted(byPrice).map((it) => it.unitPrice)).toEqual([3.7, 4, null, null]);
});

test("days", () => {
  expect(formatDay("2026-12-23")).toBe("23 décembre 2026");
  expect(dayFromNow(0, new Date(2026, 11, 31, 23, 59))).toBe("2026-12-31");
  expect(dayFromNow(-30, new Date(2027, 0, 5, 0, 1))).toBe("2026-12-06");
});

test("a selling price goes to the cent, and comes back as it is typed", () => {
  expect(parseSellingPrice("14,5")).toBe(14.5);
  expect(parseSellingPrice("")).toBeNull();
  expect(parseSellingPrice("14,505")).toBeNaN();
  expect(editPrice(14.5)).toBe("14,50");
  expect(editPrice(null)).toBe("");
  expect(formatRatio(0.2836).replaceAll(/\s/g, " ")).toBe("28 %");
});
