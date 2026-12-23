"use client";

import { useParams } from "next/navigation";
import { useCallback } from "react";
import { CountResult } from "../../../../components/count-result.tsx";
import { useKitchen } from "../../../../components/kitchen.tsx";
import { Notice } from "../../../../components/ui.tsx";
import { read } from "../../../../lib/api.ts";
import { useLoad } from "../../../../lib/hooks.ts";

export default function CountPage() {
  const { id } = useParams<{ id: string }>();
  const { catalog } = useKitchen();
  const { data, error } = useLoad(
    useCallback(async () => {
      const [count, zones] = await Promise.all([
        read(catalog.GET("/v1/stock-counts/{countId}", { params: { path: { countId: id } } })),
        read(catalog.GET("/v1/storage-zones", { params: { query: { archived: true } } })),
      ]);
      return { count, zones };
    }, [catalog, id]),
  );
  if (error) return <Notice>{error}</Notice>;
  if (!data) return <p role="status">Chargement…</p>;
  const zone = data.zones.find((it) => it.id === data.count.zoneId);
  return (
    <>
      <title>Inventaire</title>
      <h1>{zone?.name ?? "Toute la cuisine"}</h1>
      <CountResult {...data} />
    </>
  );
}
