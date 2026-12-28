"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useState } from "react";
import { Icon } from "../../components/icon.tsx";
import { useKitchen } from "../../components/kitchen.tsx";
import { ExpectedDeliveries } from "../../components/order-list.tsx";
import { ItemPicture, Notice, Picture, ZONE_TYPES, ZoneLink } from "../../components/ui.tsx";
import { read } from "../../lib/api.ts";
import { useLoad } from "../../lib/hooks.ts";
import { MOVEMENT_TYPES, MOVEMENTS } from "../../lib/movements.ts";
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
      <nav className="shortcuts" aria-label="Raccourcis">
        {can("stock_count.submit") && (
          <Link href="/inventaires">
            <Picture name="count" />
            Compter
          </Link>
        )}
        {can("stock_movement.create") &&
          MOVEMENT_TYPES.map((type) => (
            <Link key={type} href={`/articles?noter=${type}`}>
              <Picture name={type} />
              {MOVEMENTS[type].label}
            </Link>
          ))}
      </nav>
      {can("stock_movement.create") && can("recipe.view") && (
        <Link href="/recettes?faire=1" className="button">
          Je fais une recette
        </Link>
      )}
      {can("stock_movement.create") && <ExpectedDeliveries />}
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
      {can("recipe.view") && zones && zones.length > 0 && (
        <Link href="/zones" className="button quiet">
          {can("zone.manage") ? "Gérer les zones" : "Voir les zones"}
        </Link>
      )}
      {can("stock_movement.view") && (
        <Link href="/journal" className="button quiet">
          Voir le journal
        </Link>
      )}
    </>
  );
}

/** Nothing to show means nothing to do: the section disappears. */
function LowStock() {
  const { catalog, can } = useKitchen();
  const { data, error } = useLoad(
    useCallback(async () => {
      const [{ items }, zones, categories] = await Promise.all([
        read(catalog.GET("/v1/stock", { params: { query: { low: true } } })),
        read(catalog.GET("/v1/storage-zones")),
        read(catalog.GET("/v1/categories")),
      ]);
      return { items, zones, categories };
    }, [catalog]),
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
              <ItemPicture item={item} zones={data.zones} categories={data.categories} />
              <strong>{item.name}</strong>
              <span className="low">{formatQuantity(item.quantity ?? 0, item.baseUnit)}</span>
              <small>Alerte sous {formatQuantity(item.minStock ?? 0, item.baseUnit)}</small>
            </Link>
          </li>
        ))}
      </ul>
      {can("order.prepare") && (
        <Link href="/commandes" className="button">
          Préparer les commandes
        </Link>
      )}
    </section>
  );
}
