"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { type Item, type Recipe, type RecipeNeed, read, type StorageZone } from "../lib/api.ts";
import { type Entry, toLine } from "../lib/count.ts";
import { useAction, useKeyOf, useLoad } from "../lib/hooks.ts";
import { type Correction, correct, describeStock, readUsed, weigh } from "../lib/productions.ts";
import { editQuantity, formatAbout, parseQuantity } from "../lib/quantities.ts";
import { FindItem } from "./find-item.tsx";
import { useKitchen } from "./kitchen.tsx";
import { Measure } from "./measure.tsx";
import { Notice, Select } from "./ui.tsx";

const TYPING_PAUSE_MS = 250;

interface Props {
  recipe: Recipe;
  /** What the recipe makes. */
  dish: Item;
  zones: StorageZone[];
}

/** « Je fais une bolognaise » : how much, what is missing, what was done otherwise, done. */
export function ProductionForm({ recipe, dish, zones }: Props) {
  const router = useRouter();
  const { catalog } = useKitchen();
  const { busy, error, setError, run } = useAction();
  const keyOf = useKeyOf();
  const [made, setMade] = useState<Entry>({
    text: editQuantity(recipe.yieldQuantity),
    measure: dish.baseUnit,
  });
  const [corrections, setCorrections] = useState<Correction[]>([]);
  const [isStocked, setStocked] = useState(recipe.isStocked);
  const { needs, error: needsError } = useNeeds(recipe.id, dish, made);

  const set = ({ id }: { id: string }, changed: Partial<Entry>) =>
    setCorrections((all) => all.map((it) => (it.item.id === id ? { ...it, ...changed } : it)));
  const add = (correction: Correction) => setCorrections((all) => [...all, correction]);
  const drop = (id: string) => setCorrections((all) => all.filter((it) => it.item.id !== id));
  const correctionOf = (itemId: string) => corrections.find((it) => it.item.id === itemId);

  const kept = zones.filter((zone) => !zone.archived && dish.zoneIds.includes(zone.id));
  const others = zones.filter((zone) => !zone.archived && !dish.zoneIds.includes(zone.id));

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const zoneId = String(new FormData(event.currentTarget).get("zoneId") ?? "");
    const quantity = parseQuantity(made.text);
    if (!quantity) {
      setError("Écris combien tu en fais, comme 20.");
      return;
    }
    if (!needs) return;
    const written = readUsed(needs, corrections);
    if ("problem" in written) {
      setError(written.problem);
      return;
    }
    const { itemId: _, ...amount } = toLine(dish, quantity, made.measure);
    const body = {
      recipeId: recipe.id,
      ...amount,
      isStocked,
      ...(isStocked && zoneId && { zoneId }),
      used: written.used,
    };
    void run(async () => {
      await read(
        catalog.POST("/v1/productions", {
          params: { header: { "Idempotency-Key": keyOf(body) } },
          body,
        }),
      );
      router.replace(`/recettes/${recipe.id}?fait=1`);
    });
  };

  const short = needs?.filter((need) => weigh(need, correctionOf(need.itemId)).missing > 0).length;
  const extras = corrections.filter(
    ({ item }) => needs && !needs.some((need) => need.itemId === item.id),
  );
  return (
    <form method="post" onSubmit={submit}>
      <fieldset className="making">
        <legend>Combien ?</legend>
        <Measure
          item={dish}
          entry={made}
          name={dish.name}
          onChange={(changed) => setMade({ ...made, ...changed })}
        />
      </fieldset>
      <h2>À sortir du stock</h2>
      {needsError && <Notice>{needsError}</Notice>}
      {!needs && !needsError && <p role="status">Chargement…</p>}
      {!!short && (
        <p className="low" role="status">
          {short === 1 ? "Il manque un ingrédient." : `Il manque ${short} ingrédients.`} Tu peux
          continuer : le stock passera sous zéro, jusqu’à la prochaine livraison notée.
        </p>
      )}
      <ul className="lines">
        {needs?.map((need) => (
          <Need
            key={need.itemId}
            need={need}
            correction={correctionOf(need.itemId)}
            onCorrect={add}
            onChange={(changed) => set({ id: need.itemId }, changed)}
            onReset={() => drop(need.itemId)}
          />
        ))}
        {extras.map((extra) => (
          <li key={extra.item.id} className="count">
            <strong className="wide">{extra.item.name}</strong>
            <button
              type="button"
              className="link aside"
              aria-label={`Enlever ${extra.item.name}`}
              onClick={() => drop(extra.item.id)}
            >
              Enlever
            </button>
            <Measure
              item={extra.item}
              entry={extra}
              name={extra.item.name}
              onChange={(changed) => set(extra.item, changed)}
            />
          </li>
        ))}
      </ul>
      {needs && (
        <FindItem
          label="Ajouter un ingrédient en plus"
          placeholder="Un ingrédient en plus ?"
          listed={[...needs.map((need) => need.itemId), ...extras.map(({ item }) => item.id)]}
          onAdd={(item) => add({ ...correct(item, 0), text: "" })}
        />
      )}
      <fieldset className="choices">
        <legend>Une fois prêt, le plat</legend>
        <label>
          <input
            type="radio"
            name="isStocked"
            checked={isStocked}
            onChange={() => setStocked(true)}
          />
          Entre en stock
        </label>
        <label>
          <input
            type="radio"
            name="isStocked"
            checked={!isStocked}
            onChange={() => setStocked(false)}
          />
          Est servi tout de suite
        </label>
      </fieldset>
      {isStocked && zones.length > 0 && (
        <Select
          label="Où le ranges-tu ?"
          name="zoneId"
          defaultValue={kept.length === 1 ? kept[0]?.id : ""}
        >
          {kept.length !== 1 && <option value="">Je ne sais pas encore</option>}
          {[...kept, ...others].map((zone) => (
            <option key={zone.id} value={zone.id}>
              {zone.name}
            </option>
          ))}
        </Select>
      )}
      {error && <Notice>{error}</Notice>}
      <div className="footer">
        <button type="submit" className="button" disabled={busy || !needs}>
          C’est fait
        </button>
      </div>
    </form>
  );
}

/** Follows the quantity that is typed. The last answer stays until the next one arrives. */
function useNeeds(recipeId: string, dish: Item, { text, measure }: Entry) {
  const { catalog } = useKitchen();
  const [wanted, setWanted] = useState({ quantity: parseQuantity(text), measure });
  useEffect(() => {
    const quantity = parseQuantity(text);
    if (!quantity) return;
    const timer = setTimeout(() => setWanted({ quantity, measure }), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [text, measure]);
  const { data: needs, error } = useLoad(
    useCallback(async () => {
      const { itemId: _, ...query } = toLine(dish, wanted.quantity ?? 0, wanted.measure);
      const params = { path: { recipeId }, query };
      return (await read(catalog.GET("/v1/recipes/{recipeId}/needs", { params }))).lines;
    }, [catalog, recipeId, dish, wanted]),
  );
  return { needs, error };
}

interface NeedProps {
  need: RecipeNeed;
  correction: Correction | undefined;
  onCorrect: (correction: Correction) => void;
  onChange: (changed: Partial<Entry>) => void;
  onReset: () => void;
}

function Need({ need, correction, onCorrect, onChange, onReset }: NeedProps) {
  const { catalog } = useKitchen();
  const { busy, error, run } = useAction();
  const { quantity, missing } = weigh(need, correction);
  const stock = describeStock(need, missing);
  /** The packagings of the item are only needed to say another quantity. */
  const start = () =>
    run(async () => {
      const params = { path: { itemId: need.itemId } };
      const item = await read(catalog.GET("/v1/items/{itemId}", { params }));
      onCorrect(correct(item, need.quantity));
    });

  const state = need.archived ? (
    <small className="low">Article archivé : rien ne sortira du stock</small>
  ) : (
    <small className={missing > 0 ? "low" : undefined}>
      {stock}
      {missing > 0 && need.recipeId && (
        <>
          {stock && ". "}
          <Link href={`/recettes/${need.recipeId}/faire`}>En refaire</Link>
        </>
      )}
    </small>
  );
  if (correction) {
    return (
      <li className="count">
        <span className="wide">
          <strong>{need.name}</strong>
          {state}
        </span>
        <button
          type="button"
          className="link aside"
          aria-label={`Comme la recette pour ${need.name}`}
          onClick={onReset}
        >
          Comme la recette
        </button>
        <Measure item={correction.item} entry={correction} name={need.name} onChange={onChange} />
      </li>
    );
  }
  return (
    <li className="need">
      <span>
        <strong>{need.name}</strong>
        {state}
      </span>
      <span className="amount">
        {formatAbout(quantity, need.baseUnit)}
        {!need.archived && (
          <button
            type="button"
            className="link"
            aria-label={`Corriger ${need.name}`}
            disabled={busy}
            onClick={start}
          >
            Corriger
          </button>
        )}
      </span>
      {error && <Notice>{error}</Notice>}
    </li>
  );
}
