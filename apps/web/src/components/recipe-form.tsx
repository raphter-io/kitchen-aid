"use client";

import { type FormEvent, useCallback, useState } from "react";
import { type Item, type Recipe, read } from "../lib/api.ts";
import { useAction, useIdempotencyKey, useLoad } from "../lib/hooks.ts";
import { pictureOfCategory } from "../lib/pictures.ts";
import { editPrice, parseSellingPrice } from "../lib/prices.ts";
import { editQuantity, formatUnit, parseQuantity } from "../lib/quantities.ts";
import { describeGross, newRow, type Row, readRows } from "../lib/recipes.ts";
import { FindItem } from "./find-item.tsx";
import { useKitchen } from "./kitchen.tsx";
import { Measure } from "./measure.tsx";
import { Field, Notice, Select } from "./ui.tsx";

export interface RecipeFields {
  /** Only for a dish that is not an item yet. */
  newItem?: { name: string; baseUnit: string; categoryId: string | null };
  yieldQuantity: number;
  method: string | null;
  isStocked: boolean;
  /** Left out for a dish that is not sold by the piece or the portion. */
  sellingPrice?: number | null;
  vatRate?: string;
  lines: Extract<ReturnType<typeof readRows>, { lines: unknown }>["lines"];
}

/** A sauce kept by the kilo has no price on the menu. */
const SOLD_BY = ["portion", "pc"];
/** A meal eaten on the spot. */
const USUAL_VAT = "fr-10";

interface Props {
  /** The item that is made, or nothing to add it with its recipe. */
  made?: { baseUnit: string } | undefined;
  recipe?: Recipe;
  rows?: Row[];
  save: (fields: RecipeFields) => Promise<void>;
  cancel: () => void;
}

export function RecipeForm({ made, recipe, rows: saved = [], save, cancel }: Props) {
  const { catalog, can } = useKitchen();
  const { busy, error, setError, run } = useAction();
  const [rows, setRows] = useState(saved);
  const [baseUnit, setBaseUnit] = useState(made?.baseUnit ?? "portion");
  const { data: lists, error: loadError } = useLoad(
    useCallback(async () => {
      const [categories, { units, vatRates }] = await Promise.all([
        read(catalog.GET("/v1/categories")),
        read(catalog.GET("/v1/reference-data")),
      ]);
      return { categories, units, vatRates };
    }, [catalog]),
  );

  const isSold = SOLD_BY.includes(baseUnit);
  const change = (key: string, changed: Partial<Row>) =>
    setRows((all) => all.map((row) => (row.key === key ? { ...row, ...changed } : row)));

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim();
    const yieldQuantity = parseQuantity(text("yield"));
    if (!yieldQuantity) {
      setError("Écris combien la recette en fait, comme 20.");
      return;
    }
    const sellingPrice = parseSellingPrice(text("sellingPrice"));
    if (Number.isNaN(sellingPrice)) {
      setError("Le prix de vente n’est pas lisible. Écris-le comme 14,50, ou laisse vide.");
      return;
    }
    const written = readRows(rows);
    if ("problem" in written) {
      setError(written.problem);
      return;
    }
    void run(() =>
      save({
        ...(!made && {
          newItem: { name: text("name"), baseUnit, categoryId: text("categoryId") || null },
        }),
        yieldQuantity,
        method: text("method") || null,
        isStocked: text("isStocked") === "yes",
        ...(isSold && { sellingPrice, vatRate: text("vatRate") }),
        lines: written.lines,
      }),
    );
  };

  if (loadError) return <Notice>{loadError}</Notice>;
  if (!lists) return <p role="status">Chargement…</p>;
  const homemade = lists.categories.find((it) => pictureOfCategory(it.name) === "homemade");

  return (
    <form method="post" onSubmit={submit}>
      {!made && (
        <>
          <Field label="Nom du plat" name="name" required maxLength={100} autoComplete="off" />
          <Select label="Catégorie" name="categoryId" defaultValue={homemade?.id ?? ""}>
            <option value="">Sans catégorie</option>
            {lists.categories.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
        </>
      )}
      <div className="pair">
        <Field
          label={made ? `Pour combien (${formatUnit(baseUnit)})` : "Pour combien"}
          name="yield"
          inputMode="decimal"
          autoComplete="off"
          required
          defaultValue={recipe && editQuantity(recipe.yieldQuantity)}
        />
        {!made && (
          <Select
            label="Unité du plat"
            value={baseUnit}
            onChange={(event) => setBaseUnit(event.target.value)}
          >
            {lists.units.map(({ code, label }) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </Select>
        )}
      </div>
      {!made && <p className="hint">Le plat sera compté dans cette unité, sans changer ensuite.</p>}
      <h2>Ingrédients</h2>
      {rows.length === 0 && <p>Cherche tes articles un par un, puis dis combien il en faut.</p>}
      <ul className="lines">
        {rows.map((row) => (
          <Ingredient
            key={row.key}
            row={row}
            onChange={(changed) => change(row.key, changed)}
            onRemove={() => setRows(rows.filter((it) => it.key !== row.key))}
          />
        ))}
      </ul>
      <FindItem
        label="Ajouter un ingrédient"
        placeholder="Ajouter un ingrédient"
        listed={rows.map((row) => row.item.id)}
        onAdd={(item) => setRows((all) => [...all, newRow(item)])}
        missing={(name, clear) =>
          can("item.create") && (
            <NewIngredient
              name={name}
              onAdd={(item) => {
                setRows((all) => [...all, newRow(item)]);
                clear();
              }}
            />
          )
        }
      />
      <div className="field">
        <label htmlFor="method">Préparation</label>
        <p id="method-hint">Facultatif. Le sel « à ta guise » se note ici.</p>
        <textarea
          id="method"
          name="method"
          aria-describedby="method-hint"
          rows={5}
          maxLength={10000}
          defaultValue={recipe?.method ?? ""}
        />
      </div>
      <fieldset className="choices">
        <legend>Une fois prêt, le plat</legend>
        <label>
          <input
            type="radio"
            name="isStocked"
            value="yes"
            defaultChecked={recipe?.isStocked !== false}
          />
          Entre en stock
        </label>
        <label>
          <input
            type="radio"
            name="isStocked"
            value="no"
            defaultChecked={recipe?.isStocked === false}
          />
          Est servi tout de suite
        </label>
      </fieldset>
      {isSold && (
        <div className="pair">
          <Field
            label={baseUnit === "pc" ? "Prix de vente TTC (€), la pièce" : "Prix de vente TTC (€)"}
            name="sellingPrice"
            inputMode="decimal"
            autoComplete="off"
            placeholder="Facultatif"
            defaultValue={recipe && editPrice(recipe.sellingPrice)}
          />
          <Select label="TVA" name="vatRate" defaultValue={recipe?.vatRate ?? USUAL_VAT}>
            {lists.vatRates.map(({ code, percentage }) => (
              <option key={code} value={code}>
                {percentage.toLocaleString("fr-FR")} %
              </option>
            ))}
          </Select>
        </div>
      )}
      {error && <Notice>{error}</Notice>}
      <div className="actions">
        <button type="submit" className="button" disabled={busy}>
          Enregistrer
        </button>
        <button type="button" className="button quiet" onClick={cancel}>
          Annuler
        </button>
      </div>
    </form>
  );
}

interface IngredientProps {
  row: Row;
  onChange: (changed: Partial<Row>) => void;
  onRemove: () => void;
}

function Ingredient({ row, onChange, onRemove }: IngredientProps) {
  const { item, loss } = row;
  const gross = describeGross(row);
  return (
    <li className="count">
      <strong className="wide">{item.name}</strong>
      <button
        type="button"
        className="link aside"
        aria-label={`Enlever ${item.name}`}
        onClick={onRemove}
      >
        Enlever
      </button>
      {item.archived && <p className="low full">Archivé : enlève-le ou restaure l’article.</p>}
      <Measure item={item} entry={row} name={item.name} onChange={onChange} />
      <details className="full" open={loss !== "" || undefined}>
        <summary>{gross ?? "Perte à l’épluchage"}</summary>
        <Field
          label="Perte (%)"
          hint="Écris le poids épluché au-dessus : l’appli sort le poids brut du stock."
          aria-label={`Perte de ${item.name}, en pour cent`}
          inputMode="decimal"
          autoComplete="off"
          value={loss}
          onChange={(event) => onChange({ loss: event.target.value })}
        />
      </details>
    </li>
  );
}

const COUNTED_IN = [
  ["g", "Au poids"],
  ["ml", "Au litre"],
  ["pc", "À la pièce"],
] as const;

/** An ingredient that is not an item yet: only its name and how it is counted are needed. */
function NewIngredient({ name, onAdd }: { name: string; onAdd: (item: Item) => void }) {
  const { catalog } = useKitchen();
  const { busy, error, run } = useAction();
  const key = useIdempotencyKey();
  const add = (baseUnit: string) =>
    run(async () => {
      key.renew();
      const item = await read(
        catalog.POST("/v1/items", {
          params: { header: { "Idempotency-Key": key.get() } },
          body: { name, kind: "purchased", baseUnit },
        }),
      );
      onAdd(item);
    });
  return (
    <fieldset className="card">
      <legend className="unseen">Nouvel article</legend>
      <p>
        Ajouter « {name} » à tes articles ? Dis comment tu le comptes, cela ne pourra plus changer.
      </p>
      <div className="choices">
        {COUNTED_IN.map(([unit, label]) => (
          <button
            key={unit}
            type="button"
            className="button quiet"
            disabled={busy}
            onClick={() => add(unit)}
          >
            {label}
          </button>
        ))}
      </div>
      {error && <Notice>{error}</Notice>}
    </fieldset>
  );
}
