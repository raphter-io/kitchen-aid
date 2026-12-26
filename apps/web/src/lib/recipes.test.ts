import { expect, test } from "vitest";
import type { RecipeLine } from "./api.ts";
import { describeGross, describeQuantity, newRow, readRows, toRow } from "./recipes.ts";

const can = { id: "can", label: "Boîte 5/1", baseQuantity: 4.1, isCountDefault: true };
const tomatoes = { id: "polpa", name: "Polpa", baseUnit: "kg", packagings: [can], archived: false };
const onions = { id: "onions", name: "Oignons", baseUnit: "g", packagings: [], archived: false };
const line = (extra: Partial<RecipeLine>): RecipeLine => ({
  itemId: "polpa",
  name: "Polpa",
  baseUnit: "kg",
  quantity: 2,
  packagingId: "can",
  packagingLabel: "Boîte 5/1",
  unit: null,
  lossPercent: 0,
  netQuantity: 8.2,
  grossQuantity: 8.2,
  recipeId: null,
  archived: false,
  ...extra,
});

test("an ingredient starts in what the kitchen counts it in", () => {
  expect(newRow(tomatoes)).toMatchObject({ text: "", measure: "can" });
  expect(newRow(onions)).toMatchObject({ measure: "g" });
});

test("a line is changed as it was said, unless its packaging is gone", () => {
  expect(toRow(line({}), tomatoes)).toMatchObject({ text: "2", measure: "can", loss: "" });
  const gone = { ...tomatoes, packagings: [] };
  expect(toRow(line({}), gone)).toMatchObject({ text: "8,2", measure: "kg" });
  const inGrams = line({ packagingId: null, unit: "g", quantity: 500, lossPercent: 12.5 });
  expect(toRow(inGrams, tomatoes)).toMatchObject({ text: "500", measure: "g", loss: "12,5" });
});

test("rows are sent in the words of the chef", () => {
  const rows = [
    { ...newRow(tomatoes), text: "2" },
    { ...newRow(onions), text: "1,5", measure: "kg", loss: "20" },
  ];
  expect(readRows(rows)).toEqual({
    lines: [
      { itemId: "polpa", quantity: 2, packagingId: "can", lossPercent: 0 },
      { itemId: "onions", quantity: 1.5, unit: "kg", lossPercent: 20 },
    ],
  });
});

test.each([
  ["nothing", [], "au moins un ingrédient"],
  ["no quantity", [newRow(onions)], "« Oignons »"],
  ["zero", [{ ...newRow(onions), text: "0" }], "« Oignons »"],
  ["nonsense", [{ ...newRow(onions), text: "un peu" }], "« Oignons »"],
  ["a loss of everything", [{ ...newRow(onions), text: "1", loss: "100" }], "La perte"],
  ["an unreadable loss", [{ ...newRow(onions), text: "1", loss: "-" }], "La perte"],
])("%s is explained", (_, rows, reason) => {
  expect(readRows(rows)).toEqual({ problem: expect.stringContaining(reason) });
});

test("a loss says what to take out of the stock", () => {
  const row = { ...newRow(onions), text: "1", measure: "kg" };
  expect(describeGross({ ...row, loss: "20" })).toBe("1,25 kg à sortir du stock");
  expect(describeGross(row)).toBeUndefined();
  expect(describeGross({ ...row, loss: "100" })).toBeUndefined();
});

test("quantities read the way they were said", () => {
  expect(describeQuantity(line({}))).toBe("2 × Boîte 5/1 (8,2 kg)");
  expect(describeQuantity(line({ packagingLabel: null, unit: "g", quantity: 500 }))).toBe("500 g");
});
