import { expect, test } from "vitest";
import { editQuantity, formatAbout, formatQuantity, parseQuantity } from "./quantities.ts";

const plain = (text: string) => text.replaceAll(/\s/g, " ");

test.each([
  [250, "g", "250 g"],
  [2500, "g", "2,5 kg"],
  [1000, "ml", "1 L"],
  [1, "pc", "1 pièce"],
  [12, "portion", "12 portions"],
  [3, "kg", "3 kg"],
])("shows %d %s as %s", (quantity, unit, text) => {
  expect(plain(formatQuantity(quantity, unit))).toBe(text);
});

test.each([
  ["1 250,5", 1250.5],
  ["0.125", 0.125],
  ["", null],
  ["beaucoup", Number.NaN],
  ["-3", Number.NaN],
  ["1,2345", Number.NaN],
])("reads « %s »", (text, quantity) => {
  expect(parseQuantity(text)).toBe(quantity);
});

test("what is shown for editing can be read back", () => {
  expect(parseQuantity(editQuantity(1250.5))).toBe(1250.5);
});

test("what is worked out reads as a round figure", () => {
  expect(formatAbout(888.889, "g")).toBe("889 g");
  expect(formatAbout(1176.471, "g")).toBe("1,18 kg");
  expect(formatAbout(0.015, "l")).toBe("0,015 L");
});
