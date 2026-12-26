"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useState } from "react";
import { Icon } from "../../../../components/icon.tsx";
import { useKitchen } from "../../../../components/kitchen.tsx";
import { SupplierProducts } from "../../../../components/offers.tsx";
import { SupplierForm } from "../../../../components/supplier-form.tsx";
import { Notice } from "../../../../components/ui.tsx";
import { read, type Supplier } from "../../../../lib/api.ts";
import { useAction, useLoad } from "../../../../lib/hooks.ts";
import { callLink, describeDelivery } from "../../../../lib/suppliers.ts";

export default function SupplierPage() {
  const { id } = useParams<{ id: string }>();
  const { catalog, can } = useKitchen();
  const [editing, setEditing] = useState(false);
  const { busy, error: actionError, run } = useAction();
  const params = { path: { supplierId: id } };
  const {
    data: supplier,
    error,
    reload,
    setData,
  } = useLoad(
    useCallback(
      () =>
        read(catalog.GET("/v1/suppliers/{supplierId}", { params: { path: { supplierId: id } } })),
      [catalog, id],
    ),
  );

  if (error) return <Notice>{error}</Notice>;
  if (!supplier) return <p role="status">Chargement…</p>;

  if (editing) {
    return (
      <>
        <title>{`Modifier ${supplier.name}`}</title>
        <h1>Modifier {supplier.name}</h1>
        <SupplierForm
          supplier={supplier}
          cancel={() => {
            setEditing(false);
            void reload();
          }}
          save={async (fields) => {
            const body = { ...fields, version: supplier.version };
            setData(await read(catalog.PATCH("/v1/suppliers/{supplierId}", { params, body })));
            setEditing(false);
          }}
        />
      </>
    );
  }

  const toggleArchive = () =>
    run(async () => {
      const request = { params, body: { version: supplier.version } };
      setData(
        await read(
          supplier.archived
            ? catalog.POST("/v1/suppliers/{supplierId}/restore", request)
            : catalog.POST("/v1/suppliers/{supplierId}/archive", request),
        ),
      );
    });

  const delivery = describeDelivery(supplier.deliveryDays);
  return (
    <>
      <title>{supplier.name}</title>
      <h1>{supplier.name}</h1>
      {supplier.archived && <p role="status">Archivé : il n’apparaît plus dans la liste.</p>}
      {delivery && <p>{delivery}</p>}
      {supplier.note && <p>{supplier.note}</p>}
      {can("order.prepare") && !supplier.archived && (
        <Link href={`/commandes/nouveau?fournisseur=${supplier.id}`} className="button">
          Préparer une commande
        </Link>
      )}
      {supplier.websiteUrl && (
        <a href={supplier.websiteUrl} target="_blank" rel="noreferrer" className="button quiet">
          {supplier.takesOrdersOnline ? "Commander sur le site" : "Ouvrir le site"}
        </a>
      )}
      <h2>Contacts</h2>
      {supplier.contacts.length === 0 && <p>Aucun contact pour l’instant.</p>}
      {supplier.contacts.map((contact) => (
        <ContactCard key={contact.id} contact={contact} />
      ))}
      <SupplierProducts supplierId={supplier.id} open={!supplier.archived} />
      {actionError && <Notice>{actionError}</Notice>}
      {can("supplier.manage") && (
        <div className="actions">
          {!supplier.archived && (
            <button type="button" className="button quiet" onClick={() => setEditing(true)}>
              Modifier
            </button>
          )}
          <button type="button" className="button quiet" disabled={busy} onClick={toggleArchive}>
            {supplier.archived ? "Restaurer" : "Archiver"}
          </button>
        </div>
      )}
    </>
  );
}

const ORDERS = { phone: "par téléphone", email: "par e-mail" } as const;

function ContactCard({ contact }: { contact: Supplier["contacts"][number] }) {
  const { name, role, phone, email, takesOrdersBy, note } = contact;
  return (
    <section className="card" aria-label={name}>
      <div>
        <h3>{name}</h3>
        {role && <small>{role}</small>}
      </div>
      {takesOrdersBy.length > 0 && (
        <p>Prend les commandes {takesOrdersBy.map((means) => ORDERS[means]).join(" et ")}</p>
      )}
      {note && <p>{note}</p>}
      {phone && (
        <a href={callLink(phone)} className="button" aria-label={`Appeler ${name} au ${phone}`}>
          <Icon name="phone" />
          {phone}
        </a>
      )}
      {email && (
        <a
          href={`mailto:${encodeURIComponent(email).replaceAll("%40", "@")}`}
          className="button quiet"
          aria-label={`Écrire à ${name}, ${email}`}
        >
          <Icon name="mail" />
          <span>{email}</span>
        </a>
      )}
    </section>
  );
}
