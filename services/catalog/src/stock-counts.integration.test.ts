import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { startCatalog } from "./testing.ts";

type Catalog = Awaited<ReturnType<typeof startCatalog>>;
type Person = ReturnType<Catalog["person"]>;

let catalog: Catalog;
let camping: string;
let chef: Person;
let fridge: string;
let shelf: string; // in the fridge
let freezer: string;

beforeAll(async () => {
  catalog = await startCatalog();
});
afterAll(() => catalog?.stop());

beforeEach(async () => {
  camping = await catalog.newEstablishment("Camping");
  chef = catalog.person(camping);
  fridge = await newZone("Frigo");
  shelf = await newZone("Étagère", { parentZoneId: fridge });
  freezer = await newZone("Congélateur", { zoneType: "frozen" });
});

const newZone = async (name: string, extra: object = {}): Promise<string> =>
  (await chef.call("POST", "/v1/storage-zones", { name, zoneType: "chilled", ...extra })).json().id;
const newItem = async (name: string, extra: object = {}) =>
  (
    await chef.call("POST", "/v1/items", { name, kind: "purchased", baseUnit: "g", ...extra })
  ).json();
const submit = (body: object, person = chef, key?: string) =>
  person.call("POST", "/v1/stock-counts", body, key);
const count = async (zoneId: string | null, itemId: string, quantity: number, extra = {}) =>
  (await submit({ zoneId, lines: [{ itemId, quantity }], ...extra })).json();
const stock = async (itemId: string) =>
  (await chef.call("GET", `/v1/items/${itemId}/stock`)).json();
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

test("a whole count is one call, each quantity the way it was said", async () => {
  const butter = await newItem("Beurre", {
    packagings: [{ label: "Plaquette", baseQuantity: 250 }],
  });
  const soy = await newItem("Sauce soja", { baseUnit: "l" });
  const [plaquette] = butter.packagings;
  const response = await submit({
    zoneId: fridge,
    lines: [
      { itemId: butter.id, quantity: 4, packagingId: plaquette.id },
      { itemId: butter.id, quantity: 0.3, unit: "kg" },
      { itemId: soy.id, quantity: 75, unit: "cl" },
    ],
  });
  expect(response.statusCode).toBe(201);
  expect(response.json()).toMatchObject({
    zoneId: fridge,
    actor: { type: "user", id: chef.id },
    items: [
      {
        name: "Beurre",
        counted: 1300,
        expected: null,
        lines: [
          { quantity: 4, packagingId: plaquette.id, unit: null },
          { quantity: 0.3, packagingId: null, unit: "kg" },
        ],
      },
      { name: "Sauce soja", counted: 0.75 },
    ],
  });
  expect(await stock(butter.id)).toMatchObject({ quantity: 1300, baseUnit: "g" });
});

test.each([
  ["a volume of oil kept in grams", { density: 0.92 }, "g", 1, "l", 920],
  ["a weight of oil kept in liters", { density: 0.92 }, "l", 460, "g", 0.5],
  ["eggs kept in grams", { pieceWeight: 60 }, "g", 12, "pc", 720],
  ["a weight of eggs kept in pieces", { pieceWeight: 60 }, "pc", 1.2, "kg", 20],
])("%s is converted", async (name, extra, baseUnit, quantity, unit, counted) => {
  const item = await newItem(name, { baseUnit, ...extra });
  const saved = (await submit({ lines: [{ itemId: item.id, quantity, unit }] })).json();
  expect(saved.items[0].counted).toBe(counted);
});

test("an item left out keeps its stock, a zero empties it", async () => {
  const butter = await newItem("Beurre");
  const cream = await newItem("Crème");
  await submit({
    zoneId: fridge,
    lines: [
      { itemId: butter.id, quantity: 500 },
      { itemId: cream.id, quantity: 300 },
    ],
  });
  await count(fridge, cream.id, 0);
  expect((await stock(butter.id)).quantity).toBe(500);
  expect(await stock(cream.id)).toMatchObject({
    quantity: 0,
    places: [{ zoneId: fridge, quantity: 0 }],
  });
});

test("nothing is recorded when a single line is wrong", async () => {
  const butter = await newItem("Beurre", { packagings: [{ label: "Bac", baseQuantity: 1e6 }] });
  const cream = await newItem("Crème");
  const archived = await newItem("Vieux");
  await chef.call("POST", `/v1/items/${archived.id}/archive`, { version: 1 });
  const [box] = butter.packagings;
  for (const [line, code] of [
    [{ itemId: randomUUID(), quantity: 1 }, "unknown_item"],
    [{ itemId: archived.id, quantity: 1 }, "unknown_item"],
    [{ itemId: cream.id, quantity: 1, packagingId: box.id }, "unknown_packaging"],
    [{ itemId: cream.id, quantity: 1, unit: "bac" }, "unknown_unit"],
    [{ itemId: cream.id, quantity: 1, unit: "l" }, "unit_not_convertible"],
    [{ itemId: cream.id, quantity: 1, unit: "portion" }, "unit_not_convertible"],
    [{ itemId: butter.id, quantity: 1e6, packagingId: box.id }, "quantity_too_large"],
    [{ itemId: butter.id, quantity: 1, packagingId: box.id, unit: "g" }, "invalid_request"],
    [{ itemId: butter.id, quantity: -1 }, "invalid_request"],
  ] as const) {
    const response = await submit({ lines: [{ itemId: butter.id, quantity: 5 }, line] });
    expect([response.statusCode, response.json().code]).toEqual([400, code]);
  }
  expect((await submit({ lines: [] })).json().code).toBe("invalid_request");
  expect((await stock(butter.id)).places).toEqual([]);
});

test("a repeated request counts once", async () => {
  const butter = await newItem("Beurre");
  const body = { zoneId: fridge, lines: [{ itemId: butter.id, quantity: 5 }] };
  const first = await submit(body, chef, "same-key-1");
  const second = await submit(body, chef, "same-key-1");
  expect(second.json()).toEqual(first.json());
  expect((await chef.call("GET", "/v1/stock-counts")).json().counts).toHaveLength(1);
});

test("the gap with the computed stock is told, and kept as movements", async () => {
  const butter = await newItem("Beurre");
  await count(shelf, butter.id, 400, { countedAt: hoursAgo(3) });
  await count(freezer, butter.id, 900, { countedAt: hoursAgo(3) });
  const saved = await count(fridge, butter.id, 250);
  expect(saved.items[0]).toMatchObject({ counted: 250, expected: 400, misplaced: false });
  const { rows } = await catalog.owner.query(
    `SELECT zone_id, quantity::float FROM stock_movements
     WHERE source_id = $1 AND movement_type = 'adjustment' ORDER BY quantity`,
    [saved.id],
  );
  expect(rows).toEqual([
    { zone_id: shelf, quantity: -400 },
    { zone_id: fridge, quantity: 250 },
  ]);
  expect((await stock(butter.id)).quantity).toBe(1150);
  expect((await chef.call("GET", `/v1/stock-counts/${saved.id}`)).json()).toEqual(saved);
});

test("the zones that were not counted are pointed out", async () => {
  const fries = await newItem("Frites", { zoneIds: [shelf, freezer] });
  expect((await count(fridge, fries.id, 1)).items[0].otherZoneIds).toEqual([freezer]);
  expect((await count(null, fries.id, 1)).items[0].otherZoneIds).toEqual([]);
});

test("what is found again after a similar loss was probably misplaced", async () => {
  const fries = await newItem("Frites");
  await count(fridge, fries.id, 1000, { countedAt: hoursAgo(30) });
  await count(fridge, fries.id, 0, { countedAt: hoursAgo(20) });
  await count(freezer, fries.id, 0, { countedAt: hoursAgo(19) });
  const found = await count(freezer, fries.id, 900, { countedAt: hoursAgo(10) });
  expect(found.items[0]).toMatchObject({ expected: 0, misplaced: true });
  // The same loss does not explain a second gain.
  expect((await count(freezer, fries.id, 1800)).items[0].misplaced).toBe(false);
});

test("a gain that is much larger, or comes much later, is not a misplaced item", async () => {
  const fries = await newItem("Frites");
  await count(fridge, fries.id, 1000, { countedAt: hoursAgo(80) });
  await count(fridge, fries.id, 0, { countedAt: hoursAgo(70) });
  expect((await count(fridge, fries.id, 1000, { countedAt: hoursAgo(5) })).items[0].misplaced).toBe(
    false,
  );
  await count(fridge, fries.id, 0, { countedAt: hoursAgo(4) });
  expect((await count(fridge, fries.id, 5000)).items[0].misplaced).toBe(false);
});

test("a count can be told late, but not ahead of time", async () => {
  const butter = await newItem("Beurre");
  await count(fridge, butter.id, 300);
  await count(fridge, butter.id, 900, { countedAt: hoursAgo(5) });
  expect((await stock(butter.id)).quantity).toBe(300);
  expect((await count(fridge, butter.id, 1, { countedAt: hoursAgo(-1) })).code).toBe(
    "in_the_future",
  );
  // A phone two minutes ahead still counts now.
  await count(fridge, butter.id, 200, { countedAt: hoursAgo(-2 / 60) });
  expect((await stock(butter.id)).quantity).toBe(200);
});

test("someone who only counts is not told what was expected", async () => {
  const butter = await newItem("Beurre");
  await count(fridge, butter.id, 300);
  const cook = catalog.person(camping, ["stock_count.submit"]);
  const body = { zoneId: fridge, lines: [{ itemId: butter.id, quantity: 100 }] };
  expect((await submit(body, cook)).json().items[0]).toMatchObject({
    counted: 100,
    expected: null,
  });
  for (const url of ["/v1/stock-counts", `/v1/items/${butter.id}/stock`]) {
    expect((await cook.call("GET", url)).statusCode).toBe(403);
  }
  const reader = catalog.person(camping, ["stock.view"], "agent");
  expect((await submit(body, reader)).statusCode).toBe(403);
});

test("a restaurant cannot count, or read, what belongs to another", async () => {
  const butter = await newItem("Beurre");
  const saved = await count(fridge, butter.id, 300);
  const rival = catalog.person(await catalog.newEstablishment("Bistro"));
  const line = { itemId: butter.id, quantity: 1 };
  expect((await submit({ lines: [line] }, rival)).json().code).toBe("unknown_item");
  expect((await submit({ zoneId: fridge, lines: [line] }, rival)).json().code).toBe("unknown_zone");
  for (const url of [`/v1/stock-counts/${saved.id}`, `/v1/items/${butter.id}/stock`]) {
    expect((await rival.call("GET", url)).statusCode).toBe(404);
  }
});

test("past counts are read page by page, the most recent first", async () => {
  const butter = await newItem("Beurre");
  for (const hours of [3, 1, 2]) {
    await count(fridge, butter.id, hours, { countedAt: hoursAgo(hours) });
  }
  const first = (await chef.call("GET", "/v1/stock-counts?limit=2")).json();
  const second = (
    await chef.call("GET", `/v1/stock-counts?limit=2&cursor=${first.nextCursor}`)
  ).json();
  const times = [...first.counts, ...second.counts].map((it) => it.countedAt);
  expect(times).toHaveLength(3);
  expect(times).toEqual([...times].sort().reverse());
  expect(first.counts[0].itemCount).toBe(1);
  expect(second.nextCursor).toBeNull();
  expect((await chef.call("GET", "/v1/stock-counts?cursor=abc")).statusCode).toBe(400);
});

test("without a zone, an item kept in a single one is counted there", async () => {
  const lasagna = await newItem("Lasagne", { zoneIds: [freezer] });
  const butter = await newItem("Beurre", { zoneIds: [fridge, freezer] });
  await count(freezer, lasagna.id, 10, { countedAt: hoursAgo(3) });
  const { zoneId, items } = await count(null, lasagna.id, 4, { countedAt: hoursAgo(2) });
  expect(zoneId).toBeNull();
  expect(items[0]).toMatchObject({ counted: 4, expected: 10 });
  expect((await stock(lasagna.id)).places).toMatchObject([{ zoneId: freezer, quantity: 4 }]);
  const { movements } = (await chef.call("GET", `/v1/stock-movements?itemId=${lasagna.id}`)).json();
  expect(movements[0]).toMatchObject({ type: "adjustment", zoneId: freezer, quantity: -6 });

  // Using one afterwards takes it from there, not from a place that would go below zero.
  await chef.call("POST", "/v1/stock-movements", {
    type: "issue",
    lines: [{ itemId: lasagna.id, quantity: 1 }],
  });
  expect((await stock(lasagna.id)).places).toMatchObject([{ zoneId: freezer, quantity: 3 }]);

  // Kept in two: the total is known, not the place.
  await count(null, butter.id, 500);
  expect((await stock(butter.id)).places).toMatchObject([{ zoneId: null, quantity: 500 }]);
});

test("moving an item later does not move what was counted without a zone", async () => {
  const lasagna = await newItem("Lasagne", { zoneIds: [freezer] });
  await count(null, lasagna.id, 4);
  await chef.call("PATCH", `/v1/items/${lasagna.id}`, { version: 1, zoneIds: [fridge] });
  expect((await stock(lasagna.id)).places).toMatchObject([{ zoneId: freezer, quantity: 4 }]);
});
