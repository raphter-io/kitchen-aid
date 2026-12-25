import type { Item, SpokenQuantity } from "./api.ts";
import { editQuantity, parseQuantity } from "./quantities.ts";

/** One field of the count screen. `measure` is the id of a packaging or the code of a unit. */
export interface Entry {
  text: string;
  measure: string;
}

/** A count in progress. An item without any quantity typed is not part of it. */
export interface Draft {
  key: string;
  /** Time of the last change: when the goods were in front of the person. */
  countedAt: string | null;
  entries: Record<string, Entry[]>;
}

export type Countable = Pick<Item, "id" | "baseUnit" | "packagings">;

/** Units of the same kind as a base unit, each with its size in that unit. */
const MEASURES: Readonly<Record<string, readonly (readonly [string, number])[]>> = {
  g: [
    ["g", 1],
    ["kg", 1000],
  ],
  kg: [
    ["kg", 1],
    ["g", 0.001],
  ],
  ml: [
    ["ml", 1],
    ["cl", 10],
    ["l", 1000],
  ],
  cl: [
    ["cl", 1],
    ["ml", 0.1],
    ["l", 100],
  ],
  l: [
    ["l", 1],
    ["cl", 0.01],
    ["ml", 0.001],
  ],
};

export const unitsFor = (baseUnit: string) => MEASURES[baseUnit] ?? [[baseUnit, 1] as const];

/** What the kitchen counts the item in, unless it says otherwise. */
export const usualMeasure = ({ baseUnit, packagings }: Countable) =>
  packagings.find((it) => it.isCountDefault)?.id ?? baseUnit;

function sizeOf({ baseUnit, packagings }: Countable, measure: string): number | undefined {
  const packaging = packagings.find((it) => it.id === measure);
  return packaging?.baseQuantity ?? unitsFor(baseUnit).find(([code]) => code === measure)?.[1];
}

/** Total in the base unit. `null` if nothing was typed, `NaN` if something cannot be read. */
export function totalOf(item: Countable, entries: Entry[]): number | null {
  let total: number | null = null;
  for (const { text, measure } of entries) {
    const quantity = parseQuantity(text);
    if (quantity !== null) total = (total ?? 0) + quantity * (sizeOf(item, measure) ?? Number.NaN);
  }
  return total === null ? null : Math.round(total * 1000) / 1000;
}

/** Small units go by larger steps: nobody adds butter one gram at a time. */
const STEPS: Readonly<Record<string, number>> = { g: 100, ml: 100, cl: 10 };

/**
 * What the − and + buttons type. `null` when they cannot: nothing can be taken from an empty
 * field, which means « not counted » and not zero.
 */
export function stepped({ text, measure }: Entry, direction: 1 | -1): string | null {
  const quantity = parseQuantity(text);
  if (Number.isNaN(quantity) || (direction < 0 && !quantity)) return null;
  const next = (quantity ?? 0) + direction * (STEPS[measure] ?? 1);
  return editQuantity(Math.max(0, Math.round(next * 1000) / 1000));
}

/** A quantity in the words of the person: the API converts. */
export const toLine = (item: Countable, quantity: number, measure: string): SpokenQuantity => ({
  itemId: item.id,
  quantity,
  ...(item.packagings.some((it) => it.id === measure)
    ? { packagingId: measure }
    : { unit: measure }),
});

export function toLines(items: Countable[], entries: Draft["entries"]): SpokenQuantity[] {
  return items.flatMap((item) =>
    (entries[item.id] ?? []).flatMap(({ text, measure }) => {
      const quantity = parseQuantity(text);
      return quantity === null ? [] : [toLine(item, quantity, measure)];
    }),
  );
}

export const newDraft = (): Draft => ({ key: crypto.randomUUID(), countedAt: null, entries: {} });

/** A changed count is another request: the key says so, or the API would refuse it. */
export const changeDraft = ({ entries }: Draft, itemId: string, changed: Entry[]): Draft => ({
  key: crypto.randomUUID(),
  countedAt: new Date().toISOString(),
  entries: { ...entries, [itemId]: changed },
});

/**
 * Drafts stay on the phone: it locks, the browser closes the page, the network drops.
 * One for each person and place.
 */
export const draftName = (userId: string, place: string) => `count:${userId}:${place}`;

export function loadDraft(name: string): Draft {
  try {
    const stored = localStorage.getItem(name);
    return stored ? (JSON.parse(stored) as Draft) : newDraft();
  } catch {
    return newDraft();
  }
}

export function saveDraft(name: string, draft: Draft): void {
  try {
    localStorage.setItem(name, JSON.stringify(draft));
  } catch {
    // Full or forbidden storage: the count goes on, without its safety net.
  }
}
