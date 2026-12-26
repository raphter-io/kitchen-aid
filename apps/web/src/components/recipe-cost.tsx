"use client";

import Link from "next/link";
import { useCallback } from "react";
import { type Recipe, read } from "../lib/api.ts";
import { useLoad } from "../lib/hooks.ts";
import { formatAmount, formatRatio, formatUnitPrice } from "../lib/prices.ts";
import { formatAbout } from "../lib/quantities.ts";
import { useKitchen } from "./kitchen.tsx";
import { Notice } from "./ui.tsx";

/** What a dish costs today, and what is left of its selling price. */
export function RecipeCost({ recipe }: { recipe: Recipe }) {
  const { can } = useKitchen();
  if (can("supplier.view")) return <Cost recipe={recipe} />;
  if (recipe.sellingPrice === null) return null;
  return <p>Vendu {formatAmount(recipe.sellingPrice)} TTC.</p>;
}

function Cost({ recipe }: { recipe: Recipe }) {
  const { catalog } = useKitchen();
  const recipeId = recipe.id;
  const { data, error } = useLoad(
    useCallback(
      () => read(catalog.GET("/v1/recipes/{recipeId}/cost", { params: { path: { recipeId } } })),
      [catalog, recipeId],
    ),
  );
  const { unitCost, baseUnit, sellingPrice, margin, costRatio } = recipe;
  // What weighs the most comes first: this is where money can be saved.
  const lines = data?.lines.toSorted((one, other) => (other.cost ?? 0) - (one.cost ?? 0));

  return (
    <section aria-labelledby="cost" className="big">
      <h2 id="cost">Coût</h2>
      {error && <Notice>{error}</Notice>}
      {unitCost !== null && (
        <p className="price">
          <strong>{formatUnitPrice(unitCost, baseUnit)}</strong> HT
        </p>
      )}
      {data && data.unpriced.length > 0 && (
        <p>
          Pas encore de coût : il manque le prix de{" "}
          {data.unpriced.map(({ itemId, name }, index) => (
            <span key={itemId}>
              {index > 0 && ", "}
              <Link href={`/articles/${itemId}`}>{name}</Link>
            </span>
          ))}
          .
        </p>
      )}
      {sellingPrice !== null && (
        <p>
          Vendu {formatAmount(sellingPrice)} TTC.
          {margin !== null && costRatio !== null && (
            <>
              {" "}
              {margin < 0
                ? `Tu perds ${formatAmount(-margin)} à chaque fois.`
                : `Il te reste ${formatAmount(margin)} HT.`}{" "}
              Les ingrédients font {formatRatio(costRatio)} du prix HT.
            </>
          )}
        </p>
      )}
      {lines && (
        <details>
          <summary>Le détail, aux prix d’aujourd’hui</summary>
          <ul className="lines">
            {lines.map(
              ({ itemId, name, baseUnit: unit, quantity, unitCost: price, cost }, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: the same item can be there twice
                <li key={index}>
                  <span>
                    <Link href={`/articles/${itemId}`}>{name}</Link>
                    <small>
                      {formatAbout(quantity, unit)}
                      {price !== null && ` à ${formatUnitPrice(price, unit)}`}
                    </small>
                  </span>
                  <span>{cost === null ? "Prix inconnu" : formatAmount(cost)}</span>
                </li>
              ),
            )}
          </ul>
        </details>
      )}
    </section>
  );
}
