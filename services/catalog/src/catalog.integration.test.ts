import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { itemSaved, storageZoneSaved } from "@app/contracts";
import { afterAll, beforeAll, expect, test } from "vitest";
import { CHEF, startCatalog } from "./testing.ts";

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

const newItem = async (name: string, extra: object = {}, person = chef) =>
  await person.call("POST", "/v1/items", { name, kind: "purchased", baseUnit: "g", ...extra });
const added = async (name: string, extra: object = {}) => (await newItem(name, extra)).json();
const newZone = async (name: string, extra: object = {}) =>
  (await chef.call("POST", "/v1/storage-zones", { name, zoneType: "chilled", ...extra })).json();
const names = async (query: string, person = chef) =>
  (await person.call("GET", `/v1/items?${query}`))
    .json()
    .items.map((item: { name: string }) => item.name);

test("the API has exactly the routes of the contract", () => {
  expect(catalog.routes.sort()).toEqual(catalog.contract.routes.sort());
});

test("an item keeps everything it was given, to the gram", async () => {
  const zone = await newZone("Chambre froide");
  const [category] = (await chef.call("GET", "/v1/categories")).json();
  const details = {
    categoryId: category.id,
    vatRate: "fr-5.5",
    minStock: 0.3,
    parLevel: 2500.125,
    shelfLifeDays: 30,
    density: 0.9112,
    pieceWeight: null,
    aliases: ["Motte"],
    zoneIds: [zone.id],
  };
  const response = await newItem("Beurre doux", {
    ...details,
    packagings: [{ label: "Plaquette", baseQuantity: 250, isCountDefault: true }],
  });
  expect(response.statusCode).toBe(201);
  const item = response.json();
  expect(item).toMatchObject({ ...details, name: "Beurre doux", archived: false, version: 1 });
  expect(item.packagings).toMatchObject([
    { label: "Plaquette", baseQuantity: 250, isCountDefault: true },
  ]);
  expect((await chef.call("GET", `/v1/items/${item.id}`)).json()).toEqual(item);
});

test.each([
  ["an unknown unit", { baseUnit: "stone" }, "unknown_unit"],
  ["an unknown VAT rate", { vatRate: "fr-99" }, "unknown_vat_rate"],
  ["an unknown category", { categoryId: randomUUID() }, "unknown_category"],
  ["an unknown zone", { zoneIds: [randomUUID()] }, "unknown_zone"],
  ["a negative level", { minStock: -1 }, "invalid_request"],
  ["more decimals than are kept", { minStock: 0.0001 }, "invalid_request"],
  ["a field that does not exist", { stock: 12 }, "invalid_request"],
])("refuses an item with %s, and adds nothing", async (_, extra, code) => {
  const response = await newItem("Refusé", extra);
  expect(response.statusCode).toBe(400);
  expect(response.json().code).toBe(code);
  expect(await names("search=refuse")).toEqual([]);
});

test("a change leaves the other fields alone", async () => {
  const item = await added("Farine", { minStock: 100, aliases: ["T55"] });
  const response = await chef.call("PATCH", `/v1/items/${item.id}`, { version: 1, minStock: null });
  expect(response.json()).toEqual({
    ...item,
    minStock: null,
    version: 2,
    updatedAt: response.json().updatedAt,
  });
});

test("two people changing the same item do not overwrite each other", async () => {
  const { id } = await added("Sel");
  const change = (kind: string) => chef.call("PATCH", `/v1/items/${id}`, { version: 1, kind });
  const answers = await Promise.all([change("produced"), change("purchased")]);
  expect(answers.map((response) => response.statusCode).sort()).toEqual([200, 409]);
  const refused = answers.find((response) => response.statusCode === 409);
  expect(refused?.json().code).toBe("version_conflict");
});

test("a request repeated by a bad network adds one item only", async () => {
  const key = randomUUID();
  const body = { name: "Poivre", kind: "purchased", baseUnit: "g" };
  const send = (it: object = body, person = chef) => person.call("POST", "/v1/items", it, key);
  const answers = await Promise.all([send(), send(), send()]);
  expect(answers.map((response) => response.statusCode)).toEqual([201, 201, 201]);
  expect(new Set(answers.map((response) => response.json().id)).size).toBe(1);

  expect((await send({ ...body, name: "Autre" })).statusCode).toBe(422);
  // A key only means something for the one who chose it.
  expect((await send(body, rival)).json().id).not.toBe(answers[0]?.json().id);
  const missing = await chef.call("POST", "/v1/items", body, "");
  expect(missing.json().code).toBe("idempotency_key_required");
});

test("a refused request can be sent again with the same key", async () => {
  const key = randomUUID();
  const body = { name: "Curry", kind: "purchased", baseUnit: "stone" };
  expect((await chef.call("POST", "/v1/items", body, key)).statusCode).toBe(400);
  const fixed = { ...body, baseUnit: "g" };
  expect((await chef.call("POST", "/v1/items", fixed, key)).statusCode).toBe(201);
});

test("a name or alias leads to a single item, whatever the case and accents", async () => {
  await added("Crème fraîche", { aliases: ["Crème épaisse"] });
  for (const name of ["creme fraiche", "CREME EPAISSE"]) {
    expect((await newItem(name)).json().code).toBe("name_taken");
    expect((await newItem("Autre", { aliases: [name] })).json().code).toBe("name_taken");
  }
  const twins = await Promise.all([newItem("Jumeau"), newItem("jumeau")]);
  expect(twins.map((response) => response.statusCode).sort()).toEqual([201, 409]);
});

test("the previous name still finds a renamed item", async () => {
  const { id } = await added("Polpa", { aliases: ["Tomates concassées"] });
  const rename = (name: string, version: number) =>
    chef.call("PATCH", `/v1/items/${id}`, { version, name });
  expect((await rename("Pulpe de tomate", 1)).json().aliases).toEqual([
    "Polpa",
    "Tomates concassées",
  ]);
  expect(await names("search=polpa")).toEqual(["Pulpe de tomate"]);
  // Back to the first name: it is no longer an alias of itself.
  expect((await rename("polpa", 2)).json().aliases).toEqual([
    "Pulpe de tomate",
    "Tomates concassées",
  ]);
});

test("archiving frees the name, and restoring needs it free", async () => {
  const { id } = await added("Huile", { aliases: ["Huile de tournesol"] });
  const archived = await chef.call("POST", `/v1/items/${id}/archive`, { version: 1 });
  expect(archived.json().archived).toBe(true);
  expect(await names("search=huile")).toEqual([]);
  expect(await names("search=huile&archived=true")).toEqual(["Huile"]);
  const change = await chef.call("PATCH", `/v1/items/${id}`, { version: 2, name: "X" });
  expect(change.json().code).toBe("archived");

  const other = await added("Huile", { aliases: ["huile de tournesol"] });
  const restore = () => chef.call("POST", `/v1/items/${id}/restore`, { version: 2 });
  expect((await restore()).json().code).toBe("name_taken");
  await chef.call("POST", `/v1/items/${other.id}/archive`, { version: 1 });
  expect((await restore()).json().archived).toBe(false);
});

test("an item comes back without the category and zone archived in between", async () => {
  const zone = await newZone("Zone d'été");
  const category = (await chef.call("POST", "/v1/categories", { name: "Été" })).json();
  const item = await added("Glace", { categoryId: category.id, zoneIds: [zone.id] });

  const archiveZone = () =>
    chef.call("POST", `/v1/storage-zones/${zone.id}/archive`, { version: 1 });
  const archiveCategory = () =>
    chef.call("POST", `/v1/categories/${category.id}/archive`, { version: 1 });
  expect((await archiveZone()).json().code).toBe("in_use");
  expect((await archiveCategory()).json().code).toBe("in_use");

  await chef.call("POST", `/v1/items/${item.id}/archive`, { version: 1 });
  expect((await archiveZone()).statusCode).toBe(200);
  expect((await archiveCategory()).statusCode).toBe(200);
  const restored = await chef.call("POST", `/v1/items/${item.id}/restore`, { version: 2 });
  expect(restored.json()).toMatchObject({ categoryId: null, zoneIds: [] });
});

test("packagings: one is offered first, and an archived one disappears", async () => {
  const { id } = await added("Lait", { baseUnit: "ml" });
  const url = `/v1/items/${id}/packagings`;
  const bottle = { label: "Bouteille", baseQuantity: 1000, isCountDefault: true };
  await chef.call("POST", url, bottle);
  const two = (
    await chef.call("POST", url, { ...bottle, label: "Pack", baseQuantity: 6000 })
  ).json();
  expect(two.version).toBe(3);
  expect(two.packagings).toMatchObject([
    { label: "Bouteille", isCountDefault: false },
    { label: "Pack", isCountDefault: true },
  ]);
  expect((await chef.call("POST", url, { ...bottle, label: "pack" })).json().code).toBe(
    "name_taken",
  );

  const [first, second] = two.packagings;
  const changed = await chef.call("PATCH", `${url}/${first.id}`, {
    version: 3,
    isCountDefault: true,
  });
  expect(changed.json().packagings).toMatchObject([
    { baseQuantity: 1000, isCountDefault: true },
    { isCountDefault: false },
  ]);
  expect((await chef.call("POST", `${url}/${second.id}/archive`, { version: 3 })).json().code).toBe(
    "version_conflict",
  );
  const left = await chef.call("POST", `${url}/${second.id}/archive`, { version: 4 });
  expect(left.json().packagings).toHaveLength(1);

  const other = await added("Yaourt");
  const wrongItem = await chef.call("PATCH", `/v1/items/${other.id}/packagings/${first.id}`, {
    version: 1,
    label: "Spy",
  });
  expect(wrongItem.statusCode).toBe(404);
});

test("zones have sub-zones, one level deep", async () => {
  const freezer = await newZone("Congélateur 2", { zoneType: "frozen" });
  const basket = await newZone("Panier du haut", { zoneType: "frozen", parentZoneId: freezer.id });
  expect(basket.parentZoneId).toBe(freezer.id);
  expect((await newZone("Trop profond", { parentZoneId: basket.id })).code).toBe(
    "invalid_parent_zone",
  );
  const move = (id: string, parentZoneId: string) =>
    chef.call("PATCH", `/v1/storage-zones/${id}`, { version: 1, parentZoneId });
  const other = await newZone("Congélateur 3");
  expect((await move(freezer.id, other.id)).json().code).toBe("invalid_parent_zone");
  expect((await move(other.id, other.id)).json().code).toBe("invalid_parent_zone");
  expect((await move(basket.id, other.id)).json().parentZoneId).toBe(other.id);
});

test("categories can be renamed and are listed in the chosen order", async () => {
  const person = catalog.person(await catalog.newEstablishment("Brasserie"));
  const [first] = (await person.call("GET", "/v1/categories")).json();
  await person.call("PATCH", `/v1/categories/${first.id}`, { version: 1, name: "Primeurs" });
  await person.call("POST", "/v1/categories", { name: "Traiteur" });
  const list = (await person.call("GET", "/v1/categories")).json();
  expect(list[0].name).toBe("Primeurs");
  expect(list.at(-1).name).toBe("Traiteur");
  await person.call("POST", `/v1/categories/${first.id}/archive`, { version: 2 });
  expect((await person.call("GET", "/v1/categories")).json()).toHaveLength(11);
  expect((await person.call("GET", "/v1/categories?archived=true")).json()).toHaveLength(12);
  await person.call("POST", `/v1/categories/${first.id}/restore`, { version: 3 });
  expect((await person.call("GET", "/v1/categories")).json()).toHaveLength(12);
});

test("items are read page by page, in French order, none twice and none missed", async () => {
  const person = catalog.person(await catalog.newEstablishment("Auberge"));
  for (const name of ["Zeste", "épinards", "Eau", "Abricot", "Farine"]) {
    await newItem(name, {}, person);
  }
  const read: string[] = [];
  let cursor = "";
  do {
    const page = (
      await person.call("GET", `/v1/items?limit=2${cursor && `&cursor=${cursor}`}`)
    ).json();
    read.push(...page.items.map((item: { name: string }) => item.name));
    cursor = page.nextCursor ?? "";
  } while (cursor);
  expect(read).toEqual(["Abricot", "Eau", "épinards", "Farine", "Zeste"]);
  expect((await person.call("GET", "/v1/items?cursor=abc")).statusCode).toBe(400);
  expect((await person.call("GET", "/v1/items?limit=0")).statusCode).toBe(400);
});

test("items are found by zone, and a search takes special characters literally", async () => {
  const zone = await newZone("Réserve", { zoneType: "dry" });
  const shelf = await newZone("Étagère à épices", { zoneType: "dry", parentZoneId: zone.id });
  await added("Riz 100%", { zoneIds: [zone.id] });
  await added("Safran", { zoneIds: [shelf.id] });
  expect(await names(`zoneId=${zone.id}`)).toEqual(["Riz 100%", "Safran"]);
  expect(await names(`zoneId=${shelf.id}`)).toEqual(["Safran"]);
  expect(await names("search=100%25")).toEqual(["Riz 100%"]);
  expect(await names("search=_")).toEqual([]);
});

test("items are found the way people say them", async () => {
  await added("Lasagne");
  await added("Huile d'olive");
  await added("Tomates pelées");
  await added("Chou rouge", { aliases: ["Chou à salade"] });
  await added("Noix");
  expect(await names("search=lasagnes")).toEqual(["Lasagne"]);
  expect(await names("search=huiles%20olive")).toEqual(["Huile d'olive"]);
  expect(await names("search=olive%20huile")).toEqual(["Huile d'olive"]);
  expect(await names("search=tomate%20pelee")).toEqual(["Tomates pelées"]);
  expect(await names("search=choux%20rouges")).toEqual(["Chou rouge"]);
  expect(await names("search=choux%20de%20salade")).toEqual(["Chou rouge"]);
  expect(await names("search=noix")).toEqual(["Noix"]);
  // Every word has to be there, in one and the same name.
  expect(await names("search=huile%20tomate")).toEqual([]);
  expect(await names("search=rouge%20salade")).toEqual([]);
});

test("units and VAT rates are the same for everyone", async () => {
  const data = (await rival.call("GET", "/v1/reference-data")).json();
  expect(data.units).toHaveLength(7);
  expect(data.vatRates.map((rate: { percentage: number }) => rate.percentage)).toEqual([
    5.5, 10, 20,
  ]);
});

test("every route is refused without its permission", async () => {
  const id = randomUUID();
  const nobody = catalog.person(camping, []);
  const bodies: Record<string, object> = { PATCH: { version: 1 }, POST: { version: 1 } };
  for (const route of catalog.contract.routes) {
    const [method, path = ""] = route.split(" ") as ["GET" | "POST" | "PATCH", string];
    if (path === "/v1/access") continue;
    const response = await nobody.call(method, path.replace(/\{\w+\}/g, id), bodies[method]);
    expect(response.statusCode, route).toBe(403);
  }
});

test("each permission opens its own actions only", async () => {
  const { id } = await added("Miel");
  const editor = catalog.person(camping, ["stock.view", "item.update"]);
  const edit = (body: object) => editor.call("PATCH", `/v1/items/${id}`, { version: 1, ...body });
  expect((await edit({ minStock: 5 })).statusCode).toBe(403);
  expect((await edit({ parLevel: null })).statusCode).toBe(403);
  expect((await newItem("Sirop", {}, editor)).statusCode).toBe(403);
  expect((await editor.call("POST", `/v1/items/${id}/archive`, { version: 1 })).statusCode).toBe(
    403,
  );
  expect((await edit({ shelfLifeDays: 90 })).statusCode).toBe(200);

  const creator = catalog.person(camping, ["item.create"]);
  expect((await newItem("Sirop", { minStock: 5 }, creator)).statusCode).toBe(403);
  expect((await newItem("Sirop", {}, creator)).statusCode).toBe(201);
});

test("nobody reaches another establishment, even with an id", async () => {
  const zone = await newZone("Secrète");
  const item = await added("Recette secrète");
  const [category] = (await chef.call("GET", "/v1/categories")).json();
  expect((await rival.call("GET", `/v1/items/${item.id}`)).statusCode).toBe(404);
  expect(await names("search=secrete", rival)).toEqual([]);
  for (const url of [
    `/v1/items/${item.id}`,
    `/v1/storage-zones/${zone.id}`,
    `/v1/categories/${category.id}`,
  ]) {
    expect((await rival.call("PATCH", url, { version: 1, name: "Hacked" })).statusCode).toBe(404);
    expect((await rival.call("POST", `${url}/archive`, { version: 1 })).statusCode).toBe(404);
  }
  const steal = (extra: object) => newItem("Vol", extra, rival);
  expect((await steal({ zoneIds: [zone.id] })).json().code).toBe("unknown_zone");
  expect((await steal({ categoryId: category.id })).json().code).toBe("unknown_category");
});

test("each change is announced with its author", async () => {
  const agent = catalog.person(camping, CHEF, "agent");
  const item = (await newItem("Annoncé", {}, agent)).json();
  await chef.call("POST", `/v1/items/${item.id}/archive`, { version: 1 });
  const zone = await newZone("Annoncée");
  const { rows } = await catalog.owner.query(
    `SELECT id, event_type AS type, occurred_at AS "occurredAt", payload AS data FROM outbox
     WHERE payload->>'itemId' = $1 OR payload->>'zoneId' = $2 ORDER BY id`,
    [item.id, zone.id],
  );
  const events = rows.map((row) => ({ ...row, occurredAt: row.occurredAt.toISOString() }));
  expect(events).toHaveLength(3);
  expect(itemSaved.parse(events[0]).data).toMatchObject({
    archived: false,
    version: 1,
    actor: { type: "agent", id: agent.id },
  });
  expect(itemSaved.parse(events[1]).data).toMatchObject({
    archived: true,
    version: 2,
    actor: { type: "user", id: chef.id },
  });
  expect(storageZoneSaved.parse(events[2]).data.name).toBe("Annoncée");
});
