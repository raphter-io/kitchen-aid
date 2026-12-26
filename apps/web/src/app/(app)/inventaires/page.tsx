"use client";

import Link from "next/link";
import { useCallback } from "react";
import { useKitchen } from "../../../components/kitchen.tsx";
import { Notice, ZoneLink } from "../../../components/ui.tsx";
import { read } from "../../../lib/api.ts";
import { useLoad } from "../../../lib/hooks.ts";
import { formatAmount } from "../../../lib/prices.ts";
import { formatMoment, nameOfActor } from "../../../lib/quantities.ts";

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
              <ZoneLink zone={zone} href={`/inventaires/nouveau?zone=${zone.id}`} />
            </li>
          ))}
      </ul>
      {seesStock && can("supplier.view") && <StockValue />}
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
                    {formatMoment(count.countedAt)}, {nameOfActor(count.actor)}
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

/** What the whole stock is worth now. Nothing to show until something in stock has a price. */
function StockValue() {
  const { catalog } = useKitchen();
  const { data, error } = useLoad(
    useCallback(() => read(catalog.GET("/v1/stock", { params: { query: {} } })), [catalog]),
  );
  if (error) return <Notice>{error}</Notice>;
  if (!data?.totalValue) return null;
  const unpriced = data.items.filter((it) => (it.quantity ?? 0) > 0 && it.unitCost === null).length;
  return (
    <section aria-labelledby="value">
      <h2 id="value">Valeur du stock</h2>
      <p className="left">
        <strong>{formatAmount(data.totalValue)}</strong> hors taxes
      </p>
      {unpriced > 0 && (
        <p>
          Sans compter {unpriced} article{unpriced > 1 && "s"} dont le prix n’est pas connu.
        </p>
      )}
    </section>
  );
}
