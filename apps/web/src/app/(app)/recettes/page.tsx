"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useKitchen } from "../../../components/kitchen.tsx";
import { ItemPicture, Notice } from "../../../components/ui.tsx";
import { read } from "../../../lib/api.ts";
import { useAction, useLoad } from "../../../lib/hooks.ts";
import { formatUnitPrice } from "../../../lib/prices.ts";
import { formatQuantity } from "../../../lib/quantities.ts";

const TYPING_PAUSE_MS = 250;

export default function RecipesPage() {
  const router = useRouter();
  const params = useSearchParams();
  const { catalog, can } = useKitchen();
  // The address holds the search: going back from a recipe finds the same list.
  const search = params.get("recherche") ?? "";
  const archived = params.get("archives") === "1";
  // Coming from the dashboard: which recipe is being made?
  const making = params.get("faire") === "1";
  const [typed, setTyped] = useState(search);
  const more = useAction();

  const filter = useCallback(
    (name: string, value: string) => {
      const next = new URLSearchParams(params);
      if (value) next.set(name, value);
      else next.delete(name);
      router.replace(`/recettes?${next}`, { scroll: false });
    },
    [params, router],
  );
  useEffect(() => {
    if (typed.trim() === search) return;
    const timer = setTimeout(() => filter("recherche", typed.trim()), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [typed, search, filter]);

  const { data: categories } = useLoad(
    useCallback(() => read(catalog.GET("/v1/categories")), [catalog]),
  );
  const load = useCallback(
    (cursor?: string) =>
      read(
        catalog.GET("/v1/recipes", {
          params: { query: { archived, ...(search && { search }), ...(cursor && { cursor }) } },
        }),
      ),
    [catalog, archived, search],
  );
  const { data: page, error, setData } = useLoad(useCallback(() => load(), [load]));
  const loadMore = (cursor: string) =>
    more.run(async () => {
      const next = await load(cursor);
      setData((before) => before && { ...next, recipes: [...before.recipes, ...next.recipes] });
    });

  const title = making ? "Que fais-tu ?" : archived ? "Recettes archivées" : "Recettes";
  if (!can("recipe.view")) return <p>Ton rôle ne permet pas de voir les recettes.</p>;
  return (
    <>
      <title>{title}</title>
      <h1>{title}</h1>
      {can("recipe.manage") && !archived && !making && (
        <Link href="/recettes/nouveau" className="button">
          Écrire une recette
        </Link>
      )}
      <search>
        <input
          type="search"
          aria-label="Chercher une recette"
          placeholder="Chercher une recette"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
      </search>
      {error && <Notice>{error}</Notice>}
      {!page && !error && <p role="status">Chargement…</p>}
      {page?.recipes.length === 0 && (
        <p role="status">
          {search || archived
            ? "Aucune recette ne correspond."
            : "Aucune recette pour l’instant. Commence par le plat que tu fais le plus."}
        </p>
      )}
      <ul className="rows">
        {page?.recipes.map((recipe) => (
          <li key={recipe.id}>
            <Link href={`/recettes/${recipe.id}${making ? "/faire" : ""}`}>
              <ItemPicture
                item={{ ...recipe, zoneIds: [] }}
                zones={undefined}
                categories={categories}
              />
              <strong>{recipe.name}</strong>
              <small className="below">
                Pour {formatQuantity(recipe.yieldQuantity, recipe.baseUnit)}, {recipe.lines.length}{" "}
                ingrédient{recipe.lines.length > 1 ? "s" : ""}
                {recipe.unitCost !== null &&
                  `, ${formatUnitPrice(recipe.unitCost, recipe.baseUnit)}`}
              </small>
            </Link>
          </li>
        ))}
      </ul>
      {more.error && <Notice>{more.error}</Notice>}
      {page?.nextCursor && (
        <button
          type="button"
          className="button quiet"
          disabled={more.busy}
          onClick={() => page.nextCursor && loadMore(page.nextCursor)}
        >
          Voir la suite
        </button>
      )}
      {!making && (
        <button
          type="button"
          className="link"
          onClick={() => filter("archives", archived ? "" : "1")}
        >
          {archived ? "Revenir aux recettes" : "Voir les recettes archivées"}
        </button>
      )}
    </>
  );
}
