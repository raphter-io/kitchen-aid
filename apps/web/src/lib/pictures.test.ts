import { expect, test } from "vitest";
import { pictureOfCategory, pictureOfItem, storageOf } from "./pictures.ts";

test("each starter category has its own picture", () => {
  const pictures = [
    "Fruits et légumes",
    "Viandes et volailles",
    "Poissons et fruits de mer",
    "Crémerie et œufs",
    "Épicerie",
    "Surgelés",
    "Pains et pâtisseries",
    "Boissons",
    "Préparations maison",
    "Emballages",
    "Entretien",
  ].map(pictureOfCategory);
  expect(pictures).toEqual([
    "vegetables",
    "meat",
    "fish",
    "dairy",
    "grocery",
    "frozen",
    "bread",
    "drink",
    "homemade",
    "dry",
    "cleaning",
  ]);
});

test("a category in the restaurant's own words is recognized", () => {
  expect(pictureOfCategory("ŒUFS")).toBe("dairy");
  expect(pictureOfCategory("Vins rouges")).toBe("drink");
  expect(pictureOfCategory("Divers")).toBe("other");
});

const category = (id: string, name: string) => ({
  id,
  name,
  position: 1,
  archived: false,
  version: 1,
});
const zone = (zoneType: "chilled" | "frozen" | "dry") => ({
  id: zoneType,
  name: zoneType,
  zoneType,
  parentZoneId: null,
  archived: false,
  version: 1,
});
const kitchen = {
  zones: [zone("dry"), zone("chilled"), zone("frozen")],
  categories: [
    category("drinks", "Boissons"),
    category("ice", "Surgelés"),
    category("cleaning", "Entretien"),
  ],
};
const item = (name: string, zoneIds: string[] = [], categoryId: string | null = null) => ({
  name,
  zoneIds,
  categoryId,
});

test("the name of an item decides on its picture, then its category", () => {
  expect(pictureOfItem(item("Aiguillettes de poulet"), kitchen)).toBe("poultry");
  expect(pictureOfItem(item("Limonade", [], "drinks"), kitchen)).toBe("drink");
  expect(pictureOfItem(item("Truc", [], "drinks"), { zones: [], categories: undefined })).toBe(
    "other",
  );
});

test("words that look alike are told apart", () => {
  const pictures = ["Bœuf haché", "Œufs", "Pommes de terre", "Pommes", "Vinaigre de vin", "Laitue"];
  expect(pictures.map((name) => pictureOfItem(item(name), kitchen))).toEqual([
    "meat",
    "egg",
    "potato",
    "apple",
    "grocery",
    "vegetables",
  ]);
});

test("the storage comes from the zones, the coldest first", () => {
  expect(storageOf(item("Farine", ["dry"]), kitchen)).toBe("dry");
  expect(storageOf(item("Beurre", ["dry", "chilled"]), kitchen)).toBe("chilled");
  expect(storageOf(item("Poulet", ["chilled", "frozen"]), kitchen)).toBe("frozen");
});

test("without a zone, only the category can tell", () => {
  expect(storageOf(item("Petits pois", [], "ice"), kitchen)).toBe("frozen");
  expect(storageOf(item("Beurre"), kitchen)).toBeUndefined();
});

test("a cleaning product is never shown as food, wherever it is kept", () => {
  expect(storageOf(item("Pastilles", ["dry"], "cleaning"), kitchen)).toBe("cleaning");
  expect(storageOf(item("Eau de Javel", ["dry"]), kitchen)).toBe("cleaning");
});
