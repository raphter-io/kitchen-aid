import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { CHEF, startCatalog } from "./testing.ts";

type Catalog = Awaited<ReturnType<typeof startCatalog>>;
type Person = ReturnType<Catalog["person"]>;

let catalog: Catalog;
let camping: string;
let chef: Person;
let fridge: string;
/** Ordered: 3 boxes of 6 bottles of 0.75 L at 18, invoiced by the bottle. */
let soy: string;
let sauce: { id: string; packagings: { id: string }[] };
let bottle: string;
let box: string;
/** Ordered: 2 tubs of 5 kg, without any known price. */
let butter: string;
let tub: string;
let order: { id: string; version: number };

beforeAll(async () => {
  catalog = await startCatalog();
});
afterAll(() => catalog?.stop());

const post = async (url: string, body?: object, person = chef) => {
  const response = await person.call("POST", url, body);
  expect(response.statusCode, response.body).toBeLessThan(300);
  return response.json();
};
const attempt = (body: object, person = chef) =>
  person.call("POST", `/v1/purchase-orders/${order.id}/deliveries`, body);
const receive = async (lines: object[], extra = {}) => {
  const response = await attempt({ version: order.version, complete: true, lines, ...extra });
  expect(response.statusCode, response.body).toBe(201);
  order = response.json();
  return response.json();
};
const stock = async (itemId: string) =>
  (await chef.call("GET", `/v1/items/${itemId}/stock`)).json();
const history = async (itemId: string) =>
  (await chef.call("GET", `/v1/stock-movements?itemId=${itemId}`)).json().movements;
const needs = async () => (await chef.call("GET", "/v1/order-needs")).json().needs;

beforeEach(async () => {
  camping = await catalog.newEstablishment("Camping");
  chef = catalog.person(camping);
  fridge = (await post("/v1/storage-zones", { name: "Frigo", zoneType: "chilled" })).id;
  const item = async (name: string, baseUnit: string, extra = {}) =>
    (await post("/v1/items", { name, kind: "purchased", baseUnit, ...extra })).id;
  soy = await item("Sauce soja", "l", { minStock: 5, parLevel: 13.5, zoneIds: [fridge] });
  butter = await item("Beurre", "g");
  const supplierId = (await post("/v1/suppliers", { name: "Grossiste" })).id;
  sauce = await post("/v1/supplier-products", {
    supplierId,
    itemId: soy,
    label: "Sauce soja 75 cl",
    packagings: [
      { label: "Bouteille", baseQuantity: 0.75, isOrdered: false, isInvoiceUnit: true, price: 3 },
      { label: "Carton de 6", baseQuantity: 4.5, price: 18 },
    ],
  });
  [bottle, box] = sauce.packagings.map(({ id }) => id) as [string, string];
  const tubs = await post("/v1/supplier-products", {
    supplierId,
    itemId: butter,
    label: "Beurre",
    packagings: [{ label: "Bac", baseQuantity: 5000 }],
  });
  tub = tubs.packagings[0].id;
  await post("/v1/stock-counts", { lines: [{ itemId: soy, quantity: 0 }] });
  const draft = await post("/v1/purchase-orders", {
    supplierId,
    lines: [
      { packagingId: box, quantity: 3 },
      { packagingId: tub, quantity: 2 },
    ],
  });
  order = await post(`/v1/purchase-orders/${draft.id}/send`, { version: 1, through: "phone" });
});

test("a missing box is noted, and only what arrived enters the stock", async () => {
  const received = await receive([
    { packagingId: box, quantity: 2 },
    { packagingId: tub, quantity: 0 },
  ]);
  expect(received).toMatchObject({
    status: "received",
    lines: [
      { quantity: 3, received: 2 },
      { quantity: 2, received: 0 },
    ],
  });
  expect(received.receivedAt).not.toBeNull();
  expect(await stock(soy)).toMatchObject({
    quantity: 9,
    unitCost: 4,
    value: 36,
    places: expect.arrayContaining([expect.objectContaining({ zoneId: fridge, quantity: 9 })]),
  });
  expect(await history(soy)).toMatchObject([{ type: "receipt", quantity: 9, orderId: order.id }]);
  expect((await stock(butter)).quantity).toBe(0);
});

test("nothing that did not arrive goes unsaid", async () => {
  const forgotten = await attempt({
    version: order.version,
    complete: true,
    lines: [{ packagingId: box, quantity: 3 }],
  });
  expect(forgotten.json().code).toBe("line_missing");
  expect((await stock(soy)).quantity).toBe(0);
});

test("the rest can come later, and stays on order until then", async () => {
  const partly = await receive([{ packagingId: box, quantity: 1 }], { complete: false });
  expect(partly).toMatchObject({ status: "sent", receivedAt: null, lines: [{ received: 1 }, {}] });
  // 4.5 L there, 9 L still to come: the alert level of 5 L is not reached.
  expect(await needs()).toEqual([]);
  const rest = await receive([
    { packagingId: box, quantity: 2 },
    { packagingId: tub, quantity: 2 },
  ]);
  expect(rest).toMatchObject({ status: "received", lines: [{ received: 3 }, { received: 2 }] });
  expect((await stock(soy)).quantity).toBe(13.5);
});

test("what never came is needed again", async () => {
  await receive([
    { packagingId: box, quantity: 1 },
    { packagingId: tub, quantity: 0 },
  ]);
  expect(await needs()).toMatchObject([{ itemId: soy, stock: 4.5, onOrder: 0, missing: 9 }]);
});

test("the price of the invoice is what the stock costs, and becomes the supplier's", async () => {
  await receive([
    { packagingId: box, quantity: 3, price: 21 },
    { packagingId: tub, quantity: 2, price: 45 },
  ]);
  expect(await stock(soy)).toMatchObject({ value: 63 });
  expect((await stock(butter)).unitCost).toBe(0.009);
  const product = (await chef.call("GET", `/v1/supplier-products/${sauce.id}`)).json();
  // Told by the box, it also moves the bottle, which is what suppliers are compared by.
  expect(product.packagings).toMatchObject([
    { id: bottle, price: 3.5 },
    { id: box, price: 21 },
  ]);
  expect(product.unitPrice).toBeCloseTo(3.5 / 0.75, 6);
  const { prices } = (await chef.call("GET", `/v1/supplier-products/${sauce.id}/prices`)).json();
  expect(prices[0].source).toBe("invoice");
  // The order itself still says what was agreed.
  expect(order).toMatchObject({ total: 54 });
});

test("a mistake is cancelled, then recorded again", async () => {
  await receive([
    { packagingId: box, quantity: 30 },
    { packagingId: tub, quantity: 2 },
  ]);
  const [movement] = await history(soy);
  await post(`/v1/stock-movements/${movement.id}/cancel`);
  const read = (await chef.call("GET", `/v1/purchase-orders/${order.id}`)).json();
  expect(read.lines).toMatchObject([{ received: 0 }, { received: 2 }]);
  await receive([{ packagingId: box, quantity: 3 }]);
  expect(order).toMatchObject({ status: "received", lines: [{ received: 3 }, { received: 2 }] });
  expect((await stock(soy)).quantity).toBe(13.5);
});

test("the same delivery sent twice enters once", async () => {
  const body = {
    version: order.version,
    complete: false,
    lines: [{ packagingId: box, quantity: 1 }],
  };
  const url = `/v1/purchase-orders/${order.id}/deliveries`;
  const first = await chef.call("POST", url, body, "same-key-1");
  const second = await chef.call("POST", url, body, "same-key-1");
  expect(second.json()).toEqual(first.json());
  expect((await stock(soy)).quantity).toBe(4.5);
});

test("only what was ordered and sent can be received", async () => {
  const wrong = [{ packagingId: bottle, quantity: 1 }];
  const refused = await attempt({ version: order.version, complete: false, lines: wrong });
  expect(refused.json().code).toBe("unknown_packaging");
  const cancelled = await post(`/v1/purchase-orders/${order.id}/cancel`, {
    version: order.version,
  });
  const lines = [{ packagingId: box, quantity: 1 }];
  const late = await attempt({ version: cancelled.version, complete: false, lines });
  expect(late.json().code).toBe("not_sent");
});

test("an order that partly arrived is completed, not cancelled", async () => {
  await receive([{ packagingId: box, quantity: 1 }], { complete: false });
  const url = `/v1/purchase-orders/${order.id}/cancel`;
  const refused = await chef.call("POST", url, { version: order.version });
  expect(refused.json().code).toBe("already_received");
});

test("whoever receives needs no right on orders, and does not see nor set prices", async () => {
  const cook = catalog.person(
    camping,
    CHEF.filter((it) => !/^(supplier|order)\./.test(it)),
  );
  const seen = (await cook.call("GET", `/v1/purchase-orders/${order.id}`)).json();
  expect(seen).toMatchObject({ total: null, lines: [{ quantity: 3, price: null }, {}] });
  const line = { packagingId: box, quantity: 3 };
  const body = { version: order.version, complete: false };
  const priced = await attempt({ ...body, lines: [{ ...line, price: 1 }] }, cook);
  expect(priced.statusCode).toBe(403);
  expect((await attempt({ ...body, lines: [line] }, cook)).statusCode).toBe(201);
  expect(await stock(soy)).toMatchObject({ quantity: 13.5, unitCost: 4 });

  const reader = catalog.person(camping, ["stock.view", "order.prepare"]);
  expect((await attempt({ ...body, lines: [line] }, reader)).statusCode).toBe(403);
});
