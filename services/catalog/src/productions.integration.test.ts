import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { startCatalog } from "./testing.ts";

type Catalog = Awaited<ReturnType<typeof startCatalog>>;
type Person = ReturnType<Catalog["person"]>;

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

const post = async (url: string, body: object = {}, person = chef) => {
  const response = await person.call("POST", url, body);
  expect(response.statusCode, response.body).toBeLessThan(300);
  return response.json();
};
const get = async (url: string, person = chef) => (await person.call("GET", url)).json();
const code = async (url: string, body: object = {}, person = chef) =>
  (await person.call("POST", url, body)).json().code;
const make = (body: object) => post("/v1/productions", body);
const cancel = (id: string) => post(`/v1/productions/${id}/cancel`);
const newItem = async (name: string, baseUnit = "g") =>
  (await post("/v1/items", { name, kind: "purchased", baseUnit })).id as string;
const receive = (itemId: string, quantity: number, totalPrice?: number, occurredAt?: string) =>
  post("/v1/stock-movements", {
    type: "receipt",
    ...(occurredAt && { occurredAt }),
    lines: [{ itemId, quantity, ...(totalPrice !== undefined && { totalPrice }) }],
  });
const stockOf = async (itemId: string) => (await get(`/v1/items/${itemId}/stock`)).quantity;
const costOf = async (itemId: string) =>
  (await get(`/v1/stock-movements?itemId=${itemId}`)).movements[0].unitCost;

/** A bolognese for 20: 3 kg of beef and 1 kg of onions that lose 20 %. */
async function bolognese() {
  const beef = await newItem("Bœuf haché");
  const onions = await newItem("Oignons");
  const recipe = await post("/v1/recipes", {
    newItem: { name: "Bolognaise", baseUnit: "portion" },
    yieldQuantity: 20,
    lines: [
      { itemId: beef, quantity: 3, unit: "kg" },
      { itemId: onions, quantity: 1, unit: "kg", lossPercent: 20 },
    ],
  });
  return { beef, onions, recipe, dish: recipe.itemId as string, recipeId: recipe.id as string };
}

test("making a dish takes its ingredients out, and cancelling puts them back", async () => {
  const { beef, onions, dish, recipeId } = await bolognese();
  await receive(beef, 10_000, 100);
  await receive(onions, 5000, 10);

  const made = await make({ recipeId, quantity: 40 });
  expect(made).toMatchObject({
    name: "Bolognaise",
    quantity: 40,
    revision: 1,
    isStocked: true,
    cancelled: false,
    cost: 65, // 6 kg at 10 and 2.5 kg at 2
    used: [
      { name: "Bœuf haché", quantity: 6000 },
      { name: "Oignons", quantity: 2500 },
    ],
  });
  expect([await stockOf(beef), await stockOf(onions), await stockOf(dish)]).toEqual([
    4000, 2500, 40,
  ]);
  const { movements } = await get(`/v1/stock-movements?itemId=${dish}`);
  expect(movements).toMatchObject([
    { type: "production_in", unitCost: 1.625, productionId: made.id },
  ]);

  const alone = `/v1/stock-movements/${movements[0].id}/cancel`;
  expect(await code(alone)).toBe("part_of_production");
  expect(await cancel(made.id)).toMatchObject({ cancelled: true, used: made.used, cost: 65 });
  expect([await stockOf(beef), await stockOf(onions), await stockOf(dish)]).toEqual([
    10_000, 5000, 0,
  ]);
  expect(await code(`/v1/productions/${made.id}/cancel`)).toBe("already_cancelled");
});

test("what is missing is announced, and stops nobody", async () => {
  const { beef, recipeId } = await bolognese();
  await receive(beef, 2000);
  const url = `/v1/recipes/${recipeId}/needs?quantity=20`;
  expect(await get(url)).toMatchObject({
    quantity: 20,
    lines: [
      { quantity: 3000, stock: 2000, missing: 1000 },
      { quantity: 1250, stock: null, missing: null },
    ],
  });
  expect((await get(`/v1/recipes/${recipeId}/needs?quantity=10`)).lines[0].missing).toBe(0);

  await make({ recipeId, quantity: 20 });
  expect(await stockOf(beef)).toBe(-1000);
  // Below zero, there is nothing: all of it is missing.
  expect((await get(url)).lines[0]).toMatchObject({ stock: -1000, missing: 3000 });

  const cook = catalog.person(camping, ["recipe.view"]);
  expect((await get(url, cook)).lines[0]).toMatchObject({ stock: null, missing: null });
});

test("the cook only says what differed from the recipe", async () => {
  const { beef, onions, recipeId } = await bolognese();
  const wine = await newItem("Vin rouge", "l");
  const made = await make({
    recipeId,
    quantity: 20,
    used: [
      { itemId: wine, quantity: 0.5 },
      { itemId: onions, quantity: 0 },
      { itemId: beef, quantity: 2.8, unit: "kg" },
    ],
  });
  expect(made.used).toMatchObject([
    { itemId: beef, quantity: 2800 },
    { itemId: wine, quantity: 0.5 },
  ]);
  const twice = [
    { itemId: beef, quantity: 1 },
    { itemId: beef, quantity: 2 },
  ];
  expect(await code("/v1/productions", { recipeId, quantity: 1, used: twice })).toBe(
    "invalid_request",
  );
});

test("a dish served at once does not enter the stock", async () => {
  const { beef, onions, dish, recipeId } = await bolognese();
  const made = await make({ recipeId, quantity: 20, isStocked: false });
  expect(made).toMatchObject({ isStocked: false, used: [{}, {}] });
  expect(await stockOf(beef)).toBe(-3000);
  expect((await get(`/v1/stock-movements?itemId=${dish}`)).movements).toEqual([]);
  const nothing = [beef, onions].map((itemId) => ({ itemId, quantity: 0 }));
  const body = { recipeId, quantity: 20, isStocked: false, used: nothing };
  expect(await code("/v1/productions", body)).toBe("nothing_to_record");
});

test("a dish costs what its ingredients cost that day, down to its sauce", async () => {
  const { beef, onions, dish, recipeId } = await bolognese();
  await receive(beef, 10_000, 100);
  // The onions have no price yet: neither does the sauce.
  expect((await make({ recipeId, quantity: 20 })).cost).toBeNull();
  expect(await costOf(dish)).toBeNull();

  await receive(onions, 5000, 10);
  const priced = await make({ recipeId, quantity: 20 });
  expect(priced.cost).toBe(32.5);
  const lasagna = await post("/v1/recipes", {
    newItem: { name: "Lasagnes", baseUnit: "portion" },
    yieldQuantity: 10,
    lines: [{ itemId: dish, quantity: 10 }],
  });
  expect((await make({ recipeId: lasagna.id, quantity: 10 })).cost).toBe(16.25);

  // A production that was cancelled no longer tells the cost: the recipe does, at today's prices.
  await receive(beef, 1000, 20);
  await cancel(priced.id);
  expect((await make({ recipeId: lasagna.id, quantity: 10 })).cost).toBe(31.25);

  const cook = catalog.person(camping, ["stock_movement.create"]);
  expect((await get(`/v1/productions/${priced.id}`, cook)).cost).toBeNull();
});

test("a production keeps the recipe of that day, and the time it was made", async () => {
  const { beef, recipeId } = await bolognese();
  const madeAt = "2026-06-02T23:30:00Z"; // 1:30 a.m. in Paris: still the service of the 2nd
  const before = await make({ recipeId, quantity: 20, madeAt });
  expect(before).toMatchObject({ madeAt: "2026-06-02T23:30:00.000Z", serviceDate: "2026-06-02" });
  await chef.call("PATCH", `/v1/recipes/${recipeId}`, {
    version: 1,
    lines: [{ itemId: beef, quantity: 4000 }],
  });
  const after = await make({ recipeId, quantity: 20 });
  expect(after).toMatchObject({ revision: 2, used: [{ quantity: 4000 }] });
  expect(await get(`/v1/productions/${before.id}`)).toEqual(before);

  const first = await get(`/v1/productions?recipeId=${recipeId}&limit=1`);
  expect(first.productions).toEqual([after]);
  const second = await get(`/v1/productions?limit=1&cursor=${first.nextCursor}`);
  expect(second).toEqual({ productions: [before], nextCursor: null });
  expect(
    await code("/v1/productions", { recipeId, quantity: 1, madeAt: "2999-01-01T00:00:00Z" }),
  ).toBe("in_the_future");
});

test("an ingredient named twice is taken once, for its total", async () => {
  const butter = await newItem("Beurre");
  const recipe = await post("/v1/recipes", {
    newItem: { name: "Sablés", baseUnit: "pc" },
    yieldQuantity: 3,
    lines: [
      { itemId: butter, quantity: 100 },
      { itemId: butter, quantity: 50 },
    ],
  });
  expect((await make({ recipeId: recipe.id, quantity: 1 })).used).toMatchObject([{ quantity: 50 }]);
});

test("a dish goes where it is told, or where it is kept", async () => {
  const { dish, recipeId } = await bolognese();
  const zone = async (name: string) =>
    (await post("/v1/storage-zones", { name, zoneType: "chilled" })).id as string;
  const [fridge, bench] = [await zone("Frigo"), await zone("Plan froid")];
  await chef.call("PATCH", `/v1/items/${dish}`, { version: 1, zoneIds: [fridge] });
  await make({ recipeId, quantity: 20 });
  await make({ recipeId, quantity: 5, zoneId: bench });
  const { movements } = await get(`/v1/stock-movements?itemId=${dish}`);
  expect(movements).toMatchObject([{ zoneId: bench }, { zoneId: fridge }]);
});

test("a request sent twice records one production", async () => {
  const { beef, recipeId } = await bolognese();
  const body = { recipeId, quantity: 20 };
  const answers = [];
  for (let time = 0; time < 2; time++) {
    answers.push((await chef.call("POST", "/v1/productions", body, "same-key-twice")).json());
  }
  expect(answers[0]).toEqual(answers[1]);
  expect(await stockOf(beef)).toBe(-3000);
});

test("what cannot be made is refused", async () => {
  const { beef, dish, recipe, recipeId } = await bolognese();
  const refused = (body: object) => code("/v1/productions", { recipeId, quantity: 20, ...body });
  expect(await refused({ quantity: 0 })).toBe("invalid_request");
  expect(await refused({ unit: "kg" })).toBe("unit_not_convertible");
  expect(await refused({ used: [{ itemId: dish, quantity: 1 }] })).toBe("recipe_loop");
  expect(await refused({ zoneId: beef })).toBe("unknown_zone");

  await post(`/v1/items/${beef}/archive`, { version: 1 });
  expect(await refused({})).toBe("ingredient_archived");
  const without = await make({ recipeId, quantity: 20, used: [{ itemId: beef, quantity: 0 }] });
  expect(without.used).toHaveLength(1);

  await post(`/v1/recipes/${recipeId}/archive`, { version: recipe.version });
  expect(await refused({})).toBe("archived");
  expect((await get(`/v1/recipes/${recipeId}/needs?quantity=1`)).code).toBe("archived");
});

test("each one does what they are allowed to, in their own kitchen", async () => {
  const { recipeId } = await bolognese();
  const made = await make({ recipeId, quantity: 20 });
  const reader = catalog.person(camping, ["recipe.view", "stock_movement.view"]);
  expect(await code("/v1/productions", { recipeId, quantity: 1 }, reader)).toBe("forbidden");
  expect(await code(`/v1/productions/${made.id}/cancel`, {}, reader)).toBe("forbidden");
  expect((await get("/v1/productions", reader)).productions).toHaveLength(1);

  const elsewhere = catalog.person(await catalog.newEstablishment("Bistro"));
  expect(await code("/v1/productions", { recipeId, quantity: 1 }, elsewhere)).toBe("not_found");
  expect((await elsewhere.call("GET", `/v1/productions/${made.id}`)).statusCode).toBe(404);
  expect((await get("/v1/productions", elsewhere)).productions).toEqual([]);
});
