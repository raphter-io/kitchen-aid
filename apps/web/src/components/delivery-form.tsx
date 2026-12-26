"use client";

import { type FormEvent, useState } from "react";
import { type PurchaseOrder, read } from "../lib/api.ts";
import { useAction, useIdempotencyKey } from "../lib/hooks.ts";
import { missingFrom } from "../lib/orders.ts";
import { formatPrice, parsePrice } from "../lib/prices.ts";
import { editQuantity, parseQuantity } from "../lib/quantities.ts";
import { useKitchen } from "./kitchen.tsx";
import { Field, Notice } from "./ui.tsx";

interface Props {
  order: PurchaseOrder;
  onReceived: (order: PurchaseOrder) => void;
}

/** Checks the boxes against the order. Everything is filled in: only the surprises are typed. */
export function DeliveryForm({ order, onReceived }: Props) {
  const { catalog, can } = useKitchen();
  const { busy, error, setError, run } = useAction();
  const key = useIdempotencyKey();
  const expected = order.lines.filter((line) => missingFrom(line) > 0);
  const [arrived, setArrived] = useState<Record<string, string>>(() =>
    Object.fromEntries(expected.map((line) => [line.packagingId, editQuantity(missingFrom(line))])),
  );
  const quantityOf = (id: string) => parseQuantity(arrived[id] ?? "");
  const short = expected.some((line) => (quantityOf(line.packagingId) ?? 0) < missingFrom(line));
  const type = (id: string, text: string) => setArrived({ ...arrived, [id]: text });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const lines: { packagingId: string; quantity: number; price?: number }[] = [];
    for (const { packagingId, itemName, price: agreed } of expected) {
      const quantity = quantityOf(packagingId);
      if (quantity === null || Number.isNaN(quantity)) {
        setError(`Écris combien est arrivé de « ${itemName} ». Si rien n’est arrivé, écris 0.`);
        return;
      }
      const price = parsePrice(String(form.get(`${packagingId}-price`) ?? ""));
      if (Number.isNaN(price)) {
        setError(`Le prix de « ${itemName} » n’est pas lisible. Écris-le comme 12,50.`);
        return;
      }
      const changed = price !== null && price !== agreed;
      lines.push({ packagingId, quantity, ...(changed && { price }) });
    }
    const later = short && form.get("rest") === "later";
    if (later && lines.every((line) => line.quantity === 0)) {
      setError("Rien n’est arrivé : il n’y a rien à noter pour l’instant.");
      return;
    }
    void run(async () => {
      const received = await read(
        catalog.POST("/v1/purchase-orders/{orderId}/deliveries", {
          params: { path: { orderId: order.id }, header: { "Idempotency-Key": key.get() } },
          body: { version: order.version, complete: !later, lines },
        }),
      );
      key.renew();
      onReceived(received);
      scrollTo(0, 0);
    });
  };

  return (
    <section aria-labelledby="delivery">
      <h2 id="delivery">Vérifier la livraison</h2>
      <p>Corrige ce qui n’est pas comme prévu. Seul ce qui est arrivé entre en stock.</p>
      <form method="post" onSubmit={submit} onChange={key.renew}>
        <ul className="lines">
          {expected.map((line) => {
            const { packagingId: id, itemName, packagingLabel, price } = line;
            const quantity = quantityOf(id);
            const missing = missingFrom(line);
            const step = (by: number) => {
              key.renew();
              type(id, editQuantity(Math.max(0, (quantity ?? 0) + by)));
            };
            return (
              <li key={id} className="count" data-counted={quantity === missing}>
                <strong className="wide">{itemName}</strong>
                <span className="total">
                  {quantity === missing ? "Complet" : `Prévu : ${editQuantity(missing)}`}
                </span>
                <div className="measure">
                  <div className="stepper">
                    <button
                      type="button"
                      aria-label={`Moins de ${itemName}`}
                      disabled={!quantity}
                      onClick={() => step(-1)}
                    >
                      −
                    </button>
                    <input
                      aria-label={`Quantité arrivée de ${itemName}, ${packagingLabel}`}
                      aria-invalid={Number.isNaN(quantity)}
                      inputMode="decimal"
                      autoComplete="off"
                      value={arrived[id] ?? ""}
                      onChange={(event) => type(id, event.target.value)}
                    />
                    <button
                      type="button"
                      aria-label={`Plus de ${itemName}`}
                      disabled={Number.isNaN(quantity)}
                      onClick={() => step(1)}
                    >
                      +
                    </button>
                  </div>
                  <span className="sold">{packagingLabel}</span>
                </div>
                {can("supplier.manage") && (
                  <details className="price-change">
                    <summary>
                      {price === null
                        ? "Dire le prix"
                        : `Le prix a changé (prévu : ${formatPrice(price)})`}
                    </summary>
                    <Field
                      label={`Prix HT sur la facture, pour : ${packagingLabel} (€)`}
                      name={`${id}-price`}
                      inputMode="decimal"
                      autoComplete="off"
                    />
                  </details>
                )}
              </li>
            );
          })}
        </ul>
        {short && (
          <fieldset className="choices">
            <legend>Ce qui manque</legend>
            <label>
              <input type="radio" name="rest" value="never" defaultChecked />
              Ne viendra pas
            </label>
            <label>
              <input type="radio" name="rest" value="later" />
              Arrivera plus tard
            </label>
          </fieldset>
        )}
        {error && <Notice>{error}</Notice>}
        <button type="submit" className="button" disabled={busy}>
          Mettre en stock
        </button>
      </form>
    </section>
  );
}
