"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { useKitchen } from "../../../components/kitchen.tsx";
import { Notice } from "../../../components/ui.tsx";
import { type OrderNeed, type PurchaseOrder, read } from "../../../lib/api.ts";
import { useAction, useIdempotencyKey, useLoad } from "../../../lib/hooks.ts";
import { formatDeliveryDay, groupNeeds, type SupplierNeeds } from "../../../lib/orders.ts";
import { formatAmount } from "../../../lib/prices.ts";
import { editQuantity, formatMoment, formatQuantity } from "../../../lib/quantities.ts";

const RECENT = 20;

export default function OrdersPage() {
  const { catalog, can } = useKitchen();
  const prepares = can("order.prepare");
  const { data, error } = useLoad(
    useCallback(async () => {
      const list = (status: PurchaseOrder["status"], limit: number) =>
        read(catalog.GET("/v1/purchase-orders", { params: { query: { status, limit } } }));
      const [needs, drafts, sent] = await Promise.all([
        prepares ? read(catalog.GET("/v1/order-needs")) : { needs: [] },
        list("draft", 200),
        list("sent", RECENT),
      ]);
      return { ...groupNeeds(needs.needs), drafts: drafts.orders, sent: sent.orders };
    }, [catalog, prepares]),
  );

  return (
    <>
      <title>Commandes</title>
      <h1>Commandes</h1>
      {error && <Notice>{error}</Notice>}
      {!data && !error && <p role="status">Chargement…</p>}
      {data && prepares && (
        <>
          <h2>À commander</h2>
          {data.suppliers.length === 0 && data.unsold.length === 0 && (
            <p>Rien ne manque. Un article apparaît ici dès qu’il passe sous son alerte.</p>
          )}
          {data.suppliers.map((supplier) => (
            <NeedsCard key={supplier.id} supplier={supplier} />
          ))}
          {data.unsold.length > 0 && <Unsold needs={data.unsold} />}
        </>
      )}
      {data && data.drafts.length > 0 && (
        <>
          <h2>À envoyer</h2>
          <OrderList orders={data.drafts} />
        </>
      )}
      {data && data.sent.length > 0 && (
        <>
          <h2>Commandé</h2>
          <OrderList orders={data.sent} />
        </>
      )}
      {data && can("supplier.view") && prepares && (
        <p>
          Pour commander autre chose, ouvre{" "}
          <Link href="/fournisseurs">la fiche d’un fournisseur</Link>.
        </p>
      )}
    </>
  );
}

function NeedsCard({ supplier }: { supplier: SupplierNeeds }) {
  const router = useRouter();
  const { catalog } = useKitchen();
  const { busy, error, run } = useAction();
  const key = useIdempotencyKey();
  const prepare = () =>
    run(async () => {
      const lines = supplier.lines.map(({ packagingId, quantity }) => ({ packagingId, quantity }));
      const order = await read(
        catalog.POST("/v1/purchase-orders", {
          params: { header: { "Idempotency-Key": key.get() } },
          body: { supplierId: supplier.id, lines },
        }),
      );
      router.push(`/commandes/${order.id}`);
    });
  return (
    <section className="card" aria-label={supplier.name}>
      <h3>{supplier.name}</h3>
      <ul className="lines">
        {supplier.lines.map((line) => (
          <li key={line.packagingId}>
            <span>
              {line.itemName}
              <small>
                {editQuantity(line.quantity)} × {line.packagingLabel}
              </small>
            </span>
            {line.total !== null && <span>{formatAmount(line.total)}</span>}
          </li>
        ))}
      </ul>
      {error && <Notice>{error}</Notice>}
      <button type="button" className="button" disabled={busy} onClick={prepare}>
        Préparer la commande
      </button>
    </section>
  );
}

/** What runs low and that nobody sells yet. */
function Unsold({ needs }: { needs: OrderNeed[] }) {
  const { can } = useKitchen();
  return (
    <section className="card" aria-label="Sans fournisseur">
      <h3>Sans fournisseur</h3>
      <ul className="lines">
        {needs.map((need) => (
          <li key={need.itemId}>
            <span>
              {need.itemName}
              <small>Il en manque {formatQuantity(need.missing, need.baseUnit)}</small>
            </span>
            {can("supplier.manage") && (
              <Link
                href={`/produits/nouveau?article=${need.itemId}`}
                aria-label={`Dire qui vend ${need.itemName}`}
              >
                Qui le vend ?
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function OrderList({ orders }: { orders: PurchaseOrder[] }) {
  return (
    <ul className="rows">
      {orders.map((order) => (
        <li key={order.id}>
          <Link href={`/commandes/${order.id}`}>
            <strong>{order.supplierName}</strong>
            <span className="aside">
              {order.total === null
                ? `${order.lines.length} produit${order.lines.length > 1 ? "s" : ""}`
                : formatAmount(order.total)}
            </span>
            <small>
              {order.expectedOn
                ? `Pour le ${formatDeliveryDay(order.expectedOn)}`
                : `${order.sentAt ? "Commandé" : "Préparé"} ${formatMoment(order.sentAt ?? order.createdAt)}`}
            </small>
          </Link>
        </li>
      ))}
    </ul>
  );
}
