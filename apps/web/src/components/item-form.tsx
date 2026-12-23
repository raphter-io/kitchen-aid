"use client";

import Link from "next/link";
import { type FormEvent, useCallback, useState } from "react";
import type { ChangeItem, Item } from "../lib/api.ts";
import { read } from "../lib/api.ts";
import { useAction, useLoad } from "../lib/hooks.ts";
import { editQuantity, formatUnit, parseQuantity } from "../lib/quantities.ts";
import { useKitchen } from "./kitchen.tsx";
import { Field, Notice, Select } from "./ui.tsx";

export type ItemFields = Omit<ChangeItem, "version"> & {
  name: string;
  kind: Item["kind"];
  baseUnit: string;
};

interface Props {
  /** The item to change, or nothing to add one. */
  item?: Item;
  save: (fields: ItemFields) => Promise<void>;
  cancel: () => void;
}

export function ItemForm({ item, save, cancel }: Props) {
  const { catalog, can } = useKitchen();
  const { busy, error, setError, run } = useAction();
  const [baseUnit, setBaseUnit] = useState(item?.baseUnit ?? "g");
  const { data: lists, error: loadError } = useLoad(
    useCallback(async () => {
      const [zones, categories, reference] = await Promise.all([
        read(catalog.GET("/v1/storage-zones")),
        read(catalog.GET("/v1/categories")),
        read(catalog.GET("/v1/reference-data")),
      ]);
      return { zones, categories, ...reference };
    }, [catalog]),
  );

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim();
    const minStock = parseQuantity(text("minStock"));
    const parLevel = parseQuantity(text("parLevel"));
    const shelfLifeDays = parseQuantity(text("shelfLifeDays"));
    if ([minStock, parLevel, shelfLifeDays].some(Number.isNaN) || (shelfLifeDays ?? 0) % 1) {
      setError("Une quantité n’est pas lisible. Écris un nombre, par exemple 2,5.");
      return;
    }
    void run(() =>
      save({
        name: text("name"),
        kind: text("kind") as Item["kind"],
        baseUnit,
        categoryId: text("categoryId") || null,
        vatRate: text("vatRate") || null,
        shelfLifeDays,
        zoneIds: form.getAll("zoneIds").map(String),
        aliases: text("aliases")
          .split(",")
          .map((alias) => alias.trim())
          .filter(Boolean),
        ...(can("threshold.update") && { minStock, parLevel }),
      }),
    );
  };

  if (loadError) return <Notice>{loadError}</Notice>;
  if (!lists) return <p role="status">Chargement…</p>;

  const unit = formatUnit(baseUnit);
  return (
    <form method="post" onSubmit={submit}>
      <Field label="Nom" name="name" required maxLength={100} defaultValue={item?.name} />
      <Field
        label="Autres noms"
        hint="Séparés par des virgules. La recherche et l’IA s’en servent."
        name="aliases"
        defaultValue={item?.aliases.join(", ")}
      />
      <fieldset className="choices">
        <legend>Origine</legend>
        <label>
          <input
            type="radio"
            name="kind"
            value="purchased"
            defaultChecked={item?.kind !== "produced"}
          />
          Acheté
        </label>
        <label>
          <input
            type="radio"
            name="kind"
            value="produced"
            defaultChecked={item?.kind === "produced"}
          />
          Fait maison
        </label>
      </fieldset>
      {item ? null : (
        <Select
          label="Unité de base"
          value={baseUnit}
          onChange={(event) => setBaseUnit(event.target.value)}
          aria-describedby="unit-hint"
        >
          {lists.units.map(({ code, label }) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </Select>
      )}
      {item ? null : (
        <p id="unit-hint" className="hint">
          Tout l’article sera compté dedans. Elle ne pourra plus changer.
        </p>
      )}
      <Select label="Catégorie" name="categoryId" defaultValue={item?.categoryId ?? ""}>
        <option value="">Sans catégorie</option>
        {lists.categories.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </Select>
      {lists.zones.length > 0 && (
        <fieldset className="choices">
          <legend>Rangé dans</legend>
          {lists.zones.map(({ id, name }) => (
            <label key={id}>
              <input
                type="checkbox"
                name="zoneIds"
                value={id}
                defaultChecked={item?.zoneIds.includes(id)}
              />
              {name}
            </label>
          ))}
        </fieldset>
      )}
      {can("threshold.update") && (
        <div className="pair">
          <Field
            label={`Alerte sous (${unit})`}
            name="minStock"
            inputMode="decimal"
            autoComplete="off"
            defaultValue={editQuantity(item?.minStock ?? null)}
          />
          <Field
            label={`Stock visé (${unit})`}
            name="parLevel"
            inputMode="decimal"
            autoComplete="off"
            defaultValue={editQuantity(item?.parLevel ?? null)}
          />
        </div>
      )}
      <div className="pair">
        <Field
          label="Conservation (jours)"
          name="shelfLifeDays"
          inputMode="numeric"
          autoComplete="off"
          defaultValue={item?.shelfLifeDays ?? ""}
        />
        <Select label="TVA" name="vatRate" defaultValue={item?.vatRate ?? ""}>
          <option value="">Non précisée</option>
          {lists.vatRates.map(({ code, percentage }) => (
            <option key={code} value={code}>
              {percentage.toLocaleString("fr-FR")} %
            </option>
          ))}
        </Select>
      </div>
      {lists.zones.length === 0 && can("zone.manage") && (
        <p className="hint">
          Pour ranger l’article, <Link href="/zones">ajoute d’abord une zone</Link>.
        </p>
      )}
      {error && <Notice>{error}</Notice>}
      <div className="actions">
        <button type="submit" className="button" disabled={busy}>
          {item ? "Enregistrer" : "Ajouter l’article"}
        </button>
        <button type="button" className="button quiet" onClick={cancel}>
          Annuler
        </button>
      </div>
    </form>
  );
}
