"use client";

import Link from "next/link";
import { useCallback } from "react";
import { useKitchen } from "../../../components/kitchen.tsx";
import { Notice, Tape } from "../../../components/ui.tsx";
import { read } from "../../../lib/api.ts";
import { useLoad } from "../../../lib/hooks.ts";
import { formatMoment } from "../../../lib/quantities.ts";

const RECENT = 10;

export default function CountsPage() {
  const { catalog, can } = useKitchen();
  const seesStock = can("stock.view");
  const { data, error } = useLoad(
    useCallback(async () => {
      const [zones, page] = await Promise.all([
        read(catalog.GET("/v1/storage-zones", { params: { query: { archived: true } } })),
        seesStock
          ? read(catalog.GET("/v1/stock-counts", { params: { query: { limit: RECENT } } }))
          : undefined,
      ]);
      return { zones, counts: page?.counts ?? [] };
    }, [catalog, seesStock]),
  );
  const active = data?.zones.filter((zone) => !zone.archived) ?? [];
  const nameOf = (zoneId: string | null) =>
    data?.zones.find((zone) => zone.id === zoneId)?.name ?? "Toute la cuisine";

  return (
    <>
      <title>Inventaire</title>
      <h1>Inventaire</h1>
      {error && <Notice>{error}</Notice>}
      {!data && !error && <p role="status">Chargement…</p>}
      {data && active.length === 0 && (
        <p>
          Aucune zone pour l’instant.{" "}
          {can("zone.manage") && <Link href="/zones">Ajoute ta première chambre froide</Link>}
        </p>
      )}
      {active.length > 0 && <p>Choisis où tu es. Compter une zone compte aussi ses sous-zones.</p>}
      <ul className="shelf">
        {active
          .filter((zone) => !zone.parentZoneId)
          .flatMap((zone) => [zone, ...active.filter((it) => it.parentZoneId === zone.id)])
          .map((zone) => (
            <li key={zone.id} className={zone.parentZoneId ? "inner" : undefined}>
              <Link href={`/inventaires/nouveau?zone=${zone.id}`}>
                <Tape type={zone.zoneType}>{zone.name}</Tape>
              </Link>
            </li>
          ))}
      </ul>
      {data && data.counts.length > 0 && (
        <>
          <h2>Derniers inventaires</h2>
          <ul className="rows">
            {data.counts.map((count) => (
              <li key={count.id}>
                <Link href={`/inventaires/${count.id}`}>
                  <strong>{nameOf(count.zoneId)}</strong>
                  <span className="aside">
                    {count.itemCount} article{count.itemCount > 1 && "s"}
                  </span>
                  <small>
                    {formatMoment(count.countedAt)}
                    {count.actor.name && `, ${count.actor.name}`}
                  </small>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
