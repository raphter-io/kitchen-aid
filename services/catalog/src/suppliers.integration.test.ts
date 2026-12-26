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

beforeAll(async () => {
  catalog = await startCatalog();
  camping = await catalog.newEstablishment("Camping");
  chef = catalog.person(camping);
  rival = catalog.person(await catalog.newEstablishment("Bistro"));
});

afterAll(() => catalog?.stop());

const add = (name: string, extra: object = {}, person = chef, key?: string) =>
  person.call("POST", "/v1/suppliers", { name, ...extra }, key);
const added = async (name: string, extra: object = {}) => (await add(name, extra)).json();
const edit = (id: string, body: object, person = chef) =>
  person.call("PATCH", `/v1/suppliers/${id}`, body);

const office = { name: "Accueil", role: "Secrétariat", phone: "+33 1 23 45 67 89" };
const seller = {
  name: "Dominique",
  email: "dominique@example.com",
  phone: "06 12 34 56 78",
  takesOrdersBy: ["email", "phone"],
};

test("a supplier keeps its contacts and the ways to order", async () => {
  const response = await add("Grossiste du port", {
    websiteUrl: "https://shop.example.com/",
    takesOrdersOnline: true,
    deliveryDays: [5, 2],
    note: "Commander avant midi",
    contacts: [office, seller],
  });
  expect(response.statusCode).toBe(201);
  const supplier = response.json();
  expect(supplier).toMatchObject({
    name: "Grossiste du port",
    websiteUrl: "https://shop.example.com/",
    takesOrdersOnline: true,
    deliveryDays: [2, 5],
    note: "Commander avant midi",
    contacts: [{ ...office, email: null, takesOrdersBy: [] }, seller],
    archived: false,
    version: 1,
  });
  expect((await chef.call("GET", `/v1/suppliers/${supplier.id}`)).json()).toEqual(supplier);
});

test("a name is enough", async () => {
  expect(await added("Marché du samedi")).toMatchObject({
    websiteUrl: null,
    takesOrdersOnline: false,
    deliveryDays: [],
    contacts: [],
  });
});

test.each([
  ["a link that is not a web page", { websiteUrl: "javascript:alert(1)" }, "invalid_request"],
  ["online orders without a website", { takesOrdersOnline: true }, "website_required"],
  ["a day that does not exist", { deliveryDays: [8] }, "invalid_request"],
  ["the same day twice", { deliveryDays: [1, 1] }, "invalid_request"],
  [
    "orders by e-mail without an address",
    { contacts: [{ ...office, takesOrdersBy: ["email"] }] },
    "invalid_request",
  ],
  [
    "a phone number with letters",
    { contacts: [{ name: "A", phone: "call me" }] },
    "invalid_request",
  ],
])("refuses %s, and adds nothing", async (_, extra, code) => {
  const response = await add("Refusé", extra);
  expect(response.statusCode).toBe(400);
  expect(response.json().code).toBe(code);
  const { rowCount } = await catalog.owner.query("SELECT FROM suppliers WHERE name = 'Refusé'");
  expect(rowCount).toBe(0);
});

test("contacts are changed, added and erased in one go", async () => {
  const { id, contacts } = await added("Boucherie", { contacts: [office, seller] });
  const response = await edit(id, {
    version: 1,
    contacts: [
      { name: "Alix", phone: "0611223344" },
      { ...contacts[1], role: "Commercial" },
    ],
  });
  expect(response.json()).toMatchObject({
    version: 2,
    contacts: [{ name: "Alix" }, { ...contacts[1], role: "Commercial" }],
  });
  const { rowCount } = await catalog.owner.query("SELECT FROM supplier_contacts WHERE id = $1", [
    contacts[0].id,
  ]);
  expect(rowCount).toBe(0);
});

test("a change leaves the other fields alone, contacts included", async () => {
  const supplier = await added("Primeur", { deliveryDays: [1], contacts: [seller] });
  const response = await edit(supplier.id, { version: 1, note: "Parking derrière" });
  expect(response.json()).toEqual({ ...supplier, note: "Parking derrière", version: 2 });
});

test("the website cannot go while orders are taken on it", async () => {
  const { id } = await added("En ligne", {
    websiteUrl: "https://example.com",
    takesOrdersOnline: true,
  });
  expect((await edit(id, { version: 1, websiteUrl: null })).json().code).toBe("website_required");
  const both = await edit(id, { version: 1, websiteUrl: null, takesOrdersOnline: false });
  expect(both.statusCode).toBe(200);
});

test("a contact of another supplier, or sent twice, is refused", async () => {
  const [contact] = (await added("Cave", { contacts: [seller] })).contacts;
  const { id } = await added("Brasserie");
  const mine = await edit(id, { version: 1, contacts: [contact] });
  expect(mine.json().code).toBe("unknown_contact");
  const cave = (await chef.call("GET", "/v1/suppliers"))
    .json()
    .find((it: { name: string }) => it.name === "Cave");
  const twice = await edit(cave.id, { version: 1, contacts: [contact, contact] });
  expect(twice.json().code).toBe("unknown_contact");
});

test("two people changing the same supplier do not overwrite each other", async () => {
  const { id } = await added("Poissonnerie");
  expect((await edit(id, { version: 1, note: "a" })).statusCode).toBe(200);
  expect((await edit(id, { version: 1, note: "b" })).json().code).toBe("version_conflict");
});

test("a repeated request adds one supplier only", async () => {
  const key = randomUUID();
  const first = await add("Répété", {}, chef, key);
  expect((await add("Répété", {}, chef, key)).json()).toEqual(first.json());
  expect((await add("répète")).json().code).toBe("name_taken");
});

test("archiving hides a supplier and frees its name, until it is restored", async () => {
  const { id } = await added("Fromager");
  const act = (action: string, version: number) =>
    chef.call("POST", `/v1/suppliers/${id}/${action}`, { version });
  expect((await act("archive", 1)).json()).toMatchObject({ archived: true, version: 2 });
  expect((await edit(id, { version: 2, note: "x" })).json().code).toBe("archived");
  const ids = async (query: string) =>
    (await chef.call("GET", `/v1/suppliers${query}`)).json().map((it: { id: string }) => it.id);
  expect(await ids("")).not.toContain(id);
  expect(await ids("?archived=true")).toContain(id);

  const other = await added("Fromager");
  expect((await act("restore", 2)).json().code).toBe("name_taken");
  await chef.call("POST", `/v1/suppliers/${other.id}/archive`, { version: 1 });
  expect((await act("restore", 2)).json()).toMatchObject({ archived: false });
});

test("seeing suppliers does not allow changing them", async () => {
  const { id } = await added("Visible");
  const reader = catalog.person(camping, ["supplier.view"]);
  expect((await reader.call("GET", `/v1/suppliers/${id}`)).statusCode).toBe(200);
  expect((await add("Non", {}, reader)).statusCode).toBe(403);
  expect((await edit(id, { version: 1, note: "x" }, reader)).statusCode).toBe(403);
});

test("a restaurant cannot see or change the suppliers of another", async () => {
  const { id } = await added("Secret", { contacts: [seller] });
  expect((await rival.call("GET", "/v1/suppliers?archived=true")).json()).toEqual([]);
  expect((await rival.call("GET", `/v1/suppliers/${id}`)).statusCode).toBe(404);
  expect((await edit(id, { version: 1, note: "x" }, rival)).statusCode).toBe(404);
  const archive = await rival.call("POST", `/v1/suppliers/${id}/archive`, { version: 1 });
  expect(archive.statusCode).toBe(404);
});
