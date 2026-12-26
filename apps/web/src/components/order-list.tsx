"use client";

import Link from "next/link";
import { useCallback } from "react";
import { type PurchaseOrder, read } from "../lib/api.ts";
import { useLoad } from "../lib/hooks.ts";
import { formatDeliveryDay } from "../lib/orders.ts";
import { formatAmount } from "../lib/prices.ts";
import { formatMoment } from "../lib/quantities.ts";
import { useKitchen } from "./kitchen.tsx";
import { Notice } from "./ui.tsx";

function describeWhen({ receivedAt, expectedOn, sentAt, createdAt }: PurchaseOrder): string {
  if (receivedAt) return `Reçue ${formatMoment(receivedAt)}`;
  if (expectedOn) return `Pour le ${formatDeliveryDay(expectedOn)}`;
  return sentAt ? `Commandée ${formatMoment(sentAt)}` : `Préparée ${formatMoment(createdAt)}`;
}

export function OrderList({ orders }: { orders: PurchaseOrder[] }) {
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
            <small>{describeWhen(order)}</small>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** What is on its way. Nothing to show means nothing to do: the section disappears. */
export function ExpectedDeliveries() {
  const { catalog } = useKitchen();
  const { data, error } = useLoad(
    useCallback(
      () => read(catalog.GET("/v1/purchase-orders", { params: { query: { status: "sent" } } })),
      [catalog],
    ),
  );
  if (error) return <Notice>{error}</Notice>;
  if (!data?.orders.length) return null;
  return (
    <section aria-labelledby="expected">
      <h2 id="expected">Livraisons attendues</h2>
      <OrderList orders={data.orders} />
    </section>
  );
}
