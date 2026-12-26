"use client";

import { type FormEvent, useCallback, useState } from "react";
import type { NewPurchaseOrder, PurchaseOrder } from "../lib/api.ts";
import { useAction, useLoad } from "../lib/hooks.ts";
import { otherRows, type Row, stepRow, toRow, totalOfRows, warnAbout } from "../lib/orders.ts";
import { formatAmount, formatPrice } from "../lib/prices.ts";
import { formatQuantity, parseQuantity } from "../lib/quantities.ts";
import { useKitchen } from "./kitchen.tsx";
import { readProducts } from "./offers.tsx";
import { Field, Notice } from "./ui.tsx";

export type OrderFields = Omit<NewPurchaseOrder, "supplierId">;

interface Props {
  supplierId: string;
  /** What to start from: the draft, or what runs low. */
  lines: PurchaseOrder["lines"];
  expectedOn?: string | null;
  note?: string | null;
  submit: string;
  save: (fields: OrderFields) => Promise<void>;
  /** Told as soon as something is no longer as it was saved. */
  onChange?: () => void;
}

export function OrderForm({ supplierId, lines, expectedOn, note, submit, save, onChange }: Props) {
  const { catalog, can } = useKitchen();
  const { busy, error, setError, run } = useAction();
  const [rows, setRows] = useState<Row[]>(() => lines.map(toRow));
  const seesProducts = can("supplier.view");
  const { data: products, error: loadError } = useLoad(
    useCallback(
      async () => (seesProducts ? readProducts(catalog, { supplierId }) : []),
      [catalog, seesProducts, supplierId],
    ),
  );
  const others = otherRows(products ?? [], rows);
  const total = totalOfRows(rows);

  const change = (next: Row[]) => {
    setRows(next);
    onChange?.();
  };
  const type = (row: Row, text: string) =>
    change(rows.map((it) => (it.packagingId === row.packagingId ? { ...it, text } : it)));

  const send = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const typed = rows.map((row) => ({ row, quantity: parseQuantity(row.text) }));
    const unreadable = typed.find(({ quantity }) => Number.isNaN(quantity));
    if (unreadable) {
      setError(`La quantité de « ${unreadable.row.itemName} » n’est pas lisible.`);
      return;
    }
    const kept = typed.flatMap(({ row, quantity }) =>
      quantity ? [{ packagingId: row.packagingId, quantity }] : [],
    );
    if (kept.length === 0) {
      setError("Il n’y a rien à commander. Mets une quantité sur au moins un produit.");
      return;
    }
    void run(() =>
      save({
        lines: kept,
        expectedOn: String(form.get("expectedOn")) || null,
        note: String(form.get("note")).trim() || null,
      }),
    );
  };

  return (
    <form method="post" onSubmit={send}>
      {rows.length === 0 && <p>Choisis ce que tu commandes dans la liste ci-dessous.</p>}
      <ul className="lines">
        {rows.map((row) => (
          <OrderRow key={row.packagingId} row={row} onType={(text) => type(row, text)} />
        ))}
      </ul>
      {total !== null && (
        <p className="sum">
          Total <strong>{formatAmount(total)}</strong> HT
        </p>
      )}
      {loadError && <Notice>{loadError}</Notice>}
      {others.length > 0 && (
        <details open={rows.length === 0}>
          <summary>Ajouter un autre produit</summary>
          <ul className="lines">
            {others.map((row) => (
              <li key={row.packagingId}>
                <span>
                  <strong>{row.itemName}</strong>
                  <small>{describePackaging(row)}</small>
                </span>
                <button
                  type="button"
                  className="link"
                  aria-label={`Ajouter ${row.itemName}, ${row.packagingLabel}`}
                  onClick={() => change([...rows, { ...row, text: stepRow(row, 1) ?? "" }])}
                >
                  Ajouter
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <Field
        label="Livraison souhaitée le"
        name="expectedOn"
        type="date"
        defaultValue={expectedOn ?? ""}
        onChange={onChange}
      />
      <Field
        label="Un mot pour le fournisseur"
        name="note"
        maxLength={1000}
        placeholder="Livrer avant 9 h…"
        defaultValue={note ?? ""}
        onChange={onChange}
      />
      {error && <Notice>{error}</Notice>}
      <button type="submit" className="button" disabled={busy}>
        {submit}
      </button>
    </form>
  );
}

const describePackaging = ({ packagingLabel, baseQuantity, baseUnit, price }: Row) =>
  [
    `${packagingLabel} (${formatQuantity(baseQuantity, baseUnit)})`,
    ...(price === null ? [] : [formatPrice(price)]),
  ].join(", ");

function OrderRow({ row, onType }: { row: Row; onType: (text: string) => void }) {
  const less = stepRow(row, -1);
  const more = stepRow(row, 1);
  const quantity = parseQuantity(row.text);
  const warning = warnAbout(row);
  const amount = totalOfRows([row]);
  return (
    <li className="count" data-counted={Boolean(quantity)}>
      <strong className="wide">{row.itemName}</strong>
      {amount !== null && <span className="total">{formatAmount(amount)}</span>}
      <div className="measure">
        <div className="stepper">
          <button
            type="button"
            aria-label={`Moins de ${row.itemName}`}
            disabled={less === null}
            onClick={() => less !== null && onType(less)}
          >
            −
          </button>
          <input
            aria-label={`Quantité de ${row.itemName}, ${row.packagingLabel}`}
            aria-invalid={Number.isNaN(quantity)}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            value={row.text}
            onChange={(event) => onType(event.target.value)}
          />
          <button
            type="button"
            aria-label={`Plus de ${row.itemName}`}
            disabled={more === null}
            onClick={() => more !== null && onType(more)}
          >
            +
          </button>
        </div>
        <span className="sold">
          {describePackaging(row)}
          {warning && <small className="low">{warning}</small>}
          {!row.orderable && (
            <small className="low">Ne se commande plus : mets zéro pour l’enlever</small>
          )}
        </span>
      </div>
    </li>
  );
}
