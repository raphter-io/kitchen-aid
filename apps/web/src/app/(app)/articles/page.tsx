"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useKitchen } from "../../../components/kitchen.tsx";
import { ItemPicture, Notice, Select, ZoneName } from "../../../components/ui.tsx";
import { type Item, read } from "../../../lib/api.ts";
import { useAction, useLoad } from "../../../lib/hooks.ts";
import { MOVEMENTS, readMovementType } from "../../../lib/movements.ts";
import { formatQuantity, formatUnit } from "../../../lib/quantities.ts";

const TYPING_PAUSE_MS = 250;
/** How many items the API takes at once. */
const STOCK_BATCH = 100;

export default function ItemsPage() {
  const router = useRouter();
  const params = useSearchParams();
  const { catalog, can } = useKitchen();
  // The address holds the filters: going back from an item finds the same list.
  const search = params.get("recherche") ?? "";
  const zoneId = params.get("zone") ?? "";
  const categoryId = params.get("categorie") ?? "";
  const archived = params.get("archives") === "1";
  // Coming from a shortcut: the next step is to say which item it is about.
  const movement = readMovementType(params.get("noter"));
  // Coming from a supplier: the next step is to say which item it sells.
  const soldBy = params.get("vendu-par");
  const choosing = Boolean(movement ?? soldBy);
  const title = movement
    ? MOVEMENTS[movement].question
    : soldBy
      ? "Quel article vend-il ?"
      : "Articles";
  const [typed, setTyped] = useState(search);
  const more = useAction();
  const seesStock = can("stock.view");

  const filter = useCallback(
    (name: string, value: string) => {
      const next = new URLSearchParams(params);
      if (value) next.set(name, value);
      else next.delete(name);
      router.replace(`/articles?${next}`, { scroll: false });
    },
    [params, router],
  );

  useEffect(() => {
    if (typed.trim() === search) return;
    const timer = setTimeout(() => filter("recherche", typed.trim()), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [typed, search, filter]);

  const { data: lists } = useLoad(
    useCallback(async () => {
      const [zones, categories] = await Promise.all([
        read(catalog.GET("/v1/storage-zones")),
        read(catalog.GET("/v1/categories")),
      ]);
      return { zones, categories };
    }, [catalog]),
  );

  const load = useCallback(
    (cursor?: string) =>
      read(
        catalog.GET("/v1/items", {
          params: {
            query: {
              archived,
              ...(search && { search }),
              ...(zoneId && { zoneId }),
              ...(categoryId && { categoryId }),
              ...(cursor && { cursor }),
            },
          },
        }),
      ),
    [catalog, archived, search, zoneId, categoryId],
  );
  const { data: page, error, setData } = useLoad(useCallback(() => load(), [load]));

  // Comes after the list, which does not wait for it.
  const shown = page?.items;
  const { data: stock } = useLoad(
    useCallback(async () => {
      if (!seesStock || !shown?.length) return new Map<string, number | null>();
      const batches = [];
      for (let start = 0; start < shown.length; start += STOCK_BATCH) {
        const itemId = shown.slice(start, start + STOCK_BATCH).map((item) => item.id);
        batches.push(read(catalog.GET("/v1/stock", { params: { query: { itemId } } })));
      }
      const answers = await Promise.all(batches);
      return new Map(
        answers.flatMap(({ items }) => items.map((it) => [it.itemId, it.quantity] as const)),
      );
    }, [catalog, seesStock, shown]),
  );
  const leftOf = (item: Item) => {
    const quantity = stock?.get(item.id);
    return quantity == null ? formatUnit(item.baseUnit) : formatQuantity(quantity, item.baseUnit);
  };

  const loadMore = (cursor: string) =>
    more.run(async () => {
      const next = await load(cursor);
      setData((before) => before && { ...next, items: [...before.items, ...next.items] });
    });

  const filtered = search || zoneId || categoryId || archived;

  return (
    <>
      <title>{title}</title>
      <h1>{archived ? "Articles archivés" : title}</h1>
      {can("item.create") && !archived && !choosing && (
        <Link href="/articles/nouveau" className="button">
          Ajouter un article
        </Link>
      )}
      <search className="filters">
        <input
          type="search"
          aria-label="Chercher un article"
          placeholder="Nom ou autre nom"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
        <Select
          label="Zone"
          value={zoneId}
          onChange={(event) => filter("zone", event.target.value)}
        >
          <option value="">Toutes</option>
          {lists?.zones.map((zone) => (
            <option key={zone.id} value={zone.id}>
              {zone.name}
            </option>
          ))}
        </Select>
        <Select
          label="Catégorie"
          value={categoryId}
          onChange={(event) => filter("categorie", event.target.value)}
        >
          <option value="">Toutes</option>
          {lists?.categories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </Select>
      </search>

      {error && <Notice>{error}</Notice>}
      {!page && !error && <p role="status">Chargement…</p>}
      {page?.items.length === 0 && (
        <p role="status">
          {filtered
            ? "Aucun article ne correspond. Essaie un autre mot ou enlève un filtre."
            : "Aucun article pour l’instant. Commence par ceux que tu utilises tous les jours."}
        </p>
      )}
      <ul className="rows">
        {page?.items.map((item) => (
          <li key={item.id}>
            <Link
              href={
                soldBy
                  ? `/produits/nouveau?article=${item.id}&fournisseur=${soldBy}`
                  : `/articles/${item.id}${movement ? `?noter=${movement}` : ""}`
              }
            >
              <ItemPicture item={item} zones={lists?.zones} categories={lists?.categories} />
              <strong>{item.name}</strong>
              <span className="places">
                {lists?.zones
                  .filter((zone) => item.zoneIds.includes(zone.id))
                  .map((zone) => (
                    <ZoneName key={zone.id} type={zone.zoneType}>
                      {zone.name}
                    </ZoneName>
                  ))}
              </span>
              <span className="aside">{leftOf(item)}</span>
            </Link>
          </li>
        ))}
      </ul>
      {more.error && <Notice>{more.error}</Notice>}
      {page?.nextCursor && (
        <button
          type="button"
          className="button quiet"
          disabled={more.busy}
          onClick={() => page.nextCursor && loadMore(page.nextCursor)}
        >
          Voir la suite
        </button>
      )}
      {!choosing && (
        <button
          type="button"
          className="link"
          onClick={() => filter("archives", archived ? "" : "1")}
        >
          {archived ? "Revenir aux articles" : "Voir les articles archivés"}
        </button>
      )}
    </>
  );
}
