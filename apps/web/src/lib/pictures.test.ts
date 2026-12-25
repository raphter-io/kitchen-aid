import { expect, test } from "vitest";
import { pictureOfCategory, pictureOfItem } from "./pictures.ts";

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
    "Emballages et entretien",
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
    "cleaning",
  ]);
});

test("a category in the restaurant's own words is recognized", () => {
  expect(pictureOfCategory("ŒUFS")).toBe("dairy");
  expect(pictureOfCategory("Vins rouges")).toBe("drink");
  expect(pictureOfCategory("Divers")).toBe("other");
});

test("an item without a category, or before they are loaded, has a neutral picture", () => {
  const drinks = { id: "drinks", name: "Boissons", position: 1, archived: false, version: 1 };
  expect(pictureOfItem({ categoryId: "drinks" }, [drinks])).toBe("drink");
  expect(pictureOfItem({ categoryId: "drinks" }, undefined)).toBe("other");
  expect(pictureOfItem({ categoryId: null }, [drinks])).toBe("other");
});
