import { expect, test } from "vitest";
import type { RecipeNeed } from "./api.ts";
import { correct, describeStock, readUsed, weigh } from "./productions.ts";

const can = { id: "can", label: "Boîte", baseQuantity: 4.1, isCountDefault: true };
const beef = { id: "beef", name: "Bœuf", baseUnit: "g", packagings: [] };
const polpa = { id: "polpa", name: "Polpa", baseUnit: "kg", packagings: [can] };
const need = (extra: Partial<RecipeNeed> = {}): RecipeNeed => ({
  itemId: "beef",
  name: "Bœuf",
  baseUnit: "g",
  quantity: 3000,
  stock: 2000,
  missing: 1000,
  recipeId: null,
  archived: false,
  ...extra,
});

test("a correction starts from the recipe, in a unit that reads well", () => {
  expect(correct(beef, 3000)).toMatchObject({ text: "3", measure: "kg" });
  expect(correct(beef, 250)).toMatchObject({ text: "250", measure: "g" });
  expect(correct(beef, 888.889)).toMatchObject({ text: "889" });
  expect(correct(polpa, 0.3)).toMatchObject({ text: "300", measure: "g" });
  expect(correct({ ...beef, baseUnit: "pc" }, 0)).toMatchObject({ measure: "pc" });
});

test("only what differs is sent, and nothing leaves an archived item", () => {
  const cans = { item: polpa, text: "2", measure: "can" };
  expect(readUsed([need(), need({ itemId: "old", archived: true })], [cans])).toEqual({
    used: [
      { itemId: "old", quantity: 0 },
      { itemId: "polpa", quantity: 2, packagingId: "can" },
    ],
  });
  expect(readUsed([need()], [{ ...cans, text: "0" }])).toMatchObject({ used: [{ quantity: 0 }] });
  for (const text of ["", "deux"]) {
    expect(readUsed([need()], [{ ...cans, text }])).toMatchObject({
      problem: expect.stringContaining("« Polpa »"),
    });
  }
});

test("what is missing follows what the cook really takes", () => {
  expect(weigh(need())).toEqual({ quantity: 3000, missing: 1000 });
  const less = { item: beef, text: "1,5", measure: "kg" };
  expect(weigh(need(), less)).toEqual({ quantity: 1500, missing: 0 });
  expect(weigh(need(), { ...less, text: "x" })).toEqual({ quantity: 3000, missing: 1000 });
  expect(weigh(need({ stock: -500 }))).toMatchObject({ missing: 3000 });
  expect(weigh(need({ stock: null }))).toMatchObject({ missing: 0 });
});

test("the stock is told in words", () => {
  expect(describeStock(need(), 1000)).toBe("Il manque 1 kg, il en reste 2 kg");
  expect(describeStock(need({ stock: -500 }), 3000)).toBe("Il manque 3 kg");
  expect(describeStock(need(), 0)).toBe("Il en reste 2 kg");
  expect(describeStock(need({ stock: null }), 0)).toBeUndefined();
});
