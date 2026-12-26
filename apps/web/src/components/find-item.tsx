"use client";

import { type ReactNode, useCallback, useEffect, useState } from "react";
import { type Item, read } from "../lib/api.ts";
import { useLoad } from "../lib/hooks.ts";
import { useKitchen } from "./kitchen.tsx";
import { Notice } from "./ui.tsx";

const TYPING_PAUSE_MS = 250;
const SUGGESTIONS = 5;

interface Props {
  label: string;
  placeholder: string;
  /** Ids of the items that are already there. */
  listed: string[];
  onAdd: (item: Item) => void;
  /** What to offer when nothing has the name that was typed. */
  missing?: (name: string, clear: () => void) => ReactNode;
}

/** Looks an item up by any of its names, to add it to a list. */
export function FindItem({ label, placeholder, listed, onAdd, missing }: Props) {
  const { catalog } = useKitchen();
  const [search, setSearch] = useState("");
  const [wanted, setWanted] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setWanted(search.trim()), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const { data: found, error } = useLoad(
    useCallback(async () => {
      if (!wanted) return { wanted, items: [] };
      const query = { search: wanted, limit: SUGGESTIONS };
      const { items } = await read(catalog.GET("/v1/items", { params: { query } }));
      return { wanted, items };
    }, [catalog, wanted]),
  );
  const typed = search.trim();
  const shown = typed ? (found?.items ?? []) : [];

  return (
    <search className="add">
      <input
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        // Inside a form, the search must not send it.
        onKeyDown={(event) => event.key === "Enter" && event.preventDefault()}
      />
      {error && <Notice>{error}</Notice>}
      {typed && found?.wanted === typed && found.items.length === 0 && (
        <>
          <p role="status">Aucun article ne porte ce nom.</p>
          {missing?.(typed, () => setSearch(""))}
        </>
      )}
      <ul className="lines">
        {shown.map((item) => (
          <li key={item.id}>
            <strong>{item.name}</strong>
            {listed.includes(item.id) ? (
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
        ))}
      </ul>
    </search>
  );
}
