"use client";

import Link from "next/link";
import { useCallback } from "react";
import { Icon } from "../../../components/icon.tsx";
import { useKitchen } from "../../../components/kitchen.tsx";
import { RecentRises } from "../../../components/offers.tsx";
import { Notice } from "../../../components/ui.tsx";
import { read, type Supplier } from "../../../lib/api.ts";
import { useLoad } from "../../../lib/hooks.ts";
import { callLink, describeDelivery, whomToCall } from "../../../lib/suppliers.ts";

export default function SuppliersPage() {
  const { catalog, can } = useKitchen();
  const { data: suppliers, error } = useLoad(
    useCallback(
      () => read(catalog.GET("/v1/suppliers", { params: { query: { archived: true } } })),
      [catalog],
    ),
  );
  const active = suppliers?.filter((it) => !it.archived) ?? [];
  const archived = suppliers?.filter((it) => it.archived) ?? [];

  return (
    <>
      <title>Fournisseurs</title>
      <h1>Fournisseurs</h1>
      {can("order.prepare") && (
        <Link href="/commandes" className="button">
          Voir les commandes
        </Link>
      )}
      {can("supplier.manage") && (
        <Link href="/fournisseurs/nouveau" className="button quiet">
          Ajouter un fournisseur
        </Link>
      )}
      {error && <Notice>{error}</Notice>}
      {!suppliers && !error && <p role="status">Chargement…</p>}
      {suppliers && active.length === 0 && (
        <p>Aucun fournisseur pour l’instant. Commence par celui que tu appelles le plus.</p>
      )}
      <ul className="reach">
        {active.map((supplier) => (
          <Line key={supplier.id} supplier={supplier} />
        ))}
      </ul>
      <RecentRises />
      {archived.length > 0 && (
        <details>
          <summary>Fournisseurs archivés</summary>
          <ul className="reach">
            {archived.map((supplier) => (
              <Line key={supplier.id} supplier={supplier} />
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function Line({ supplier }: { supplier: Supplier }) {
  const contact = supplier.archived ? undefined : whomToCall(supplier);
  const delivery = describeDelivery(supplier.deliveryDays);
  return (
    <li>
      <Link href={`/fournisseurs/${supplier.id}`}>
        <strong>{supplier.name}</strong>
        {delivery && <small>{delivery}</small>}
      </Link>
      {contact?.phone && (
        <a
          href={callLink(contact.phone)}
          className="call"
          aria-label={`Appeler ${supplier.name} (${contact.name})`}
        >
          <Icon name="phone" />
        </a>
      )}
    </li>
  );
}
