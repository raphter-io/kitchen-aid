import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { CHEF, startCatalog } from "./testing.ts";

type Catalog = Awaited<ReturnType<typeof startCatalog>>;
type Person = ReturnType<Catalog["person"]>;
interface Product {
  id: string;
  packagings: { id: string }[];
}

let catalog: Catalog;
let camping: string;
let chef: Person;
let butter: string;

beforeAll(async () => {
  catalog = await startCatalog();
});
afterAll(() => catalog?.stop());

const post = async (url: string, body?: object, person = chef) => {
  const response = await person.call("POST", url, body);
  expect(response.statusCode, response.body).toBeLessThan(300);
  return response.json();
};
const newItem = async (name: string) =>
  (await post("/v1/items", { name, kind: "purchased", baseUnit: "g" })).id;

beforeEach(async () => {
  camping = await catalog.newEstablishment("Camping");
  chef = catalog.person(camping);
  butter = await newItem("Beurre");
});

/** Sold by the kilo, at this price. */
const sell = async (price: number, extra = {}): Promise<Product> => {
  const supplier = await post("/v1/suppliers", { name: `Grossiste à ${price}` });
  return post("/v1/supplier-products", {
    supplierId: supplier.id,
    itemId: butter,
    label: "Beurre",
    packagings: [{ label: "Kilo", baseQuantity: 1000, price }],
    ...extra,
  });
};
const day = (shift: number) => new Date(Date.now() + shift * 86_400_000).toISOString().slice(0, 10);
const setPrice = (product: Product, price: number, validFrom = day(0)) =>
  post(`/v1/supplier-products/${product.id}/prices`, {
    packagingId: product.packagings[0]?.id,
    price,
    validFrom,
  });
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const move = async (type: string, kilos: number, line = {}, extra = {}) => {
  const lines = [{ itemId: butter, quantity: kilos, unit: "kg", ...line }];
  return (await post("/v1/stock-movements", { type, lines, ...extra })).movements[0];
};
const stock = async (person = chef) =>
  (await person.call("GET", `/v1/items/${butter}/stock`)).json();
const history = async (person = chef) =>
  (await person.call("GET", `/v1/stock-movements?itemId=${butter}`)).json().movements;

test("changing a price does not change the past", async () => {
  const product = await sell(8);
  expect(await move("receipt", 10)).toMatchObject({ quantity: 10_000, unitCost: 0.008 });
  expect(await stock()).toMatchObject({ unitCost: 0.008, value: 80 });

  await setPrice(product, 10);
  expect(await stock()).toMatchObject({ unitCost: 0.008, value: 80 });
  expect(await move("waste", 1)).toMatchObject({ quantity: -1000, unitCost: 0.008 });

  // The next delivery is paid at the new price, and the stock follows the last price paid.
  expect(await move("receipt", 1)).toMatchObject({ unitCost: 0.01 });
  expect(await stock()).toMatchObject({ quantity: 10_000, unitCost: 0.01, value: 100 });
  const costs = (await history()).map((it: { unitCost: number }) => it.unitCost);
  expect(costs).toEqual([0.01, 0.008, 0.008]);
});

test("the price paid wins over the supplier's, down to a fraction of a cent", async () => {
  await sell(8);
  expect(await move("receipt", 3, { totalPrice: 1 })).toMatchObject({ unitCost: 0.00033333 });
  expect((await stock()).value).toBe(1);
  expect(await move("receipt", 1, { totalPrice: 0 })).toMatchObject({ unitCost: 0 });
});

test("only a delivery has a price", async () => {
  const lines = [{ itemId: butter, quantity: 1, totalPrice: 5 }];
  const refused = await chef.call("POST", "/v1/stock-movements", { type: "waste", lines });
  expect(refused.json().code).toBe("invalid_request");
});

test("a delivery told late is taken at the price of its day", async () => {
  const product = await sell(8);
  await setPrice(product, 6, day(-20));
  const late = await move("receipt", 1, {}, { occurredAt: daysAgo(10) });
  expect(late.unitCost).toBe(0.006);
  // Older than any price: nobody knows.
  const old = await move("receipt", 1, {}, { occurredAt: daysAgo(40) });
  expect(old.unitCost).toBeNull();
  expect((await stock()).unitCost).toBe(0.006);
});

test("without a delivery, the stock is worth what the preferred supplier asks", async () => {
  await sell(8, { isPreferred: true });
  const other = await sell(7);
  await post("/v1/stock-counts", { lines: [{ itemId: butter, quantity: 2, unit: "kg" }] });
  expect(await stock()).toMatchObject({ unitCost: 0.008, value: 16 });
  await setPrice(other, 5, day(0));
  expect((await stock()).value).toBe(16);
});

test("a price for later does not count yet, nor one of an archived product", async () => {
  const product = await sell(8);
  await setPrice(product, 20, day(5));
  await move("issue", 1);
  expect(await stock()).toMatchObject({ unitCost: 0.008, value: 0 }); // below zero
  await post(`/v1/supplier-products/${product.id}/archive`, { version: 1 });
  expect((await stock()).unitCost).toBeNull();
});

test("a cancelled delivery no longer gives the price", async () => {
  await move("receipt", 1, { totalPrice: 8 });
  const wrong = await move("receipt", 1, { totalPrice: 80 });
  expect((await stock()).unitCost).toBe(0.08);
  const { movements } = await post(`/v1/stock-movements/${wrong.id}/cancel`);
  expect(movements[0]).toMatchObject({ quantity: -1000, unitCost: 0.08 });
  expect(await stock()).toMatchObject({ unitCost: 0.008, value: 8 });
});

test("the gap of a count keeps its cost", async () => {
  await move("receipt", 2, { totalPrice: 16 }, { occurredAt: daysAgo(1) });
  await post("/v1/stock-counts", { lines: [{ itemId: butter, quantity: 1500 }] });
  const [gap] = await history();
  expect(gap).toMatchObject({ type: "adjustment", quantity: -500, unitCost: 0.008 });
});

test("the whole stock adds up, whatever has no known cost", async () => {
  const flour = await newItem("Farine");
  const mystery = await newItem("Mystère");
  await move("receipt", 1, { totalPrice: 8.1 });
  await move("receipt", 1, { itemId: flour, totalPrice: 0.2 });
  await move("receipt", 1, { itemId: mystery });
  const { items, totalValue } = (await chef.call("GET", "/v1/stock")).json();
  expect(totalValue).toBe(8.3);
  expect(items).toMatchObject([
    { name: "Beurre", unitCost: 0.0081, value: 8.1 },
    { name: "Farine", value: 0.2 },
    { name: "Mystère", quantity: 1000, unitCost: null, value: null },
  ]);
});

test("costs are only for those who see the prices", async () => {
  const cook = catalog.person(
    camping,
    CHEF.filter((it) => !it.startsWith("supplier.")),
  );
  await move("receipt", 1, { totalPrice: 8 });
  expect(await stock(cook)).toMatchObject({ quantity: 1000, unitCost: null, value: null });
  expect((await history(cook))[0].unitCost).toBeNull();
  const overview = (await cook.call("GET", "/v1/stock")).json();
  expect(overview).toMatchObject({ totalValue: null, items: [{ unitCost: null, value: null }] });
  const lines = [{ itemId: butter, quantity: 1 }];
  const { movements } = await post("/v1/stock-movements", { type: "issue", lines }, cook);
  expect(movements[0].unitCost).toBeNull();
  expect((await history())[0].unitCost).toBe(0.008);
});
