"use client";

import Link from "next/link";
import { type FormEvent, type KeyboardEvent, useCallback, useEffect, useState } from "react";
import { type Category, type Item, read, type StockCount, type StorageZone } from "../lib/api.ts";
import {
  changeDraft,
  type Draft,
  type Entry,
  newDraft,
  saveDraft,
  stepped,
  toLines,
  totalOf,
  unitsFor,
  usualMeasure,
} from "../lib/count.ts";
import { useAction, useLoad } from "../lib/hooks.ts";
import { type PictureName, pictureOfItem } from "../lib/pictures.ts";
import { formatMoment, formatQuantity, formatUnit } from "../lib/quantities.ts";
import { CountResult } from "./count-result.tsx";
import { useKitchen } from "./kitchen.tsx";
import { Notice, Picture } from "./ui.tsx";

interface CountFormProps {
  /** Where the draft is kept on the phone. */
  name: string;
  zone: StorageZone;
  zones: StorageZone[];
  categories: Category[];
  items: Item[];
  saved: Draft;
}

export function CountForm({ name, zone, zones, categories, items: usual, saved }: CountFormProps) {
  const { catalog } = useKitchen();
  const { busy, error, setError, run } = useAction();
  const [items, setItems] = useState(usual);
  const [draft, setDraft] = useState(saved);
  const [resumed, setResumed] = useState(saved.countedAt);
  const [result, setResult] = useState<StockCount>();

  const totals = items.map((item) => totalOf(item, draft.entries[item.id] ?? []));
  const counted = totals.filter((total) => total !== null).length;

  const change = (item: Item, entries: Entry[]) => {
    const next = changeDraft(draft, item.id, entries);
    setDraft(next);
    saveDraft(name, next);
  };
  const clear = () => {
    const empty = newDraft();
    setDraft(empty);
    setResumed(null);
    saveDraft(name, empty);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const unreadable = items.filter((_, index) => Number.isNaN(totals[index]));
    if (unreadable.length > 0) {
      const names = unreadable.map((item) => item.name).join(", ");
      setError(`Une quantité n’est pas lisible pour : ${names}. Écris un nombre, comme 2,5.`);
      return;
    }
    void run(async () => {
      const count = await read(
        catalog.POST("/v1/stock-counts", {
          params: { header: { "Idempotency-Key": draft.key } },
          body: {
            zoneId: zone.id,
            ...(draft.countedAt && { countedAt: draft.countedAt }),
            lines: toLines(items, draft.entries),
          },
        }),
      );
      saveDraft(name, newDraft());
      setResult(count);
      scrollTo(0, 0);
    });
  };

  if (result) {
    return (
      <>
        <title>Inventaire enregistré</title>
        <h1>Inventaire enregistré</h1>
        <CountResult count={result} zones={zones} />
        <Link href="/inventaires" className="button">
          Compter une autre zone
        </Link>
      </>
    );
  }

  return (
    <>
      <title>{`Compter ${zone.name}`}</title>
      <h1>{zone.name}</h1>
      <p>Laisse vide ce que tu ne comptes pas. S’il n’y en a plus, écris 0.</p>
      {resumed && (
        <p className="resumed" role="status">
          Ta saisie de {formatMoment(resumed)} est toujours là.{" "}
          <button type="button" className="link" onClick={clear}>
            Tout effacer
          </button>
        </p>
      )}
      <AddItem
        listed={items}
        onAdd={(item) => {
          setItems([item, ...items]);
          change(item, [{ text: "", measure: usualMeasure(item) }]);
        }}
      />
      {items.length === 0 && <p>Aucun article n’est rangé ici. Cherche ceux que tu y trouves.</p>}
      <form method="post" onSubmit={submit} onKeyDown={goToNext}>
        <ul className="lines">
          {items.map((item, index) => (
            <CountLine
              key={item.id}
              item={item}
              picture={pictureOfItem(item, categories)}
              entries={draft.entries[item.id] ?? [{ text: "", measure: usualMeasure(item) }]}
              total={totals[index] ?? null}
              onChange={(entries) => change(item, entries)}
            />
          ))}
        </ul>
        {error && <Notice>{error}</Notice>}
        <div className="footer">
          <button type="submit" className="button" disabled={busy || counted === 0}>
            {counted === 0
              ? "Rien de compté"
              : `Enregistrer ${counted} article${counted > 1 ? "s" : ""} sur ${items.length}`}
          </button>
        </div>
      </form>
    </>
  );
}

/** « Suivant » on the keyboard goes down the shelf. It must not send a count half done. */
function goToNext(event: KeyboardEvent<HTMLFormElement>) {
  if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) return;
  event.preventDefault();
  const fields = [...event.currentTarget.querySelectorAll("input")];
  const next = fields[fields.indexOf(event.target) + 1];
  if (next) next.focus();
  else event.target.blur();
}

interface CountLineProps {
  item: Item;
  picture: PictureName;
  entries: Entry[];
  total: number | null;
  onChange: (entries: Entry[]) => void;
}

function CountLine({ item, picture, entries, total, onChange }: CountLineProps) {
  const set = (position: number, change: Partial<Entry>) =>
    onChange(entries.map((entry, index) => (index === position ? { ...entry, ...change } : entry)));
  const nth = (position: number) => (position === 0 ? "" : ` (${position + 1})`);
  const plain = entries.length === 1 && entries[0]?.measure === item.baseUnit;

  return (
    <li className="count" data-counted={total !== null}>
      <Picture name={picture} />
      <strong>{item.name}</strong>
      {total !== null && !plain && (
        <span className="total">
          {Number.isNaN(total) ? "Pas lisible" : formatQuantity(total, item.baseUnit)}
        </span>
      )}
      {entries.map((entry, position) => (
        // Quantities are only added at the end: their position identifies them.
        // biome-ignore lint/suspicious/noArrayIndexKey: see above
        <div key={position} className="measure">
          <div className="stepper">
            <StepButton
              entry={entry}
              direction={-1}
              label={`Moins de ${item.name}${nth(position)}`}
              onStep={(text) => set(position, { text })}
            />
            <input
              aria-label={`Quantité de ${item.name}${nth(position)}`}
              aria-invalid={Number.isNaN(totalOf(item, [entry]))}
              inputMode="decimal"
              enterKeyHint="next"
              autoComplete="off"
              value={entry.text}
              onChange={(event) => set(position, { text: event.target.value })}
            />
            <StepButton
              entry={entry}
              direction={1}
              label={`Plus de ${item.name}${nth(position)}`}
              onStep={(text) => set(position, { text })}
            />
          </div>
          <select
            aria-label={`Unité pour ${item.name}${nth(position)}`}
            value={entry.measure}
            onChange={(event) => set(position, { measure: event.target.value })}
          >
            {item.packagings.map(({ id, label, baseQuantity }) => (
              <option key={id} value={id}>
                {label} ({formatQuantity(baseQuantity, item.baseUnit)})
              </option>
            ))}
            {unitsFor(item.baseUnit).map(([code]) => (
              <option key={code} value={code}>
                {formatUnit(code)}
              </option>
            ))}
          </select>
        </div>
      ))}
      {entries.at(-1)?.text.trim() && (
        <button
          type="button"
          className="link"
          aria-label={`Ajouter une quantité de ${item.name}`}
          onClick={() => onChange([...entries, { text: "", measure: item.baseUnit }])}
        >
          Ajouter une quantité
        </button>
      )}
    </li>
  );
}

interface StepButtonProps {
  entry: Entry;
  direction: 1 | -1;
  label: string;
  onStep: (text: string) => void;
}

function StepButton({ entry, direction, label, onStep }: StepButtonProps) {
  const next = stepped(entry, direction);
  return (
    <button
      type="button"
      aria-label={label}
      disabled={next === null}
      onClick={() => next !== null && onStep(next)}
    >
      {direction > 0 ? "+" : "−"}
    </button>
  );
}

const TYPING_PAUSE_MS = 250;
const SUGGESTIONS = 5;

/** Something found here that is usually kept elsewhere. */
function AddItem({ listed, onAdd }: { listed: Item[]; onAdd: (item: Item) => void }) {
  const { catalog } = useKitchen();
  const [search, setSearch] = useState("");
  const [wanted, setWanted] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setWanted(search.trim()), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const { data: found, error } = useLoad(
    useCallback(async () => {
      if (!wanted) return { items: [] };
      const query = { search: wanted, limit: SUGGESTIONS };
      return read(catalog.GET("/v1/items", { params: { query } }));
    }, [catalog, wanted]),
  );
  const shown = search.trim() ? (found?.items ?? []) : [];

  return (
    <search className="add">
      <input
        type="search"
        aria-label="Ajouter un article trouvé ici"
        placeholder="Un article en plus ?"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {error && <Notice>{error}</Notice>}
      {wanted && wanted === search.trim() && found?.items.length === 0 && (
        <p role="status">Aucun article ne porte ce nom.</p>
      )}
      <ul className="lines">
        {shown.map((item) => {
          const already = listed.some((it) => it.id === item.id);
          return (
            <li key={item.id}>
              <strong>{item.name}</strong>
              {already ? (
                <small>Déjà dans la liste</small>
              ) : (
                <button
                  type="button"
                  className="link"
                  aria-label={`Ajouter ${item.name}`}
                  onClick={() => {
                    onAdd(item);
                    setSearch("");
                  }}
                >
                  Ajouter
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </search>
  );
}
