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

const post = async (url: string, body: object) => {
  const response = await chef.call("POST", url, body);
  expect(response.statusCode, response.body).toBeLessThan(300);
  return response.json();
};
const get = async (url: string, person = chef) => (await person.call("GET", url)).json();
const edit = async (id: string, body: object) =>
  (await chef.call("PATCH", `/v1/recipes/${id}`, body)).json();
const newItem = async (name: string) =>
  (await post("/v1/items", { name, kind: "purchased", baseUnit: "g" })).id as string;
/** Bought by the kilo, at this price. */
const buy = (itemId: string, price: number) =>
  post("/v1/stock-movements", {
    type: "receipt",
    lines: [{ itemId, quantity: 1, unit: "kg", totalPrice: price }],
  });

/** 20 portions of sauce, with 3 kg of beef and 1 kg of onions that lose 20 %. */
async function lasagna() {
  const [beef, onions, pasta] = [
    await newItem("Bœuf haché"),
    await newItem("Oignons"),
    await newItem("Pâtes"),
  ];
  const sauce = await post("/v1/recipes", {
    newItem: { name: "Bolognaise", baseUnit: "portion" },
    yieldQuantity: 20,
    lines: [
      { itemId: beef, quantity: 3, unit: "kg" },
      { itemId: onions, quantity: 1, unit: "kg", lossPercent: 20 },
    ],
  });
  const dish = await post("/v1/recipes", {
    newItem: { name: "Lasagnes", baseUnit: "portion" },
    yieldQuantity: 10,
    isStocked: false,
    sellingPrice: 13.2,
    lines: [
      { itemId: sauce.itemId, quantity: 10 },
      { itemId: pasta, quantity: 1, unit: "kg" },
    ],
  });
  return { beef, onions, pasta, sauce, dish };
}

test("a dish costs what it takes to make, down to its sauce", async () => {
  const { beef, onions, pasta, sauce, dish } = await lasagna();
  expect(dish).toMatchObject({
    sellingPrice: 13.2,
    vatRate: "fr-10",
    unitCost: null,
    margin: null,
  });
  await buy(beef, 10);
  await buy(pasta, 4);
  // One price is missing, in the sauce: a partial sum would look like a good margin.
  expect(await get(`/v1/recipes/${dish.id}/cost`)).toMatchObject({
    unitCost: null,
    lines: [
      { name: "Bolognaise", cost: null },
      { name: "Pâtes", cost: 4 },
    ],
    unpriced: [{ itemId: onions, name: "Oignons" }],
  });

  await buy(onions, 2);
  // The sauce: 30 + 2.5 for 20. The dish: 10 portions of sauce and 4 of pasta, for 10.
  expect(await get(`/v1/recipes/${sauce.id}`)).toMatchObject({ unitCost: 1.625, margin: null });
  expect(await get(`/v1/recipes/${dish.id}`)).toMatchObject({
    unitCost: 2.025,
    margin: 9.98, // sold 12 before VAT
    costRatio: 0.1688,
  });
  expect(await get(`/v1/recipes/${dish.id}/cost`)).toMatchObject({
    yieldQuantity: 10,
    unitCost: 2.025,
    lines: [
      { quantity: 10, unitCost: 1.625, cost: 16.25 },
      { quantity: 1000, unitCost: 0.004, cost: 4 },
    ],
    unpriced: [],
  });
});

test("a price that rises shows on the dish, and not on what was already made", async () => {
  const { beef, onions, sauce, dish } = await lasagna();
  await buy(beef, 10);
  await buy(onions, 2);
  const made = await post("/v1/productions", { recipeId: sauce.id, quantity: 20 });
  expect(made.cost).toBe(32.5);
  await buy(beef, 20);
  expect((await get(`/v1/recipes/${sauce.id}`)).unitCost).toBe(3.125);
  expect((await get(`/v1/recipes/${dish.id}/cost`)).lines[0].unitCost).toBe(3.125);
  expect((await get(`/v1/productions/${made.id}`)).cost).toBe(32.5);
  // What is in the fridge is worth what it cost.
  expect((await get(`/v1/items/${sauce.itemId}/stock`)).unitCost).toBe(1.625);
});

test("a sauce that was counted without being recorded as made is worth its recipe", async () => {
  const { beef, onions, sauce } = await lasagna();
  await buy(beef, 10);
  await buy(onions, 2);
  await post("/v1/stock-counts", { lines: [{ itemId: sauce.itemId, quantity: 4 }] });
  expect(await get(`/v1/items/${sauce.itemId}/stock`)).toMatchObject({
    unitCost: 1.625,
    value: 6.5,
  });
});

test("the selling price changes without a new revision", async () => {
  const { dish } = await lasagna();
  const dearer = await edit(dish.id, { version: 1, sellingPrice: 14.5, vatRate: "fr-20" });
  expect(dearer).toMatchObject({ sellingPrice: 14.5, vatRate: "fr-20", revision: 1, version: 2 });
  expect(await edit(dish.id, { version: 2, sellingPrice: null })).toMatchObject({
    sellingPrice: null,
    vatRate: "fr-20",
  });
  expect((await edit(dish.id, { version: 3, vatRate: "xx" })).code).toBe("unknown_vat_rate");
  expect((await edit(dish.id, { version: 3, sellingPrice: 0 })).code).toBe("invalid_request");
});

test("only those who see prices see costs", async () => {
  const { beef, onions, sauce, dish } = await lasagna();
  await buy(beef, 10);
  await buy(onions, 2);
  const cook = catalog.person(camping, ["recipe.view"]);
  expect(await get(`/v1/recipes/${sauce.id}`, cook)).toMatchObject({ unitCost: null });
  expect(await get("/v1/recipes", cook)).toMatchObject({
    recipes: [{ unitCost: null }, { sellingPrice: 13.2, margin: null, costRatio: null }],
  });
  expect((await cook.call("GET", `/v1/recipes/${dish.id}/cost`)).statusCode).toBe(403);
  const elsewhere = catalog.person(await catalog.newEstablishment("Bistro"));
  expect((await elsewhere.call("GET", `/v1/recipes/${dish.id}/cost`)).statusCode).toBe(404);
});
