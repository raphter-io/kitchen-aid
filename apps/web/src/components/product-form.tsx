"use client";

import { type FormEvent, useState } from "react";
import type { ChangeSupplierProduct, SupplierProduct } from "../lib/api.ts";
import { useAction } from "../lib/hooks.ts";
import { parsePrice } from "../lib/prices.ts";
import { editQuantity, formatUnit, parseQuantity } from "../lib/quantities.ts";
import { Field, Notice } from "./ui.tsx";

type Packaging = NonNullable<ChangeSupplierProduct["packagings"]>[number];
export type ProductFields = Omit<ChangeSupplierProduct, "version"> & {
  label: string;
  packagings: Packaging[];
};

interface Props {
  /** The product to change, or nothing to add one. */
  product?: SupplierProduct;
  baseUnit: string;
  /** What to call it unless the supplier has its own name for it. */
  suggestion?: string;
  save: (fields: ProductFields) => Promise<void>;
  cancel: () => void;
}

/** A packaging on the form, new or not. `key` tells its fields from those of the others. */
interface Entry {
  key: string;
  packaging?: SupplierProduct["packagings"][number];
}

const newEntry = (): Entry => ({ key: crypto.randomUUID() });

export function ProductForm({ product, baseUnit, suggestion, save, cancel }: Props) {
  const { busy, error, setError, run } = useAction();
  const [entries, setEntries] = useState<Entry[]>(() =>
    product
      ? product.packagings.map((packaging) => ({ key: packaging.id, packaging }))
      : [newEntry()],
  );
  const unit = formatUnit(baseUnit);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim();

    const packagings: Packaging[] = [];
    for (const { key, packaging } of entries) {
      const label = text(`${key}-label`);
      const baseQuantity = parseQuantity(text(`${key}-holds`));
      const minOrder = parseQuantity(text(`${key}-min`));
      const orderMultiple = parseQuantity(text(`${key}-multiple`));
      const price = parsePrice(text(`${key}-price`));
      if (!baseQuantity) {
        setError(`Écris ce que contient « ${label} », en ${unit}. Par exemple 250.`);
        return;
      }
      if (Number.isNaN(price)) {
        setError(`Le prix de « ${label} » n’est pas lisible. Écris un nombre, par exemple 12,50.`);
        return;
      }
      if (minOrder === 0 || orderMultiple === 0 || Number.isNaN(minOrder ?? orderMultiple ?? 1)) {
        setError(`Une quantité de commande de « ${label} » n’est pas lisible.`);
        return;
      }
      packagings.push({
        ...(packaging && { id: packaging.id }),
        label,
        baseQuantity,
        isOrdered: form.has(`${key}-ordered`),
        isInvoiceUnit: form.get("invoice") === key,
        minOrder,
        orderMultiple: orderMultiple ?? 1,
        ...(price !== null && { price }),
      });
    }
    if (new Set(packagings.map((it) => it.label.toLowerCase())).size < packagings.length) {
      setError("Deux conditionnements ont le même nom.");
      return;
    }

    void run(() =>
      save({
        label: text("label"),
        brand: text("brand") || null,
        reference: text("reference") || null,
        isPreferred: form.has("preferred"),
        packagings,
      }),
    );
  };

  return (
    <form method="post" onSubmit={submit}>
      <Field
        label="Nom chez le fournisseur"
        name="label"
        required
        maxLength={100}
        defaultValue={product?.label ?? suggestion}
      />
      <div className="pair">
        <Field label="Marque" name="brand" maxLength={100} defaultValue={product?.brand ?? ""} />
        <Field
          label="Référence"
          name="reference"
          autoComplete="off"
          maxLength={100}
          defaultValue={product?.reference ?? ""}
        />
      </div>
      <div className="choices">
        <label>
          <input type="checkbox" name="preferred" defaultChecked={product?.isPreferred} />
          Commander celui-ci en priorité
        </label>
      </div>

      <h2>Comment il est vendu</h2>
      {entries.map(({ key, packaging }, index) => (
        <fieldset key={key} className="card">
          <legend className="unseen">{packaging?.label ?? `Conditionnement ${index + 1}`}</legend>
          <Field
            label="Vendu par"
            name={`${key}-label`}
            required
            maxLength={100}
            placeholder="Carton de 6, sac, kilo…"
            defaultValue={packaging?.label}
          />
          <div className="pair">
            <Field
              label={`Contient (${unit})`}
              name={`${key}-holds`}
              inputMode="decimal"
              autoComplete="off"
              required
              defaultValue={editQuantity(packaging?.baseQuantity ?? null)}
            />
            <Field
              label="Prix HT (€)"
              name={`${key}-price`}
              inputMode="decimal"
              autoComplete="off"
              defaultValue={editQuantity(packaging?.price ?? null)}
            />
          </div>
          <div className="choices">
            <label>
              <input
                type="checkbox"
                name={`${key}-ordered`}
                defaultChecked={packaging?.isOrdered ?? true}
              />
              Se commande ainsi
            </label>
            <label>
              <input
                type="radio"
                name="invoice"
                value={key}
                defaultChecked={packaging ? packaging.isInvoiceUnit : !product && index === 0}
              />
              Sur la facture
            </label>
          </div>
          <div className="pair">
            <Field
              label="Minimum"
              name={`${key}-min`}
              inputMode="decimal"
              autoComplete="off"
              defaultValue={editQuantity(packaging?.minOrder ?? null)}
            />
            <Field
              label="Par lots de"
              name={`${key}-multiple`}
              inputMode="decimal"
              autoComplete="off"
              defaultValue={
                packaging && packaging.orderMultiple !== 1
                  ? editQuantity(packaging.orderMultiple)
                  : ""
              }
            />
          </div>
          {entries.length > 1 && (
            <button
              type="button"
              className="link danger"
              aria-label={`Retirer ${packaging?.label ?? `le conditionnement ${index + 1}`}`}
              onClick={() => setEntries(entries.filter((it) => it.key !== key))}
            >
              Retirer
            </button>
          )}
        </fieldset>
      ))}
      {entries.length < 20 && (
        <button
          type="button"
          className="button quiet"
          onClick={() => setEntries([...entries, newEntry()])}
        >
          Ajouter une autre façon de le vendre
        </button>
      )}
      {error && <Notice>{error}</Notice>}
      <div className="actions">
        <button type="submit" className="button" disabled={busy}>
          {product ? "Enregistrer" : "Ajouter le produit"}
        </button>
        <button type="button" className="button quiet" onClick={cancel}>
          Annuler
        </button>
      </div>
    </form>
  );
}
