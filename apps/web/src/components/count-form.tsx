"use client";

import Link from "next/link";
import { type FormEvent, type KeyboardEvent, type ReactNode, useState } from "react";
import { type Category, type Item, read, type StockCount, type StorageZone } from "../lib/api.ts";
import {
  changeDraft,
  type Draft,
  type Entry,
  newDraft,
  saveDraft,
  toLines,
  totalOf,
  usualMeasure,
} from "../lib/count.ts";
import { useAction } from "../lib/hooks.ts";
import { formatMoment, formatQuantity } from "../lib/quantities.ts";
import { CountResult } from "./count-result.tsx";
import { FindItem } from "./find-item.tsx";
import { useKitchen } from "./kitchen.tsx";
import { Measure } from "./measure.tsx";
import { ItemPicture, Notice } from "./ui.tsx";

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
      <FindItem
        label="Ajouter un article trouvé ici"
        placeholder="Un article en plus ?"
        listed={items.map(({ id }) => id)}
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
              picture={<ItemPicture item={item} zones={zones} categories={categories} />}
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
  picture: ReactNode;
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
      {picture}
      <strong>{item.name}</strong>
      {total !== null && !plain && (
        <span className="total">
          {Number.isNaN(total) ? "Pas lisible" : formatQuantity(total, item.baseUnit)}
        </span>
      )}
      {entries.map((entry, position) => (
        <Measure
          // Quantities are only added at the end: their position identifies them.
          // biome-ignore lint/suspicious/noArrayIndexKey: see above
          key={position}
          item={item}
          entry={entry}
          name={`${item.name}${nth(position)}`}
          onChange={(change) => set(position, change)}
        />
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
