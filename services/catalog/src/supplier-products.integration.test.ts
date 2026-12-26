import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { startCatalog } from "./testing.ts";

type Catalog = Awaited<ReturnType<typeof startCatalog>>;
type Person = ReturnType<Catalog["person"]>;

let catalog: Catalog;
let camping: string;
let chef: Person;
let rival: Person;
let wholesaler: string;

beforeAll(async () => {
  catalog = await startCatalog();
  camping = await catalog.newEstablishment("Camping");
  chef = catalog.person(camping);
  rival = catalog.person(await catalog.newEstablishment("Bistro"));
  wholesaler = await newSupplier("Grossiste");
});

afterAll(() => catalog?.stop());

const newSupplier = async (name: string) =>
  (await chef.call("POST", "/v1/suppliers", { name })).json().id;
const newItem = async (name: string, baseUnit = "g") =>
  (await chef.call("POST", "/v1/items", { name, kind: "purchased", baseUnit })).json().id;
const add = (body: object, person = chef) => person.call("POST", "/v1/supplier-products", body);
const added = async (body: object) => {
  const response = await add(body);
  expect(response.statusCode, response.body).toBe(201);
  return response.json();
};
const box = { label: "Carton", baseQuantity: 5000 };
const simple = async (name: string, extra: object = {}) =>
  added({
    supplierId: wholesaler,
    itemId: await newItem(name),
    label: name,
    packagings: [box],
    ...extra,
  });
const edit = (id: string, body: object) => chef.call("PATCH", `/v1/supplier-products/${id}`, body);
const read = async (id: string) => (await chef.call("GET", `/v1/supplier-products/${id}`)).json();
const list = async (query: string, person = chef) =>
  (await person.call("GET", `/v1/supplier-products?${query}`)).json().products;
const setPrice = async (product: { id: string; packagings: { id: string }[] }, body: object) =>
  chef.call("POST", `/v1/supplier-products/${product.id}/prices`, {
    packagingId: product.packagings[0]?.id,
    ...body,
  });
const day = (shift: number) => new Date(Date.now() + shift * 86_400_000).toISOString().slice(0, 10);

test("the soy sauce of the data model: two suppliers compared by the liter", async () => {
  const soy = await newItem("Sauce soja salée", "l");
  const other = await newSupplier("Autre grossiste");
  const bottles = await added({
    supplierId: wholesaler,
    itemId: soy,
    label: "Sauce soja 75 cl",
    packagings: [
      { label: "Bouteille", baseQuantity: 0.75, isOrdered: false, isInvoiceUnit: true, price: 3 },
      { label: "Carton de 6", baseQuantity: 4.5, price: 18.9 },
    ],
  });
  await added({
    supplierId: other,
    itemId: soy,
    label: "Sauce soja 1 L",
    packagings: [{ label: "Litre", baseQuantity: 1, isInvoiceUnit: true, price: 3.7 }],
  });
  // The bottle is what gets paid: its price is the one that counts.
  expect(bottles).toMatchObject({
    itemName: "Sauce soja salée",
    supplierName: "Grossiste",
    baseUnit: "l",
    unitPrice: 4,
    previousUnitPrice: null,
    packagings: [
      { isOrdered: false, isInvoiceUnit: true, orderMultiple: 1, minOrder: null, price: 3 },
      { isOrdered: true, isInvoiceUnit: false, price: 18.9 },
    ],
  });
  const offers = await list(`itemId=${soy}`);
  expect(offers.map((it: { unitPrice: number }) => it.unitPrice).sort()).toEqual([3.7, 4]);
});

test("a price starts on a day, and never erases the one before", async () => {
  const product = await simple("Beurre doux");
  await setPrice(product, { price: 40, validFrom: day(-30) });
  await setPrice(product, { price: 45, validFrom: day(-2), source: "invoice" });
  const answer = await setPrice(product, { price: 50, validFrom: day(7), source: "price_list" });
  // Next week's price is known, but does not apply yet.
  expect(answer.json()).toMatchObject({
    unitPrice: 0.009,
    previousUnitPrice: 0.008,
    pricedFrom: day(-2),
    version: 1,
  });
  const history = await chef.call("GET", `/v1/supplier-products/${product.id}/prices?limit=2`);
  expect(history.json().prices).toMatchObject([
    { price: 50, source: "price_list", validFrom: day(7) },
    { price: 45, source: "invoice", packagingLabel: "Carton", actor: { id: chef.id } },
  ]);
  const next = await chef.call(
    "GET",
    `/v1/supplier-products/${product.id}/prices?cursor=${history.json().nextCursor}`,
  );
  expect(next.json()).toMatchObject({ prices: [{ price: 40 }], nextCursor: null });
});

test("a wrong price is fixed by the right one on the same day", async () => {
  const product = await simple("Farine");
  await setPrice(product, { price: 5, validFrom: day(-9) });
  await setPrice(product, { price: 600, validFrom: day(-1) });
  const fixed = (await setPrice(product, { price: 6, validFrom: day(-1) })).json();
  expect(fixed).toMatchObject({ unitPrice: 0.0012, previousUnitPrice: 0.001 });
  const history = await chef.call("GET", `/v1/supplier-products/${product.id}/prices`);
  expect(history.json().prices.map((it: { price: number }) => it.price)).toEqual([6, 5]);
});

test("the same price again adds nothing, so a rise stays visible", async () => {
  const product = await simple("Sucre");
  await setPrice(product, { price: 5, validFrom: day(-20) });
  await setPrice(product, { price: 6, validFrom: day(-10) });
  const again = (await setPrice(product, { price: 6 })).json();
  expect(again).toMatchObject({ pricedFrom: day(-10), previousUnitPrice: 0.001 });

  const risen = async (since: string) =>
    (await list(`risenSince=${since}`)).map((it: { id: string }) => it.id);
  expect(await risen(day(-15))).toContain(product.id);
  expect(await risen(day(-5))).not.toContain(product.id);
  await setPrice(product, { price: 4 });
  expect(await risen(day(-15))).not.toContain(product.id);
});

test("a box that shrinks at the same price costs more, and past prices do not move", async () => {
  const product = await simple("Riz");
  await setPrice(product, { price: 10, validFrom: day(-5) });
  const [{ id }] = product.packagings;
  const smaller = { id, label: "Carton", baseQuantity: 4000 };
  const unpriced = (await edit(product.id, { version: 1, packagings: [smaller] })).json();
  expect(unpriced).toMatchObject({ unitPrice: null, packagings: [{ id, price: null }] });
  const priced = (await setPrice(product, { price: 10 })).json();
  expect(priced).toMatchObject({ unitPrice: 0.0025, previousUnitPrice: 0.002 });
});

test("packagings are changed, added and archived in one go", async () => {
  const product = await simple("Lait", {
    packagings: [
      { ...box, price: 9 },
      { label: "Palette", baseQuantity: 100_000 },
    ],
  });
  const [kept, dropped] = product.packagings;
  const packagings = [
    { label: "Brique", baseQuantity: 1000, isInvoiceUnit: true, price: 2 },
    { id: kept.id, label: "Carton de 5", baseQuantity: 5000, orderMultiple: 2, minOrder: 4 },
  ];
  const changed = (await edit(product.id, { version: 1, packagings })).json();
  expect(changed).toMatchObject({
    version: 2,
    unitPrice: 0.002,
    packagings: [
      { label: "Brique", price: 2 },
      { id: kept.id, label: "Carton de 5", orderMultiple: 2, minOrder: 4, price: 9 },
    ],
  });
  // An archived packaging cannot be brought back or priced.
  const back = await edit(product.id, { version: 2, packagings: [{ ...box, id: dropped.id }] });
  expect(back.json().code).toBe("unknown_packaging");
  const priced = await setPrice(product, { packagingId: dropped.id, price: 1 });
  expect(priced.json().code).toBe("unknown_packaging");
});

test("an item has one preferred product, whoever sells it", async () => {
  const itemId = await newItem("Huile", "l");
  const offer = { itemId, label: "Huile", packagings: [{ label: "Bidon", baseQuantity: 5 }] };
  const first = await added({ ...offer, supplierId: wholesaler, isPreferred: true });
  const second = await added({ ...offer, supplierId: await newSupplier("Moulin") });
  await edit(second.id, { version: 1, isPreferred: true });
  expect(await read(first.id)).toMatchObject({ isPreferred: false });
  expect(await read(second.id)).toMatchObject({ isPreferred: true });
});

test.each([
  ["no packaging", { packagings: [] }, "invalid_request"],
  [
    "two packagings with one name",
    { packagings: [box, { ...box, label: "CARTON" }] },
    "invalid_request",
  ],
  ["a free product", { packagings: [{ ...box, price: 0 }] }, "invalid_request"],
  ["a barcode with letters", { ean: "ABC12345" }, "invalid_request"],
  ["an unknown item", { itemId: randomUUID() }, "unknown_item"],
  ["an unknown supplier", { supplierId: randomUUID() }, "unknown_supplier"],
])("refuses %s, and adds nothing", async (_, extra, code) => {
  const itemId = await newItem(`Refusé ${randomUUID()}`);
  const response = await add({
    supplierId: wholesaler,
    itemId,
    label: "x",
    packagings: [box],
    ...extra,
  });
  expect(response.statusCode).toBe(400);
  expect(response.json().code).toBe(code);
  expect(await list(`itemId=${itemId}`)).toEqual([]);
});

test("a reference leads to one product of the supplier", async () => {
  await simple("Poivre", { reference: "AB-12" });
  const twice = await add({
    supplierId: wholesaler,
    itemId: await newItem("Poivre blanc"),
    label: "Poivre blanc",
    reference: "ab-12",
    packagings: [box],
  });
  expect(twice.json().code).toBe("reference_taken");
});

test("what an archived supplier sells is no longer on offer", async () => {
  const supplierId = await newSupplier("Fermé");
  const product = await simple("Miel", { supplierId });
  await chef.call("POST", `/v1/suppliers/${supplierId}/archive`, { version: 1 });
  expect(await list(`supplierId=${supplierId}`)).toEqual([]);
  expect(await list(`supplierId=${supplierId}&archived=true`)).toMatchObject([{ id: product.id }]);
  const again = await add({ supplierId, itemId: product.itemId, label: "x", packagings: [box] });
  expect(again.json().code).toBe("unknown_supplier");
});

test("the list is read page by page, sorted by item", async () => {
  const supplierId = await newSupplier("Pages");
  for (const name of ["Zeste", "Échalote", "Ail"]) await simple(name, { supplierId });
  const page = await chef.call("GET", `/v1/supplier-products?supplierId=${supplierId}&limit=2`);
  const { products, nextCursor } = page.json();
  expect(products.map((it: { itemName: string }) => it.itemName)).toEqual(["Ail", "Échalote"]);
  expect(await list(`supplierId=${supplierId}&cursor=${nextCursor}`)).toMatchObject([
    { itemName: "Zeste" },
  ]);
});

test("archiving, restoring and outdated changes", async () => {
  const product = await simple("Sel", { isPreferred: true });
  const act = (action: string, version: number) =>
    chef.call("POST", `/v1/supplier-products/${product.id}/${action}`, { version });
  expect((await act("archive", 1)).json()).toMatchObject({ archived: true, isPreferred: false });
  expect((await edit(product.id, { version: 2, label: "x" })).json().code).toBe("archived");
  expect((await setPrice(product, { price: 1 })).json().code).toBe("archived");
  expect((await act("restore", 2)).json()).toMatchObject({ archived: false, version: 3 });
  expect((await edit(product.id, { version: 2, label: "x" })).json().code).toBe("version_conflict");
});

test("prices are for those who may see suppliers, in their own restaurant", async () => {
  const product = await simple("Safran");
  const url = `/v1/supplier-products/${product.id}`;
  const cook = catalog.person(camping, ["stock.view"]);
  expect((await cook.call("GET", url)).statusCode).toBe(403);
  const reader = catalog.person(camping, ["supplier.view"]);
  expect((await reader.call("GET", `${url}/prices`)).statusCode).toBe(200);
  const price = { packagingId: product.packagings[0].id, price: 1 };
  expect((await reader.call("POST", `${url}/prices`, price)).statusCode).toBe(403);

  expect(await list("", rival)).toEqual([]);
  expect((await rival.call("GET", url)).statusCode).toBe(404);
  expect((await rival.call("GET", `${url}/prices`)).statusCode).toBe(404);
  expect((await rival.call("POST", `${url}/prices`, price)).statusCode).toBe(404);
});
