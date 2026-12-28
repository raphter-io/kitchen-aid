import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { CHEF, startCatalog } from "./testing.ts";

type Catalog = Awaited<ReturnType<typeof startCatalog>>;
type Person = ReturnType<Catalog["person"]>;

let catalog: Catalog;
let camping: string;
let chef: Person;
let muse: Person;

beforeAll(async () => {
  catalog = await startCatalog();
});
afterAll(() => catalog?.stop());

beforeEach(async () => {
  camping = await catalog.newEstablishment("Camping");
  chef = catalog.person(camping);
  muse = catalog.person(camping, CHEF, "agent", "Muse");
});

const send = async (person: Person, method: "POST" | "PATCH", url: string, body?: object) => {
  const response = await person.call(method, url, body);
  expect(response.statusCode, response.body).toBeLessThan(300);
  return response.json();
};
const post = (url: string, body?: object, person = chef) => send(person, "POST", url, body);
const patch = (url: string, body: object, person = chef) => send(person, "PATCH", url, body);

interface Entry {
  action: string;
  actor: { type: string; name: string | null };
  subject: { type: string; id: string | null; name: string | null };
  changes: { field: string; from: unknown; to: unknown; unit: string | null }[];
  lines: Record<string, unknown>[];
}
const journal = async (search = "", person = chef): Promise<Entry[]> => {
  const response = await person.call("GET", `/v1/journal${search}`);
  expect(response.statusCode, response.body).toBe(200);
  return response.json().entries;
};
const latest = async () => (await journal("?limit=1"))[0] as Entry;
const titles = (entries: Entry[]) => entries.map((it) => `${it.action} ${it.subject.type}`);
const changesOf = ({ changes }: Entry) =>
  Object.fromEntries(changes.map(({ field, from, to }) => [field, [from, to]]));

const newZone = (name: string) => post("/v1/storage-zones", { name, zoneType: "chilled" });
const newItem = (name: string, more = {}) =>
  post("/v1/items", { name, kind: "purchased", baseUnit: "g", ...more });

test("says who changed an item, and what it was before", async () => {
  const fridge = await newZone("Frigo");
  const item = await newItem("Beurre", { minStock: 500 });
  await patch(`/v1/items/${item.id}`, { version: 1, minStock: 2000, zoneIds: [fridge.id] }, muse);

  const entry = await latest();
  expect(entry).toMatchObject({
    action: "changed",
    actor: { type: "agent", id: muse.id, name: "Muse" },
    subject: { type: "item", id: item.id, name: "Beurre" },
    lines: [],
  });
  expect(entry.changes).toEqual([
    { field: "zones", from: [], to: ["Frigo"], unit: null },
    { field: "minStock", from: 500, to: 2000, unit: "g" },
  ]);
});

test("tells the life of an item, its packagings included", async () => {
  const { id } = await newItem("Beurre");
  expect(changesOf(await latest())).toEqual({
    name: [null, "Beurre"],
    kind: [null, "purchased"],
    baseUnit: [null, "g"],
  });
  const { packagings } = await post(`/v1/items/${id}/packagings`, {
    label: "Plaquette",
    baseQuantity: 250,
    isCountDefault: true,
  });
  expect(changesOf(await latest())).toEqual({
    packagings: [[], ["Plaquette = 250 g"]],
    countedIn: [null, "Plaquette"],
  });
  const packaging = `/v1/items/${id}/packagings/${packagings[0].id}`;
  await patch(packaging, { version: 2, baseQuantity: 200 });
  await post(`${packaging}/archive`, { version: 3 });
  await post(`/v1/items/${id}/archive`, { version: 4 });
  await post(`/v1/items/${id}/restore`, { version: 5 });
  expect(titles(await journal())).toEqual([
    "restored item",
    "archived item",
    "changed item",
    "changed item",
    "changed item",
    "added item",
  ]);
});

test("a form saved without any change, a refusal and a repeat leave nothing", async () => {
  const { id } = await newItem("Beurre");
  await patch(`/v1/items/${id}`, { version: 1, name: "Beurre" });
  expect((await chef.call("PATCH", `/v1/items/${id}`, { version: 1, name: "X" })).statusCode).toBe(
    409,
  );
  const body = { name: "Frigo", zoneType: "chilled" };
  await chef.call("POST", "/v1/storage-zones", body, "same-key");
  await chef.call("POST", "/v1/storage-zones", body, "same-key");
  expect(titles(await journal())).toEqual(["added zone", "added item"]);
});

test("zones and categories", async () => {
  const cellar = await newZone("Cave");
  const shelf = await newZone("Étagère");
  await patch(`/v1/storage-zones/${shelf.id}`, { version: 1, parentZoneId: cellar.id });
  expect(changesOf(await latest())).toEqual({ parentZone: [null, "Cave"] });
  await post(`/v1/storage-zones/${shelf.id}/archive`, { version: 2 });
  await post(`/v1/storage-zones/${shelf.id}/restore`, { version: 3 });
  // Already there: nothing happens.
  await post(`/v1/storage-zones/${shelf.id}/restore`, { version: 4 });

  const category = await post("/v1/categories", { name: "Vins" });
  await patch(`/v1/categories/${category.id}`, { version: 1, name: "Vins et bières" });
  expect(await latest()).toMatchObject({
    subject: { type: "category", name: "Vins et bières" },
    changes: [{ field: "name", from: "Vins", to: "Vins et bières" }],
  });
  await post(`/v1/categories/${category.id}/archive`, { version: 2 });
  await post(`/v1/categories/${category.id}/restore`, { version: 3 });
  expect(titles(await journal())).toEqual([
    "restored category",
    "archived category",
    "changed category",
    "added category",
    "restored zone",
    "archived zone",
    "changed zone",
    "added zone",
    "added zone",
  ]);
});

test("a count says what was expected, a delivery is one entry", async () => {
  const fridge = await newZone("Frigo");
  const butter = await newItem("Beurre", { zoneIds: [fridge.id] });
  const cream = await newItem("Crème");
  await post("/v1/stock-movements", {
    type: "receipt",
    lines: [
      { itemId: butter.id, quantity: 2, unit: "kg" },
      { itemId: cream.id, quantity: 300 },
    ],
  });
  expect(await latest()).toMatchObject({
    action: "added",
    subject: { type: "receipt", id: null, name: null },
    lines: [
      { itemName: "Beurre", baseUnit: "g", quantity: 2000, zone: "Frigo" },
      { itemName: "Crème", quantity: 300, zone: null },
    ],
  });
  await post("/v1/stock-counts", { lines: [{ itemId: butter.id, quantity: 1500 }] }, muse);
  expect(await latest()).toMatchObject({
    actor: { name: "Muse" },
    subject: { type: "count", name: null },
    lines: [{ itemName: "Beurre", quantity: 1500, previous: 2000, zone: "Frigo" }],
  });
  await post("/v1/stock-counts", {
    zoneId: fridge.id,
    lines: [{ itemId: butter.id, quantity: 9 }],
  });
  expect(await latest()).toMatchObject({ subject: { type: "count", name: "Frigo" } });
});

test("a loss that is cancelled leaves both entries", async () => {
  const butter = await newItem("Beurre");
  const { movements } = await post("/v1/stock-movements", {
    type: "waste",
    lines: [{ itemId: butter.id, quantity: 100 }],
  });
  await post(`/v1/stock-movements/${movements[0].id}/cancel`);
  const [cancelled, added] = await journal("?limit=2");
  expect(added).toMatchObject({
    action: "added",
    subject: { type: "waste", id: movements[0].id },
    lines: [{ quantity: -100 }],
  });
  expect(cancelled).toMatchObject({
    action: "cancelled",
    subject: { type: "waste" },
    lines: [{ quantity: 100 }],
  });
});

test("a transfer is told once, with both zones", async () => {
  const [fridge, cellar] = [await newZone("Frigo"), await newZone("Cave")];
  const butter = await newItem("Beurre");
  await post("/v1/stock-transfers", {
    fromZoneId: fridge.id,
    toZoneId: cellar.id,
    lines: [{ itemId: butter.id, quantity: 250 }],
  });
  expect((await latest()).lines).toMatchObject([
    { quantity: 250, fromZone: "Frigo", zone: "Cave" },
  ]);
});

test("a supplier's contacts are never written down", async () => {
  const { id, contacts } = await post("/v1/suppliers", {
    name: "Grossiste",
    contacts: [{ name: "Camille Secret", phone: "0600000000" }],
  });
  expect((await latest()).changes).toContainEqual({
    field: "contacts",
    from: null,
    to: null,
    unit: null,
  });
  await patch(`/v1/suppliers/${id}`, { version: 1, note: "Avant 9 h" });
  expect(changesOf(await latest())).toEqual({ note: [null, "Avant 9 h"] });
  await patch(`/v1/suppliers/${id}`, { version: 2, contacts: [] });
  expect(changesOf(await latest())).toEqual({ contacts: [null, null] });
  expect(contacts).toHaveLength(1);
  const { rows } = await catalog.owner.query("SELECT changes::text FROM journal_entries");
  expect(JSON.stringify(rows)).not.toMatch(/Secret|06000/);
  await post(`/v1/suppliers/${id}/archive`, { version: 3 });
  await post(`/v1/suppliers/${id}/restore`, { version: 4 });
  expect(titles(await journal("?limit=2"))).toEqual(["restored supplier", "archived supplier"]);
});

async function newProduct() {
  const item = await newItem("Beurre");
  const supplier = await post("/v1/suppliers", { name: "Grossiste" });
  return post("/v1/supplier-products", {
    itemId: item.id,
    supplierId: supplier.id,
    label: "Beurre 82 %",
    packagings: [{ label: "Carton", baseQuantity: 5000, price: 40 }],
  });
}

test("products and prices", async () => {
  const { id, packagings } = await newProduct();
  expect(titles(await journal("?limit=2"))).toEqual(["added product", "added price"]);
  const prices = `/v1/supplier-products/${id}/prices`;
  await post(prices, { packagingId: packagings[0].id, price: 45 }, muse);
  expect(await latest()).toMatchObject({
    action: "changed",
    actor: { name: "Muse" },
    subject: { type: "price", id, name: "Beurre, Carton, Grossiste" },
    changes: [{ field: "price", from: 40, to: 45, unit: "EUR" }, { field: "validFrom" }],
  });
  await post(prices, { packagingId: packagings[0].id, price: 45 });
  const all = [{ id: packagings[0].id, label: "Caisse", baseQuantity: 5000, minOrder: 2 }];
  await patch(`/v1/supplier-products/${id}`, { version: 1, packagings: all });
  expect(await latest()).toMatchObject({
    subject: { type: "product", name: "Beurre, Grossiste" },
  });
  expect(changesOf(await latest())).toEqual({
    packagings: [["Carton = 5000 g"], ["Caisse = 5000 g"]],
    orderedIn: [["Carton"], ["Caisse"]],
    minOrders: [[], ["2 × Caisse"]],
  });
  await post(`/v1/supplier-products/${id}/archive`, { version: 2 });
  await post(`/v1/supplier-products/${id}/restore`, { version: 3 });
  expect(titles(await journal("?limit=4"))).toEqual([
    "restored product",
    "archived product",
    "changed product",
    "changed price",
  ]);
});

test("an order: prepared by an agent, sent and received by the chef", async () => {
  const { supplierId, packagings } = await newProduct();
  const packagingId = packagings[0].id;
  const line = { packagingId, quantity: 2 };
  const orders = "/v1/purchase-orders";
  const { id } = await post(orders, { supplierId, lines: [line] }, muse);
  expect(changesOf(await latest())).toEqual({ products: [null, ["2 × Carton, Beurre"]] });
  await patch(`${orders}/${id}`, { version: 1, lines: [{ packagingId, quantity: 3 }] });
  await post(`${orders}/${id}/send`, { version: 2, through: "phone" });
  await post(`${orders}/${id}/deliveries`, { version: 3, complete: true, lines: [line] });
  const [received, sent, changed, added] = (await journal("?limit=4")) as [
    Entry,
    Entry,
    Entry,
    Entry,
  ];
  expect(received).toMatchObject({
    action: "received",
    subject: { type: "order", id, name: "Grossiste" },
    changes: [{ field: "complete", from: false, to: true }],
    lines: [{ itemName: "Beurre", quantity: 10_000 }],
  });
  expect(changesOf(sent)).toEqual({ sentThrough: [null, "phone"] });
  expect(changesOf(changed)).toEqual({
    products: [["2 × Carton, Beurre"], ["3 × Carton, Beurre"]],
  });
  expect(added.actor.name).toBe("Muse");

  const other = await post(orders, { supplierId, lines: [line] });
  await post(`${orders}/${other.id}/cancel`, { version: 1 });
  expect(await latest()).toMatchObject({ action: "cancelled", subject: { type: "order" } });
});

test("recipes and what is made", async () => {
  const tomato = await newItem("Tomates");
  const lines = [{ itemId: tomato.id, quantity: 2, unit: "kg", lossPercent: 10 }];
  const recipe = await post("/v1/recipes", {
    newItem: { name: "Bolognaise", baseUnit: "portion" },
    yieldQuantity: 10,
    lines,
  });
  expect(titles(await journal("?limit=2"))).toEqual(["added recipe", "added item"]);
  expect(changesOf(await latest())).toMatchObject({
    yieldQuantity: [null, 10],
    ingredients: [null, ["2 kg, Tomates (-10 %)"]],
  });
  await patch(`/v1/recipes/${recipe.id}`, { version: 1, sellingPrice: 12 });
  expect((await latest()).changes).toEqual([
    { field: "sellingPrice", from: null, to: 12, unit: "EUR" },
  ]);
  const { id } = await post("/v1/productions", { recipeId: recipe.id, quantity: 5 }, muse);
  expect(await latest()).toMatchObject({
    action: "added",
    subject: { type: "production", id, name: "Bolognaise" },
    lines: [
      { itemName: "Bolognaise", quantity: 5 },
      { itemName: "Tomates", quantity: -1111.111 },
    ],
  });
  await post(`/v1/productions/${id}/cancel`);
  await post(`/v1/recipes/${recipe.id}/archive`, { version: 2 });
  await post(`/v1/recipes/${recipe.id}/restore`, { version: 3 });
  expect(titles(await journal("?limit=3"))).toEqual([
    "restored recipe",
    "archived recipe",
    "cancelled production",
  ]);
});

test("filters by agent, whatever its access, and by person", async () => {
  const again = catalog.person(camping, CHEF, "agent", "Muse");
  await newZone("A");
  await post("/v1/storage-zones", { name: "B", zoneType: "dry" }, muse);
  await post("/v1/storage-zones", { name: "C", zoneType: "dry" }, again);

  const actors = (await chef.call("GET", "/v1/journal/actors")).json();
  expect(actors).toMatchObject([
    { type: "agent", name: "Muse", ids: [again.id, muse.id] },
    { type: "user", name: null, ids: [chef.id] },
  ]);
  const names = async (ids: string[]) =>
    (await journal(`?${ids.map((id) => `actorId=${id}`).join("&")}`)).map((it) => it.subject.name);
  expect(await names(actors[0].ids)).toEqual(["C", "B"]);
  expect(await names([chef.id])).toEqual(["A"]);
  expect((await chef.call("GET", "/v1/journal?actorId=me")).statusCode).toBe(400);
});

test("reads page by page", async () => {
  for (const name of ["A", "B", "C"]) await newZone(name);
  const first = (await chef.call("GET", "/v1/journal?limit=2")).json();
  const rest = (await chef.call("GET", `/v1/journal?limit=2&cursor=${first.nextCursor}`)).json();
  const names = [...first.entries, ...rest.entries].map((it: Entry) => it.subject.name);
  expect(names).toEqual(["C", "B", "A"]);
  expect(rest.nextCursor).toBeNull();
});

test("shows nobody more than they may see", async () => {
  await newProduct();
  await post("/v1/recipes", {
    newItem: { name: "Bolognaise", baseUnit: "portion" },
    yieldQuantity: 1,
    lines: [{ itemId: (await newItem("Tomates")).id, quantity: 1 }],
  });
  const helper = catalog.person(camping, ["stock_movement.view"]);
  expect(new Set(titles(await journal("", helper)))).toEqual(new Set(["added item"]));
  const cook = catalog.person(camping, ["stock.view"]);
  for (const url of ["/v1/journal", "/v1/journal/actors"]) {
    expect((await cook.call("GET", url)).statusCode).toBe(403);
  }
  const elsewhere = catalog.person(await catalog.newEstablishment("Bistro"));
  expect(await journal("", elsewhere)).toEqual([]);
  expect((await elsewhere.call("GET", "/v1/journal/actors")).json()).toEqual([]);
});
