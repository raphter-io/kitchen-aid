"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useState } from "react";
import { Icon } from "../../components/icon.tsx";
import { useKitchen } from "../../components/kitchen.tsx";
import { Notice, ZONE_TYPES, ZoneLink } from "../../components/ui.tsx";
import { read } from "../../lib/api.ts";
import { useLoad } from "../../lib/hooks.ts";
import { formatQuantity } from "../../lib/quantities.ts";

export default function DashboardPage() {
  const { establishment, canRead } = useKitchen();
  return (
    <>
      <title>Cuisine</title>
      <h1>Cuisine</h1>
      {canRead ? (
        <Dashboard />
      ) : (
        <p>
          {establishment
            ? "Ton rôle ne donne accès à rien pour l’instant. Demande au chef de le compléter."
            : "Tu ne travailles dans aucun restaurant aujourd’hui. Demande une invitation au chef."}
        </p>
      )}
    </>
  );
}

function Dashboard() {
  const router = useRouter();
  const { catalog, can } = useKitchen();
  const [search, setSearch] = useState("");
  const { data: zones, error } = useLoad(
    useCallback(() => read(catalog.GET("/v1/storage-zones")), [catalog]),
  );

  const find = (event: FormEvent) => {
    event.preventDefault();
    router.push(`/articles?recherche=${encodeURIComponent(search.trim())}`);
  };

  return (
    <>
      <search>
        <form onSubmit={find} className="find">
          <input
            type="search"
            aria-label="Chercher un article"
            placeholder="Chercher un article"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <button type="submit" aria-label="Chercher">
            <Icon name="search" />
          </button>
        </form>
      </search>
      {can("item.create") && (
        <Link href="/articles/nouveau" className="button">
          Ajouter un article
        </Link>
      )}
      {can("stock.view") && <LowStock />}
      <h2>Par zone</h2>
      {error && <Notice>{error}</Notice>}
      {zones?.length === 0 && (
        <p>
          Aucune zone pour l’instant.{" "}
          {can("zone.manage") && <Link href="/zones">Ajoute ta première chambre froide</Link>}
        </p>
      )}
      <ul className="shelf">
        {zones
          ?.filter((zone) => !zone.parentZoneId)
          .map((zone) => (
            <li key={zone.id}>
              <ZoneLink
                zone={zone}
                href={`/articles?zone=${zone.id}`}
                hint={ZONE_TYPES[zone.zoneType]}
              />
            </li>
          ))}
      </ul>
    </>
  );
}

/** Nothing to show means nothing to do: the section disappears. */
function LowStock() {
  const { catalog } = useKitchen();
  const { data, error } = useLoad(
    useCallback(
      () => read(catalog.GET("/v1/stock", { params: { query: { low: true } } })),
      [catalog],
    ),
  );
  if (error) return <Notice>{error}</Notice>;
  if (!data?.items.length) return null;
  return (
    <section aria-labelledby="low">
      <h2 id="low">Bientôt à court</h2>
      <ul className="rows">
        {data.items.map((item) => (
          <li key={item.itemId}>
            <Link href={`/articles/${item.itemId}`}>
              <strong>{item.name}</strong>
              <span className="low">{formatQuantity(item.quantity ?? 0, item.baseUnit)}</span>
              <small>Alerte sous {formatQuantity(item.minStock ?? 0, item.baseUnit)}</small>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
