import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { startCatalog } from "./testing.ts";

type Catalog = Awaited<ReturnType<typeof startCatalog>>;
type Person = ReturnType<Catalog["person"]>;

let catalog: Catalog;
let camping: string;
let chef: Person;
let fridge: string;
let opened: string;
/** Kept in the fridge only. */
let butter: string;
/** Kept in both zones. */
let cream: string;

beforeAll(async () => {
  catalog = await startCatalog();
});
afterAll(() => catalog?.stop());

const post = async (url: string, body: object | undefined, person = chef, key?: string) =>
  person.call("POST", url, body, key);

beforeEach(async () => {
  camping = await catalog.newEstablishment("Camping");
  chef = catalog.person(camping);
  const zone = async (name: string) =>
    (await post("/v1/storage-zones", { name, zoneType: "chilled" })).json().id;
  const item = async (name: string, zoneIds: string[]) =>
    (await post("/v1/items", { name, kind: "purchased", baseUnit: "g", zoneIds })).json().id;
  fridge = await zone("Frigo");
  opened = await zone("Produits ouverts");
  butter = await item("Beurre", [fridge]);
  cream = await item("Crème", [fridge, opened]);
});

const record = (type: string, itemId: string, quantity: number, line = {}, extra = {}) =>
  post("/v1/stock-movements", { type, lines: [{ itemId, quantity, ...line }], ...extra });
const count = (itemId: string, quantity: number, extra = {}) =>
  post("/v1/stock-counts", { zoneId: fridge, lines: [{ itemId, quantity }], ...extra });
const cancel = (id: string) => post(`/v1/stock-movements/${id}/cancel`, undefined);
const stock = async (itemId: string) => {
  const { quantity, places } = (await chef.call("GET", `/v1/items/${itemId}/stock`)).json();
  return {
    total: quantity,
    in: new Map(
      places.map((place: { zoneId: string; quantity: number }) => [place.zoneId, place.quantity]),
    ),
  };
};
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

test("deliveries come in, what is used or lost goes out", async () => {
  await count(butter, 1000, { countedAt: hoursAgo(5) });
  await record("receipt", butter, 2, { unit: "kg" });
  await record("issue", butter, 300);
  await record("waste", butter, 0.5);
  expect((await stock(butter)).total).toBe(2699.5);
});

test("the zone is the usual one if there is only one, and unknown otherwise", async () => {
  const saved = await post("/v1/stock-movements", {
    type: "receipt",
    lines: [
      { itemId: butter, quantity: 1 },
      { itemId: cream, quantity: 2 },
      { itemId: cream, quantity: 3, zoneId: opened },
    ],
  });
  expect(saved.statusCode).toBe(201);
  expect(saved.json().movements).toMatchObject([
    { itemName: "Beurre", zoneId: fridge, quantity: 1, type: "receipt", cancels: null },
    { itemName: "Crème", zoneId: null, quantity: 2 },
    { itemName: "Crème", zoneId: opened, quantity: 3 },
  ]);
});

test("a delivery told after the count that saw it changes nothing", async () => {
  await count(butter, 1000, { countedAt: hoursAgo(2) });
  await record("receipt", butter, 500, {}, { occurredAt: hoursAgo(3) });
  expect((await stock(butter)).total).toBe(1000);
});

test("a transfer moves goods without changing the total", async () => {
  await count(cream, 1000, { countedAt: hoursAgo(1) });
  const body = {
    fromZoneId: fridge,
    toZoneId: opened,
    lines: [{ itemId: cream, quantity: 0.25, unit: "kg" }],
  };
  const { movements } = (await post("/v1/stock-transfers", body)).json();
  expect(movements).toMatchObject([
    { zoneId: fridge, quantity: -250 },
    { zoneId: opened, quantity: 250 },
  ]);
  const after = await stock(cream);
  expect(after.total).toBe(1000);
  expect(after.in.get(opened)).toBe(250);

  // Either half cancels both.
  const cancelled = (await cancel(movements[1].id)).json().movements;
  expect(cancelled).toHaveLength(2);
  expect((await stock(cream)).in.get(opened)).toBe(0);
  expect((await stock(cream)).total).toBe(1000);
  expect((await cancel(movements[0].id)).json().code).toBe("already_cancelled");
});

test("a mistake is cancelled without erasing anything, and only once", async () => {
  const [receipt] = (await record("receipt", butter, 500)).json().movements;
  const [reversal] = (await cancel(receipt.id)).json().movements;
  expect(reversal).toMatchObject({
    type: "receipt",
    quantity: -500,
    cancels: receipt.id,
    occurredAt: receipt.occurredAt,
  });
  expect((await stock(butter)).total).toBe(0);
  expect((await cancel(receipt.id)).json().code).toBe("already_cancelled");
  expect((await cancel(reversal.id)).json().code).toBe("not_cancellable");
  expect((await cancel(randomUUID())).statusCode).toBe(404);

  const { movements } = (await chef.call("GET", `/v1/stock-movements?itemId=${butter}`)).json();
  expect(movements).toHaveLength(2);
  expect(movements.find((it: { id: string }) => it.id === receipt.id).cancelledBy).toBe(
    reversal.id,
  );
});

test("the gap of a count shows up in the history and cannot be cancelled", async () => {
  await record("receipt", butter, 500, {}, { occurredAt: hoursAgo(1) });
  const counted = (await count(butter, 450)).json();
  const { movements } = (await chef.call("GET", "/v1/stock-movements")).json();
  expect(movements[0]).toMatchObject({ type: "adjustment", quantity: -50, countId: counted.id });
  expect((await cancel(movements[0].id)).json().code).toBe("not_cancellable");
});

test("nothing is recorded when a single line is wrong", async () => {
  for (const [line, code] of [
    [{ itemId: butter, quantity: 0 }, "invalid_request"],
    [{ itemId: butter, quantity: -1 }, "invalid_request"],
    [{ itemId: butter, quantity: 1, zoneId: randomUUID() }, "unknown_zone"],
    [{ itemId: butter, quantity: 1, unit: "l" }, "unit_not_convertible"],
    [{ itemId: randomUUID(), quantity: 1 }, "unknown_item"],
  ] as const) {
    const lines = [{ itemId: butter, quantity: 1 }, line];
    const response = await post("/v1/stock-movements", { type: "receipt", lines });
    expect([response.statusCode, response.json().code]).toEqual([400, code]);
  }
  const same = { fromZoneId: fridge, toZoneId: fridge, lines: [{ itemId: butter, quantity: 1 }] };
  expect((await post("/v1/stock-transfers", same)).statusCode).toBe(400);
  expect((await record("adjustment", butter, 1)).statusCode).toBe(400);
  expect((await stock(butter)).total).toBe(0);
});

test("a quantity too small for the base unit is refused", async () => {
  const oil = (await post("/v1/items", { name: "Huile", kind: "purchased", baseUnit: "l" })).json()
    .id;
  expect((await record("issue", oil, 0.1, { unit: "ml" })).json().code).toBe("quantity_too_small");
});

test("a repeated request adds nothing", async () => {
  const body = { type: "receipt", lines: [{ itemId: butter, quantity: 5 }] };
  const first = await post("/v1/stock-movements", body, chef, "same-key-1");
  const second = await post("/v1/stock-movements", body, chef, "same-key-1");
  expect(second.json()).toEqual(first.json());
  expect((await stock(butter)).total).toBe(5);
});

test("recording and reading the history are separate rights", async () => {
  const cook = catalog.person(camping, ["stock_movement.create"]);
  const body = { type: "waste", lines: [{ itemId: butter, quantity: 5 }] };
  expect((await post("/v1/stock-movements", body, cook)).statusCode).toBe(201);
  expect((await cook.call("GET", "/v1/stock-movements")).statusCode).toBe(403);
  const reader = catalog.person(camping, ["stock_movement.view", "stock.view"]);
  expect((await reader.call("GET", "/v1/stock-movements")).json().movements).toHaveLength(1);
  expect((await post("/v1/stock-movements", body, reader)).statusCode).toBe(403);
  expect((await post("/v1/stock-transfers", {}, reader)).statusCode).toBe(403);
});

test("a restaurant cannot see or cancel the movements of another", async () => {
  const [receipt] = (await record("receipt", butter, 500)).json().movements;
  const rival = catalog.person(await catalog.newEstablishment("Bistro"));
  expect((await rival.call("GET", "/v1/stock-movements")).json().movements).toEqual([]);
  expect(
    (await post(`/v1/stock-movements/${receipt.id}/cancel`, undefined, rival)).statusCode,
  ).toBe(404);
});

test("the history is read page by page", async () => {
  for (const hours of [3, 1, 2]) {
    await record("receipt", butter, hours, {}, { occurredAt: hoursAgo(hours) });
  }
  const first = (await chef.call("GET", "/v1/stock-movements?limit=2")).json();
  const rest = (
    await chef.call("GET", `/v1/stock-movements?limit=2&cursor=${first.nextCursor}`)
  ).json();
  const quantities = [...first.movements, ...rest.movements].map((it) => it.quantity);
  expect(quantities).toEqual([1, 2, 3]);
  expect(rest.nextCursor).toBeNull();
});

test("items under their alert level stand out, unless nothing is known about them", async () => {
  const { id: categoryId } = (await post("/v1/categories", { name: "Farines et sucres" })).json();
  const item = async (name: string, minStock: number | null) =>
    (
      await post("/v1/items", {
        name,
        kind: "purchased",
        baseUnit: "g",
        minStock,
        categoryId,
        zoneIds: [fridge],
      })
    ).json().id;
  const flour = await item("Farine", 1000);
  const sugar = await item("Sucre", 1000);
  await item("Sel", 1000); // never counted
  await record("receipt", flour, 999);
  await record("receipt", sugar, 1000);
  await record("issue", butter, 5); // no alert level

  const low = (await chef.call("GET", "/v1/stock?low=true")).json().items;
  expect(low).toEqual([
    {
      itemId: flour,
      name: "Farine",
      categoryId,
      zoneIds: [fridge],
      baseUnit: "g",
      quantity: 999,
      minStock: 1000,
      parLevel: null,
      unitCost: null,
      value: null,
      lastCountedAt: null,
    },
  ]);

  const some = await chef.call("GET", `/v1/stock?itemId=${sugar}&itemId=${butter}`);
  expect(some.json().items).toMatchObject([
    { name: "Beurre", quantity: -5 },
    { name: "Sucre", quantity: 1000 },
  ]);
  const one = (await chef.call("GET", `/v1/stock?itemId=${cream}`)).json().items;
  expect(one).toMatchObject([{ name: "Crème", quantity: null, lastCountedAt: null }]);
  expect((await chef.call("GET", "/v1/stock")).json().items).toHaveLength(5);
  expect((await chef.call("GET", "/v1/stock?itemId=nope")).statusCode).toBe(400);
});

test("what is left is only for those who may see the stock", async () => {
  const cook = catalog.person(camping, ["stock_count.submit"]);
  expect((await cook.call("GET", "/v1/stock")).statusCode).toBe(403);
  await record("receipt", butter, 5);
  const rival = catalog.person(await catalog.newEstablishment("Bistro"));
  expect((await rival.call("GET", `/v1/stock?itemId=${butter}`)).json().items).toEqual([]);
});
