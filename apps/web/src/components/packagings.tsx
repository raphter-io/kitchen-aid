"use client";

import { type FormEvent, useState } from "react";
import { type Item, read } from "../lib/api.ts";
import { useAction, useIdempotencyKey } from "../lib/hooks.ts";
import { formatQuantity, formatUnit, parseQuantity } from "../lib/quantities.ts";
import { useKitchen } from "./kitchen.tsx";
import { Field, Notice } from "./ui.tsx";

/** How the kitchen handles an item: 1 plaquette = 250 g. */
export function Packagings({ item, onChange }: { item: Item; onChange: (item: Item) => void }) {
  const { catalog, can } = useKitchen();
  const { busy, error, setError, run } = useAction();
  const [adding, setAdding] = useState(false);
  const key = useIdempotencyKey();
  const editable = can("item.update") && !item.archived;

  const add = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const baseQuantity = parseQuantity(String(form.get("baseQuantity")));
    if (!baseQuantity) {
      setError("Indique ce que contient le conditionnement, par exemple 250.");
      return;
    }
    void run(async () => {
      const saved = await read(
        catalog.POST("/v1/items/{itemId}/packagings", {
          params: { path: { itemId: item.id }, header: { "Idempotency-Key": key.get() } },
          body: {
            label: String(form.get("label")).trim(),
            baseQuantity,
            isCountDefault: item.packagings.length === 0,
          },
        }),
      );
      key.renew();
      setAdding(false);
      onChange(saved);
    });
  };

  const params = (packagingId: string) => ({ path: { itemId: item.id, packagingId } });
  const countWith = (packagingId: string) =>
    run(async () => {
      const body = { version: item.version, isCountDefault: true };
      onChange(
        await read(
          catalog.PATCH("/v1/items/{itemId}/packagings/{packagingId}", {
            params: params(packagingId),
            body,
          }),
        ),
      );
    });
  const remove = (packagingId: string) =>
    run(async () => {
      onChange(
        await read(
          catalog.POST("/v1/items/{itemId}/packagings/{packagingId}/archive", {
            params: params(packagingId),
            body: { version: item.version },
          }),
        ),
      );
    });

  return (
    <section aria-labelledby="packagings">
      <h2 id="packagings">Conditionnements</h2>
      {item.packagings.length === 0 && (
        <p>Aucun. Ajoute la façon dont tu le comptes : plaquette, bac, carton.</p>
      )}
      <ul className="lines">
        {item.packagings.map(({ id, label, baseQuantity, isCountDefault }) => (
          <li key={id}>
            <div>
              <strong>{label}</strong> {formatQuantity(baseQuantity, item.baseUnit)}
              {isCountDefault && <small>Proposé à l’inventaire</small>}
            </div>
            {editable && (
              <div className="line-actions">
                {!isCountDefault && (
                  <button
                    type="button"
                    className="link"
                    disabled={busy}
                    onClick={() => countWith(id)}
                    aria-label={`Compter en ${label}`}
                  >
                    Compter avec
                  </button>
                )}
                <button
                  type="button"
                  className="link"
                  disabled={busy}
                  onClick={() => remove(id)}
                  aria-label={`Archiver ${label}`}
                >
                  Archiver
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {error && <Notice>{error}</Notice>}
      {editable && !adding && (
        <button type="button" className="link" onClick={() => setAdding(true)}>
          Ajouter un conditionnement
        </button>
      )}
      {adding && (
        <form method="post" onSubmit={add}>
          <div className="pair">
            <Field label="Conditionnement" name="label" required maxLength={100} autoFocus />
            <Field
              label={`Contient (${formatUnit(item.baseUnit)})`}
              name="baseQuantity"
              inputMode="decimal"
              autoComplete="off"
              required
            />
          </div>
          <div className="actions">
            <button type="submit" className="button" disabled={busy}>
              Ajouter
            </button>
            <button type="button" className="button quiet" onClick={() => setAdding(false)}>
              Annuler
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
