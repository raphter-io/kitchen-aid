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

const post = async (url: string, body: object, person = chef) => {
  const response = await person.call("POST", url, body);
  expect(response.statusCode, response.body).toBeLessThan(300);
  return response.json();
};
const get = async (url: string, person = chef) => (await person.call("GET", url)).json();
const code = async (url: string, body: object, person = chef) =>
  (await person.call("POST", url, body)).json().code;
const edit = (id: string, body: object) => chef.call("PATCH", `/v1/recipes/${id}`, body);
const newItem = async (name: string, baseUnit = "g", extra = {}) =>
  (await post("/v1/items", { name, kind: "purchased", baseUnit, ...extra })).id as string;

/** A bolognese for 20: 3 kg of beef, 2 cans of tomatoes, and onions that lose 20 %. */
async function bolognese() {
  const beef = await newItem("Bœuf haché");
  const onions = await newItem("Oignons");
  const { id: tomatoes, packagings } = await post("/v1/items", {
    name: "Polpa",
    kind: "purchased",
    baseUnit: "kg",
    packagings: [{ label: "Boîte 5/1", baseQuantity: 4.1 }],
  });
  const lines = [
    { itemId: beef, quantity: 3, unit: "kg" },
    { itemId: tomatoes, quantity: 2, packagingId: packagings[0].id },
    { itemId: onions, quantity: 1, unit: "kg", lossPercent: 20 },
  ];
  const recipe = await post("/v1/recipes", {
    newItem: { name: "Bolognaise", baseUnit: "portion" },
    yieldQuantity: 20,
    method: "Faire revenir, mouiller, mijoter 2 h.",
    lines,
  });
  return { beef, onions, tomatoes, lines, recipe };
}

test("a recipe is written the way the kitchen says it, and adds the dish", async () => {
  const { recipe, beef } = await bolognese();
  expect(recipe).toMatchObject({
    name: "Bolognaise",
    baseUnit: "portion",
    yieldQuantity: 20,
    isStocked: true,
    revision: 1,
    actor: { type: "user", id: chef.id },
    lines: [
      { name: "Bœuf haché", quantity: 3, unit: "kg", netQuantity: 3000, grossQuantity: 3000 },
      { packagingLabel: "Boîte 5/1", quantity: 2, unit: null, grossQuantity: 8.2 },
      { name: "Oignons", lossPercent: 20, netQuantity: 1000, grossQuantity: 1250 },
    ],
  });
  expect(await get(`/v1/items/${recipe.itemId}`)).toMatchObject({ kind: "produced" });
  expect(await get(`/v1/recipes/${recipe.id}`)).toEqual(recipe);
  expect((await get("/v1/recipes?search=BOLO")).recipes).toHaveLength(1);
  expect((await get("/v1/recipes?search=bolognaises")).recipes).toHaveLength(1);
  expect((await get("/v1/recipes?search=lasagne")).recipes).toEqual([]);
  expect((await get(`/v1/recipes?ingredientId=${beef}`)).recipes).toHaveLength(1);
  expect((await get(`/v1/recipes?ingredientId=${recipe.itemId}`)).recipes).toEqual([]);
  expect((await get(`/v1/recipes?itemId=${recipe.itemId}`)).recipes).toHaveLength(1);
  expect((await get(`/v1/recipes?itemId=${beef}`)).recipes).toEqual([]);
});

test("recipes are read page by page, by name", async () => {
  const salt = await newItem("Sel");
  for (const name of ["Écrasé", "Dahl", "Flan"]) {
    await post("/v1/recipes", {
      newItem: { name, baseUnit: "portion" },
      yieldQuantity: 1,
      lines: [{ itemId: salt, quantity: 1 }],
    });
  }
  const first = await get("/v1/recipes?limit=2");
  expect(first.recipes.map((it: { name: string }) => it.name)).toEqual(["Dahl", "Écrasé"]);
  const second = await get(`/v1/recipes?limit=2&cursor=${first.nextCursor}`);
  expect(second).toMatchObject({ recipes: [{ name: "Flan" }], nextCursor: null });
});

test("changing what a recipe says keeps what it said", async () => {
  const { recipe, beef } = await bolognese();
  const more = await edit(recipe.id, { version: 1, yieldQuantity: 25 });
  expect(more.json()).toMatchObject({ revision: 2, version: 2, yieldQuantity: 25 });
  expect(more.json().lines).toEqual(recipe.lines);
  expect(more.json().method).toBe(recipe.method);

  const plain = await edit(recipe.id, {
    version: 2,
    method: null,
    lines: [{ itemId: beef, quantity: 4000 }],
  });
  expect(plain.json()).toMatchObject({ revision: 3, method: null, lines: [{ itemId: beef }] });

  // How it is used is not what it says.
  const served = await edit(recipe.id, { version: 3, isStocked: false });
  expect(served.json()).toMatchObject({ revision: 3, version: 4, isStocked: false });

  const revisions = await get(`/v1/recipes/${recipe.id}/revisions`);
  expect(revisions).toMatchObject([
    { revision: 3, method: null },
    { revision: 2, yieldQuantity: 25 },
    { revision: 1, yieldQuantity: 20, lines: recipe.lines },
  ]);
  expect((await edit(recipe.id, { version: 1 })).json().code).toBe("version_conflict");
});

test("a recipe can use another one, but never itself", async () => {
  const { recipe: sauce } = await bolognese();
  const pasta = await newItem("Pâtes");
  const lasagna = await post("/v1/recipes", {
    newItem: { name: "Lasagnes", baseUnit: "portion" },
    yieldQuantity: 10,
    lines: [
      { itemId: sauce.itemId, quantity: 10 },
      { itemId: pasta, quantity: 500 },
    ],
  });
  expect(lasagna.lines).toMatchObject([{ recipeId: sauce.id }, { recipeId: null }]);

  const itself = { version: 1, lines: [{ itemId: lasagna.itemId, quantity: 1 }] };
  expect((await edit(lasagna.id, itself)).json().code).toBe("recipe_loop");
  expect((await edit(sauce.id, itself)).json().code).toBe("recipe_loop");
  expect((await get(`/v1/recipes/${sauce.id}`)).revision).toBe(1);

  // Nor by restoring what was archived in the meantime.
  await post(`/v1/recipes/${lasagna.id}/archive`, { version: 1 });
  expect((await edit(sauce.id, itself)).statusCode).toBe(200);
  expect(await code(`/v1/recipes/${lasagna.id}/restore`, { version: 2 })).toBe("recipe_loop");
});

test("an item made in the kitchen has one recipe", async () => {
  const { recipe, beef, lines } = await bolognese();
  const again = { itemId: recipe.itemId, yieldQuantity: 1, lines };
  expect(await code("/v1/recipes", again)).toBe("recipe_exists");
  expect(await code("/v1/recipes", { ...again, itemId: beef })).toBe("not_produced");
  expect(await code("/v1/recipes", { yieldQuantity: 1, lines })).toBe("invalid_request");
  const taken = { newItem: { name: "bolognaise", baseUnit: "g" }, yieldQuantity: 1, lines };
  expect(await code("/v1/recipes", taken)).toBe("name_taken");
  const bought = await chef.call("PATCH", `/v1/items/${recipe.itemId}`, {
    version: 1,
    kind: "purchased",
  });
  expect(bought.json().code).toBe("has_recipe");

  await post(`/v1/recipes/${recipe.id}/archive`, { version: 1 });
  const other = await post("/v1/recipes", again);
  expect(await code(`/v1/recipes/${recipe.id}/restore`, { version: 2 })).toBe("recipe_exists");
  await post(`/v1/recipes/${other.id}/archive`, { version: 1 });
  expect((await get("/v1/recipes")).recipes).toEqual([]);
  expect((await get("/v1/recipes?archived=true")).recipes).toHaveLength(2);
  const restored = await post(`/v1/recipes/${recipe.id}/restore`, { version: 2 });
  expect(restored.archived).toBe(false);
});

test("an archived item hides its recipe, and shows in those that use it", async () => {
  const { recipe, beef } = await bolognese();
  await post(`/v1/items/${beef}/archive`, { version: 1 });
  expect(await get(`/v1/recipes/${recipe.id}`)).toMatchObject({
    lines: [{ archived: true }, {}, {}],
  });

  await post(`/v1/items/${recipe.itemId}/archive`, { version: 1 });
  expect((await get("/v1/recipes")).recipes).toEqual([]);
  expect((await get("/v1/recipes?archived=true")).recipes).toHaveLength(1);
  const change = await edit(recipe.id, { version: 1, isStocked: false });
  expect(change.json().code).toBe("archived");
});

test("quantities that mean nothing are refused", async () => {
  const eggs = await newItem("Œufs", "pc");
  const saffron = await newItem("Safran", "kg");
  const recipe = (line: object) => ({
    newItem: { name: "Essai", baseUnit: "portion" },
    yieldQuantity: 1,
    lines: [line],
  });
  const refused = (line: object) => code("/v1/recipes", recipe(line));
  expect(await refused({ itemId: eggs, quantity: 100, unit: "g" })).toBe("unit_not_convertible");
  expect(await refused({ itemId: saffron, quantity: 0.4, unit: "g" })).toBe("quantity_too_small");
  expect(await refused({ itemId: eggs, quantity: 0 })).toBe("invalid_request");
  expect(await refused({ itemId: eggs, quantity: 1, lossPercent: 100 })).toBe("invalid_request");
  // Nothing was left behind by the refusals.
  expect((await get("/v1/items?search=essai")).items).toEqual([]);
});

test("each one does what they are allowed to, in their own kitchen", async () => {
  const { recipe, lines } = await bolognese();
  const cook = catalog.person(camping, ["recipe.view"]);
  expect((await get(`/v1/recipes/${recipe.id}`, cook)).name).toBe("Bolognaise");
  const body = { newItem: { name: "Autre", baseUnit: "g" }, yieldQuantity: 1, lines };
  expect(await code("/v1/recipes", body, cook)).toBe("forbidden");
  const writer = catalog.person(camping, ["recipe.manage"]);
  expect(await code("/v1/recipes", body, writer)).toBe("forbidden");
  expect((await writer.call("GET", "/v1/recipes")).statusCode).toBe(403);

  const elsewhere = catalog.person(await catalog.newEstablishment("Bistro"));
  expect((await elsewhere.call("GET", `/v1/recipes/${recipe.id}`)).statusCode).toBe(404);
  expect(await code("/v1/recipes", body, elsewhere)).toBe("unknown_item");
});
