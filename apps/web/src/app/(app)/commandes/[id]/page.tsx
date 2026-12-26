"use client";

import { useParams } from "next/navigation";
import { useCallback, useState } from "react";
import { DeliveryForm } from "../../../../components/delivery-form.tsx";
import { useKitchen } from "../../../../components/kitchen.tsx";
import { OrderForm } from "../../../../components/order-form.tsx";
import { OrderSending } from "../../../../components/order-sending.tsx";
import { Notice } from "../../../../components/ui.tsx";
import { type PurchaseOrder, read } from "../../../../lib/api.ts";
import { useAction, useLoad } from "../../../../lib/hooks.ts";
import { CHANNELS, formatDeliveryDay } from "../../../../lib/orders.ts";
import { formatAmount } from "../../../../lib/prices.ts";
import { editQuantity, formatMoment, nameOfActor } from "../../../../lib/quantities.ts";

export default function OrderPage() {
  const { id } = useParams<{ id: string }>();
  const { catalog, can } = useKitchen();
  const { busy, error: actionError, run } = useAction();
  const [changed, setChanged] = useState(false);
  const [asking, setAsking] = useState(false);
  const params = { path: { orderId: id } };
  const {
    data: order,
    error,
    setData,
  } = useLoad(
    useCallback(
      () =>
        read(catalog.GET("/v1/purchase-orders/{orderId}", { params: { path: { orderId: id } } })),
      [catalog, id],
    ),
  );
  if (error) return <Notice>{error}</Notice>;
  if (!order) return <p role="status">Chargement…</p>;

  const draft = order.status === "draft";
  const untouched = order.status === "sent" && order.lines.every((line) => !line.received);
  const cancel = () =>
    run(async () => {
      const body = { version: order.version };
      setData(await read(catalog.POST("/v1/purchase-orders/{orderId}/cancel", { params, body })));
      setAsking(false);
    });

  return (
    <>
      <title>{`Commande ${order.supplierName}`}</title>
      <h1>{order.supplierName}</h1>
      <p role="status">{describeStatus(order)}</p>
      {draft && can("order.prepare") ? (
        <OrderForm
          // What was saved is what the form starts from again.
          key={order.version}
          supplierId={order.supplierId}
          lines={order.lines}
          expectedOn={order.expectedOn}
          note={order.note}
          submit="Enregistrer"
          onChange={() => setChanged(true)}
          save={async (fields) => {
            const body = { ...fields, version: order.version };
            setData(await read(catalog.PATCH("/v1/purchase-orders/{orderId}", { params, body })));
            setChanged(false);
          }}
        />
      ) : (
        <Summary order={order} />
      )}
      {draft &&
        can("order.send") &&
        (changed ? (
          <p>Enregistre tes changements pour passer la commande.</p>
        ) : (
          <OrderSending order={order} onSent={setData} />
        ))}
      {order.status === "sent" && can("stock_movement.create") && (
        // What already arrived is no longer expected: the form starts afresh.
        <DeliveryForm key={order.version} order={order} onReceived={setData} />
      )}
      {draft && !can("order.send") && <p>Quelqu’un qui valide les commandes doit l’envoyer.</p>}
      {actionError && <Notice>{actionError}</Notice>}
      {((draft && can("order.prepare")) || (untouched && can("order.send"))) &&
        (asking ? (
          <section className="card" aria-label="Annuler la commande">
            <p>
              {draft
                ? "Cette commande ne sera plus à envoyer."
                : "Préviens aussi le fournisseur : l’appli ne le fait pas."}
            </p>
            <div className="actions">
              <button type="button" className="button" disabled={busy} onClick={cancel}>
                Oui, annuler
              </button>
              <button type="button" className="button quiet" onClick={() => setAsking(false)}>
                Garder
              </button>
            </div>
          </section>
        ) : (
          <button type="button" className="link danger" onClick={() => setAsking(true)}>
            Annuler la commande
          </button>
        ))}
    </>
  );
}

function describeStatus(order: PurchaseOrder): string {
  const { status, actor, createdAt, sentAt, sentBy, sentThrough, receivedAt } = order;
  if (status === "cancelled") return "Annulée.";
  if (status === "draft") {
    return `Préparée ${formatMoment(createdAt)} par ${nameOfActor(actor)}. Pas encore envoyée.`;
  }
  const by = sentBy ? ` par ${nameOfActor(sentBy)}` : "";
  const through = sentThrough ? `, ${CHANNELS[sentThrough].done}` : "";
  if (status === "received" && receivedAt) return `Reçue ${formatMoment(receivedAt)}.`;
  return `Commandée ${formatMoment(sentAt ?? createdAt)}${by}${through}.`;
}

function Summary({ order }: { order: PurchaseOrder }) {
  return (
    <>
      {order.expectedOn && <p>Livraison souhaitée le {formatDeliveryDay(order.expectedOn)}.</p>}
      {order.note && <p>{order.note}</p>}
      <ul className="lines">
        {order.lines.map((line) => (
          <li key={line.packagingId}>
            <span>
              <strong>{line.itemName}</strong>
              <small>
                {editQuantity(line.quantity)} × {line.packagingLabel}
              </small>
              <Arrived line={line} complete={order.status === "received"} />
            </span>
            {line.total !== null && <span>{formatAmount(line.total)}</span>}
          </li>
        ))}
      </ul>
      {order.total !== null && (
        <p className="sum">
          Total <strong>{formatAmount(order.total)}</strong> HT
        </p>
      )}
    </>
  );
}

/** Says what did not come as ordered. When everything did, there is nothing to say. */
function Arrived({ line, complete }: { line: PurchaseOrder["lines"][number]; complete: boolean }) {
  const { quantity, received } = line;
  if (received === quantity || (!complete && received === 0)) return null;
  return (
    <small className={received < quantity ? "low" : undefined}>
      {received === 0
        ? "Pas arrivé"
        : `${editQuantity(received)} arrivé${received >= 2 ? "s" : ""}`}
    </small>
  );
}
