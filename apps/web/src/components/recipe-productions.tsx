"use client";

import { useCallback, useState } from "react";
import { type Production, read } from "../lib/api.ts";
import { useAction, useLoad } from "../lib/hooks.ts";
import { formatAmount } from "../lib/prices.ts";
import { formatAbout, formatMoment, formatQuantity, nameOfActor } from "../lib/quantities.ts";
import { useKitchen } from "./kitchen.tsx";
import { Notice } from "./ui.tsx";

const SHOWN = 3;

/** The last times a recipe was made. What was `just` made is open, so that a mistake is undone. */
export function RecipeProductions({ recipeId, just }: { recipeId: string; just: boolean }) {
  const { catalog } = useKitchen();
  const { data, error, reload } = useLoad(
    useCallback(
      () => read(catalog.GET("/v1/productions", { params: { query: { recipeId, limit: SHOWN } } })),
      [catalog, recipeId],
    ),
  );
  if (error) return <Notice>{error}</Notice>;
  if (!data?.productions.length) return null;
  return (
    <section aria-labelledby="made">
      <h2 id="made">Dernières fois</h2>
      {just && !data.productions[0]?.cancelled && (
        <p className="done" role="status">
          C’est noté, le stock est à jour.
        </p>
      )}
      <ul className="lines">
        {data.productions.map((production, index) => (
          <Made
            key={production.id}
            production={production}
            open={just && index === 0}
            onCancelled={reload}
          />
        ))}
      </ul>
    </section>
  );
}

interface MadeProps {
  production: Production;
  open: boolean;
  onCancelled: () => Promise<void>;
}

function Made({ production, open, onCancelled }: MadeProps) {
  const { catalog, can } = useKitchen();
  const { busy, error, run } = useAction();
  const [asked, setAsked] = useState(false);
  const { quantity, baseUnit, madeAt, actor, used, cost, cancelled, isStocked } = production;
  const params = { path: { productionId: production.id } };
  const cancel = () =>
    run(async () => {
      await read(catalog.POST("/v1/productions/{productionId}/cancel", { params }));
      setAsked(false);
      await onCancelled();
    });

  return (
    <li>
      <details open={open}>
        <summary>
          <strong>{formatQuantity(quantity, baseUnit)}</strong>
          {cancelled && " (annulé)"}
          <small>
            {formatMoment(madeAt)}, par {nameOfActor(actor)}
          </small>
        </summary>
        <p>
          {cancelled ? "Remis en stock : " : "Sorti du stock : "}
          {used.map((it) => `${it.name} ${formatAbout(it.quantity, it.baseUnit)}`).join(", ") ||
            "rien"}
          .{cost !== null && ` Coût des ingrédients : ${formatAmount(cost)} HT.`}
          {!isStocked && " Servi tout de suite."}
        </p>
        {error && <Notice>{error}</Notice>}
        {!cancelled && can("stock_movement.create") && (
          <div className="line-actions">
            {asked ? (
              <>
                <button type="button" className="link" disabled={busy} onClick={cancel}>
                  Oui, tout remettre en stock
                </button>
                <button type="button" className="link" onClick={() => setAsked(false)}>
                  Non
                </button>
              </>
            ) : (
              <button type="button" className="link" onClick={() => setAsked(true)}>
                Annuler
              </button>
            )}
          </div>
        )}
      </details>
    </li>
  );
}
