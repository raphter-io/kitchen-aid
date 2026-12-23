import { expect, test } from "vitest";
import { changeDraft, newDraft, toLines, totalOf, unitsFor, usualMeasure } from "./count.ts";

const butter = {
  id: "butter",
  baseUnit: "g",
  packagings: [
    { id: "slab", label: "Plaquette", baseQuantity: 250, isCountDefault: true },
    { id: "box", label: "Carton", baseQuantity: 5000, isCountDefault: false },
  ],
};
const eggs = { id: "eggs", baseUnit: "pc", packagings: [] };

test("an item is counted in its usual packaging, or in its base unit", () => {
  expect(usualMeasure(butter)).toBe("slab");
  expect(usualMeasure(eggs)).toBe("pc");
});

test("quantities in several measures add up", () => {
  const entries = [
    { text: "3", measure: "slab" },
    { text: "0,12", measure: "kg" },
    { text: "", measure: "box" },
  ];
  expect(totalOf(butter, entries)).toBe(870);
});

test("nothing, zero and nonsense are three different things", () => {
  expect(totalOf(eggs, [{ text: " ", measure: "pc" }])).toBeNull();
  expect(totalOf(eggs, [{ text: "0", measure: "pc" }])).toBe(0);
  expect(totalOf(eggs, [{ text: "douze", measure: "pc" }])).toBeNaN();
});

test("a measure that was archived meanwhile is not guessed", () => {
  expect(totalOf(butter, [{ text: "3", measure: "tub" }])).toBeNaN();
});

test("only what was typed is sent, the way it was typed", () => {
  const entries = {
    butter: [
      { text: "3", measure: "slab" },
      { text: "120", measure: "g" },
    ],
    eggs: [{ text: "", measure: "pc" }],
  };
  expect(toLines([butter, eggs], entries)).toEqual([
    { itemId: "butter", quantity: 3, packagingId: "slab" },
    { itemId: "butter", quantity: 120, unit: "g" },
  ]);
});

test("a changed count is a new request, dated from the change", () => {
  const before = newDraft();
  const after = changeDraft(before, "eggs", [{ text: "6", measure: "pc" }]);
  expect(after.key).not.toBe(before.key);
  expect(after.countedAt).not.toBeNull();
});

test("units that are not a weight or a volume stand alone", () => {
  expect(unitsFor("portion")).toEqual([["portion", 1]]);
});
