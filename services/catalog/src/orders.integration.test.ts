import { randomUUID } from "node:crypto";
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

beforeAll(async () => {
  catalog = await startCatalog();
});
afterAll(() => catalog?.stop());
beforeEach(async () => {
  camping = await catalog.newEstablishment("Camping");
  chef = catalog.person(camping);
});

const post = async (url: string, body: object, person = chef) => {
  const response = await person.call("POST", url, body);
  expect(response.statusCode, response.body).toBeLessThan(300);
  return response.json();
};
const newItem = async (name: string, extra = {}) =>
  (await post("/v1/items", { name, kind: "purchased", baseUnit: "l", ...extra })).id;
const newSupplier = async (name: string) => (await post("/v1/suppliers", { name })).id;
const sell = (supplierId: string, itemId: string, packagings: object[], extra = {}) =>
  post("/v1/supplier-products", {
    supplierId,
    itemId,
    label: "Produit",
    packagings,
    ...extra,
  }) as Promise<Product>;
const count = (itemId: string, quantity: number) =>
  post("/v1/stock-counts", { lines: [{ itemId, quantity }] });
const needs = async (query = "", person = chef) =>
  (await person.call("GET", `/v1/order-needs${query}`)).json().needs;
const packaging = (product: Product, index = 0) => product.packagings[index]?.id ?? "";
const attempt = (url: string, body: object, person = chef) => person.call("POST", url, body);
const edit = (id: string, body: object, person = chef) =>
  person.call("PATCH", `/v1/purchase-orders/${id}`, body);

/** Soy sauce at two suppliers, and a target of 10 L with nothing left. */
async function soySauce() {
  const soy = await newItem("Sauce soja salée", { minStock: 2, parLevel: 10 });
  const wholesaler = await newSupplier("Grossiste");
  const other = await newSupplier("Autre grossiste");
  const bottles = await sell(wholesaler, soy, [
    { label: "Bouteille", baseQuantity: 0.75, isOrdered: false, isInvoiceUnit: true, price: 3 },
    { label: "Carton de 6", baseQuantity: 4.5, price: 18 },
  ]);
  const liters = await sell(other, soy, [{ label: "Bouteille 1 L", baseQuantity: 1, price: 3.7 }]);
  await count(soy, 0);
  return { soy, wholesaler, other, bottles, liters };
}

test("10 L of soy sauce are 3 boxes at one supplier, 10 bottles at the other", async () => {
  const { soy, wholesaler, other } = await soySauce();
  // Nobody is preferred: the cheapest by the liter.
  expect(await needs()).toMatchObject([
    {
      itemId: soy,
      stock: 0,
      onOrder: 0,
      missing: 10,
      supplierName: "Autre grossiste",
      line: { packagingLabel: "Bouteille 1 L", quantity: 10, price: 3.7, total: 37 },
    },
  ]);
  expect(await needs(`?supplierId=${wholesaler}`)).toMatchObject([
    {
      supplierId: wholesaler,
      line: { packagingLabel: "Carton de 6", baseQuantity: 4.5, quantity: 3, total: 54 },
    },
  ]);
  expect(await needs(`?supplierId=${other}`)).toHaveLength(1);
});

test("the preferred product comes first, whatever its price", async () => {
  const { wholesaler, bottles } = await soySauce();
  await chef.call("PATCH", `/v1/supplier-products/${bottles.id}`, {
    version: 1,
    isPreferred: true,
  });
  expect(await needs()).toMatchObject([{ supplierId: wholesaler, line: { quantity: 3 } }]);
});

test.each([
  ["by the box", { baseQuantity: 6 }, 2],
  ["by layers of 4", { baseQuantity: 1, orderMultiple: 4 }, 12],
  ["from 15 on", { baseQuantity: 1, minOrder: 15 }, 15],
  ["from 15 on, by 4", { baseQuantity: 1, orderMultiple: 4, minOrder: 15 }, 16],
  ["exactly", { baseQuantity: 2.5 }, 4],
])("what is ordered is what the supplier accepts: %s", async (_, rules, quantity) => {
  const oil = await newItem("Huile", { minStock: 1, parLevel: 10 });
  await sell(await newSupplier("Grossiste"), oil, [{ label: "Bidon", ...rules }]);
  await count(oil, 0);
  expect((await needs())[0].line.quantity).toBe(quantity);
});

test("only what runs low is needed, and someone has to sell it", async () => {
  await count(await newItem("Assez", { minStock: 2, parLevel: 10 }), 2);
  await newItem("Jamais compté", { minStock: 2 });
  await count(await newItem("Sans alerte"), 0);
  const lonely = await newItem("Sans fournisseur", { minStock: 5 });
  await count(lonely, 3);
  expect(await needs()).toEqual([
    {
      itemId: lonely,
      itemName: "Sans fournisseur",
      baseUnit: "l",
      stock: 3,
      onOrder: 0,
      missing: 2, // without a target, back to the alert level
      supplierId: null,
      supplierName: null,
      line: null,
    },
  ]);
});

test("a stock below zero is a delivery that was not recorded, not a need", async () => {
  const { soy } = await soySauce();
  await post("/v1/stock-movements", { type: "issue", lines: [{ itemId: soy, quantity: 50 }] });
  expect(await needs()).toMatchObject([{ stock: -50, missing: 10 }]);
});

test("what is already ordered is not ordered twice, until it is cancelled", async () => {
  const { other, liters } = await soySauce();
  const order = await post("/v1/purchase-orders", {
    supplierId: other,
    lines: [{ packagingId: packaging(liters), quantity: 1 }],
  });
  expect(await needs()).toMatchObject([{ onOrder: 1, missing: 9, line: { quantity: 9 } }]);
  await edit(order.id, { version: 1, lines: [{ packagingId: packaging(liters), quantity: 10 }] });
  expect(await needs()).toEqual([]);
  await post(`/v1/purchase-orders/${order.id}/send`, { version: 2, through: "phone" });
  expect(await needs()).toEqual([]);
  await post(`/v1/purchase-orders/${order.id}/cancel`, { version: 3 });
  expect(await needs()).toMatchObject([{ onOrder: 0, missing: 10 }]);
});

/** A draft of 3 boxes at the wholesaler. */
async function draft(person = chef) {
  const sauce = await soySauce();
  const order = await post(
    "/v1/purchase-orders",
    {
      supplierId: sauce.wholesaler,
      expectedOn: "2027-01-05",
      note: "Avant 9 h",
      lines: [{ packagingId: packaging(sauce.bottles, 1), quantity: 3 }],
    },
    person,
  );
  return { ...sauce, order };
}

test("a sent order keeps the prices and packagings of its day", async () => {
  const { order, bottles, wholesaler } = await draft();
  expect(order).toMatchObject({
    status: "draft",
    supplierName: "Grossiste",
    expectedOn: "2027-01-05",
    note: "Avant 9 h",
    total: 54,
    sentAt: null,
    actor: { type: "user", id: chef.id },
  });
  const setPrice = (price: number) =>
    post(`/v1/supplier-products/${bottles.id}/prices`, {
      packagingId: packaging(bottles, 1),
      price,
    });
  const read = async () => (await chef.call("GET", `/v1/purchase-orders/${order.id}`)).json();

  await setPrice(20);
  expect((await read()).total).toBe(60); // a draft follows
  const sent = await post(`/v1/purchase-orders/${order.id}/send`, { version: 1, through: "email" });
  expect(sent).toMatchObject({ status: "sent", sentThrough: "email", sentBy: { id: chef.id } });

  await setPrice(30);
  await chef.call("PATCH", `/v1/supplier-products/${bottles.id}`, {
    version: 1,
    packagings: [{ id: packaging(bottles, 1), label: "Carton de 12", baseQuantity: 9 }],
  });
  expect(await read()).toMatchObject({
    total: 60,
    lines: [{ packagingLabel: "Carton de 6", baseQuantity: 4.5, quantity: 3, price: 20 }],
  });
  const change = await edit(order.id, { version: 2, note: "x" });
  expect(change.json().code).toBe("not_a_draft");
  const again = await attempt(`/v1/purchase-orders/${order.id}/send`, {
    version: 2,
    through: "email",
  });
  expect(again.json().code).toBe("not_a_draft");
  expect(wholesaler).toBe(sent.supplierId);
});

test("an agent prepares, a person sends", async () => {
  // Even one that was given every permission.
  const agent = catalog.person(camping, CHEF, "agent");
  const { order } = await draft(agent);
  expect(order.actor).toMatchObject({ type: "agent", id: agent.id });
  const send = { version: 1, through: "website" };
  const refused = await attempt(`/v1/purchase-orders/${order.id}/send`, send, agent);
  expect([refused.statusCode, refused.json().code]).toEqual([403, "person_required"]);

  await post(`/v1/purchase-orders/${order.id}/send`, send);
  const cancelled = await attempt(`/v1/purchase-orders/${order.id}/cancel`, { version: 2 }, agent);
  expect(cancelled.json().code).toBe("person_required");
});

test("whoever only prepares cannot send, nor call off what was sent", async () => {
  const { order } = await draft();
  const helper = catalog.person(camping, ["order.prepare"]);
  const url = `/v1/purchase-orders/${order.id}`;
  const seen = (await helper.call("GET", url)).json();
  expect(seen).toMatchObject({ total: null, lines: [{ quantity: 3, price: null, total: null }] });
  expect((await needs("", helper)).length).toBe(0);
  const send = { version: 1, through: "phone" };
  expect((await attempt(`${url}/send`, send, helper)).statusCode).toBe(403);
  await post(`${url}/send`, send);
  expect((await attempt(`${url}/cancel`, { version: 2 }, helper)).statusCode).toBe(403);

  const cook = catalog.person(camping, ["stock.view"]);
  for (const path of [url, "/v1/purchase-orders", "/v1/order-needs"]) {
    expect((await cook.call("GET", path)).statusCode, path).toBe(403);
  }
});

test("a draft only holds what its supplier lets people order", async () => {
  const { wholesaler, bottles, liters } = await soySauce();
  const refused = async (lines: object[]) =>
    (await attempt("/v1/purchase-orders", { supplierId: wholesaler, lines })).json().code;
  expect(await refused([{ packagingId: packaging(liters), quantity: 1 }])).toBe(
    "unknown_packaging",
  );
  expect(await refused([{ packagingId: packaging(bottles), quantity: 1 }])).toBe(
    "unknown_packaging", // the bottle is only for the invoice
  );
  const box = { packagingId: packaging(bottles, 1), quantity: 1 };
  expect(await refused([box, box])).toBe("invalid_request");
  expect(await refused([])).toBe("invalid_request");
  const nobody = { supplierId: randomUUID(), lines: [box] };
  expect((await attempt("/v1/purchase-orders", nobody)).json().code).toBe("unknown_supplier");
});

test("a line that can no longer be ordered blocks the sending until it is removed", async () => {
  const { order, bottles } = await draft();
  await post(`/v1/supplier-products/${bottles.id}/archive`, { version: 1 });
  const url = `/v1/purchase-orders/${order.id}`;
  expect((await chef.call("GET", url)).json().lines).toMatchObject([{ orderable: false }]);
  const send = { version: 1, through: "phone" };
  expect((await attempt(`${url}/send`, send)).json().code).toBe("not_orderable");
});

test("two people do not overwrite each other's draft", async () => {
  const { order } = await draft();
  expect((await edit(order.id, { version: 1, note: null })).json().note).toBeNull();
  expect((await edit(order.id, { version: 1, note: "x" })).json().code).toBe("version_conflict");
});

test("orders are listed the most recent first, page by page", async () => {
  const { wholesaler, other, bottles, liters, order } = await draft();
  const second = await post("/v1/purchase-orders", {
    supplierId: other,
    lines: [{ packagingId: packaging(liters), quantity: 1 }],
  });
  const third = await post("/v1/purchase-orders", {
    supplierId: wholesaler,
    lines: [{ packagingId: packaging(bottles, 1), quantity: 1 }],
  });
  const list = async (query: string) =>
    (await chef.call("GET", `/v1/purchase-orders?${query}`)).json();
  const ids = (page: { orders: { id: string }[] }) => page.orders.map(({ id }) => id);
  const first = await list("limit=2");
  expect(ids(first)).toEqual([third.id, second.id]);
  const rest = await list(`limit=2&cursor=${first.nextCursor}`);
  expect([ids(rest), rest.nextCursor]).toEqual([[order.id], null]);
  await post(`/v1/purchase-orders/${second.id}/cancel`, { version: 1 });
  expect(ids(await list("status=cancelled"))).toEqual([second.id]);
  expect(ids(await list(`status=draft&supplierId=${wholesaler}`))).toEqual([third.id, order.id]);
});

test("another establishment sees nothing of it", async () => {
  const { order, wholesaler, bottles } = await draft();
  const rival = catalog.person(await catalog.newEstablishment("Bistro"));
  expect((await rival.call("GET", `/v1/purchase-orders/${order.id}`)).statusCode).toBe(404);
  expect((await rival.call("GET", "/v1/purchase-orders")).json().orders).toEqual([]);
  const lines = [{ packagingId: packaging(bottles, 1), quantity: 1 }];
  const spy = await attempt("/v1/purchase-orders", { supplierId: wholesaler, lines }, rival);
  expect(spy.json().code).toBe("unknown_supplier");
});
