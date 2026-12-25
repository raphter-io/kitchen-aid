"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback } from "react";
import { CountForm } from "../../../../components/count-form.tsx";
import { useKitchen } from "../../../../components/kitchen.tsx";
import { Notice } from "../../../../components/ui.tsx";
import { ApiFailure, type CatalogApi, type Item, read } from "../../../../lib/api.ts";
import { draftName, loadDraft } from "../../../../lib/count.ts";
import { useLoad } from "../../../../lib/hooks.ts";

export default function NewCountPage() {
  const zoneId = useSearchParams().get("zone") ?? "";
  const { catalog, me } = useKitchen();
  const name = draftName(me.id, zoneId);
  const { data, error } = useLoad(
    useCallback(async () => {
      const [zones, categories, items] = await Promise.all([
        read(catalog.GET("/v1/storage-zones")),
        read(catalog.GET("/v1/categories")),
        itemsIn(catalog, zoneId),
      ]);
      const draft = loadDraft(name);
      // Items that are not usually here, added by hand before the page was closed.
      const missing = Object.keys(draft.entries).filter((id) => !items.some((it) => it.id === id));
      const added = await Promise.all(missing.map((id) => findItem(catalog, id)));
      return {
        zones,
        categories,
        draft,
        items: [...added.filter((item) => item !== undefined), ...items],
      };
    }, [catalog, zoneId, name]),
  );

  if (error) return <Notice>{error}</Notice>;
  if (!data) return <p role="status">Chargement…</p>;
  const zone = data.zones.find((it) => it.id === zoneId);
  if (!zone) {
    return (
      <>
        <Notice>Cette zone n’existe pas ou plus.</Notice>
        <Link href="/inventaires">Choisir une autre zone</Link>
      </>
    );
  }
  return (
    <CountForm
      key={zone.id}
      name={name}
      zone={zone}
      zones={data.zones}
      categories={data.categories}
      items={data.items}
      saved={data.draft}
    />
  );
}

async function itemsIn(catalog: CatalogApi, zoneId: string): Promise<Item[]> {
  const items: Item[] = [];
  let cursor: string | null = null;
  do {
    const query = { zoneId, limit: 200, ...(cursor && { cursor }) };
    const page: { items: Item[]; nextCursor: string | null } = await read(
      catalog.GET("/v1/items", { params: { query } }),
    );
    items.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  return items;
}

async function findItem(catalog: CatalogApi, itemId: string): Promise<Item | undefined> {
  try {
    const item = await read(catalog.GET("/v1/items/{itemId}", { params: { path: { itemId } } }));
    return item.archived ? undefined : item;
  } catch (failure) {
    if (failure instanceof ApiFailure && failure.code === "not_found") return undefined;
    throw failure;
  }
}
