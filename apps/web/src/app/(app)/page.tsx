"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useState } from "react";
import { useKitchen } from "../../components/kitchen.tsx";
import { Notice, Tape, ZONE_TYPES } from "../../components/ui.tsx";
import { read } from "../../lib/api.ts";
import { useLoad } from "../../lib/hooks.ts";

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
          <button type="submit" className="button">
            Chercher
          </button>
        </form>
      </search>
      {can("item.create") && (
        <Link href="/articles/nouveau" className="button">
          Ajouter un article
        </Link>
      )}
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
              <Link href={`/articles?zone=${zone.id}`}>
                <Tape type={zone.zoneType}>{zone.name}</Tape>
                <span>{ZONE_TYPES[zone.zoneType]}</span>
              </Link>
            </li>
          ))}
      </ul>
    </>
  );
}
