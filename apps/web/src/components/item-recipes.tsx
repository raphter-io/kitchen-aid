"use client";

import Link from "next/link";
import { useCallback } from "react";
import { type Item, read } from "../lib/api.ts";
import { useLoad } from "../lib/hooks.ts";
import { formatQuantity } from "../lib/quantities.ts";
import { useKitchen } from "./kitchen.tsx";
import { Notice } from "./ui.tsx";

/** How an item is made, and what it is used for. */
export function ItemRecipes({ item }: { item: Item }) {
  const { catalog, can } = useKitchen();
  const { data, error } = useLoad(
    useCallback(async () => {
      const list = (query: { itemId: string } | { ingredientId: string }) =>
        read(catalog.GET("/v1/recipes", { params: { query: { ...query, limit: 200 } } }));
      const [own, uses] = await Promise.all([
        list({ itemId: item.id }),
        list({ ingredientId: item.id }),
      ]);
      return { own: own.recipes[0], uses: uses.recipes };
    }, [catalog, item.id]),
  );
  if (error) return <Notice>{error}</Notice>;
  if (!data) return null;
  const { own, uses } = data;
  const writable = item.kind === "produced" && !item.archived && can("recipe.manage");
  if (!own && !writable && uses.length === 0) return null;
  return (
    <section aria-labelledby="recipes">
      <h2 id="recipes">{own || writable ? "Recette" : "Utilisé dans"}</h2>
      {own && (
        <Link href={`/recettes/${own.id}`} className="button quiet">
          Voir la recette pour {formatQuantity(own.yieldQuantity, own.baseUnit)}
        </Link>
      )}
      {!own && writable && (
        <Link href={`/recettes/nouveau?article=${item.id}`} className="button quiet">
          Écrire la recette
        </Link>
      )}
      {(own || writable) && uses.length > 0 && <h3>Utilisé dans</h3>}
      <ul className="lines">
        {uses.map((recipe) => (
          <li key={recipe.id}>
            <Link href={`/recettes/${recipe.id}`}>{recipe.name}</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
