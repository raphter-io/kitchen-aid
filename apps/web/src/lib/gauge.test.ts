import { expect, test } from "vitest";
import { gaugeOf } from "./gauge.ts";

test("the gauge fills up to the stock aimed for, or else to the alert level", () => {
  expect(gaugeOf(1250, { minStock: 2500, parLevel: 5000 })).toBe(0.25);
  expect(gaugeOf(1250, { minStock: 2500, parLevel: null })).toBe(0.5);
});

test("the gauge never overflows, even below zero", () => {
  expect(gaugeOf(9000, { minStock: 2500, parLevel: 5000 })).toBe(1);
  expect(gaugeOf(-300, { minStock: 2500, parLevel: null })).toBe(0);
});

test("without any level there is no gauge", () => {
  expect(gaugeOf(500, { minStock: null, parLevel: null })).toBeNull();
  expect(gaugeOf(500, { minStock: 0, parLevel: null })).toBeNull();
});
