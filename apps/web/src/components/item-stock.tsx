"use client";

import { useSearchParams } from "next/navigation";
import { type FormEvent, useCallback, useState } from "react";
import { type Item, type MovementType, read, type StorageZone } from "../lib/api.ts";
import { toLine, unitsFor, usualMeasure } from "../lib/count.ts";
import { gaugeOf } from "../lib/gauge.ts";
import { useAction, useIdempotencyKey, useLoad } from "../lib/hooks.ts";
import { MOVEMENT_TYPES, MOVEMENTS, readMovementType } from "../lib/movements.ts";
import { formatAmount, formatUnitPrice, parsePrice } from "../lib/prices.ts";
import { formatMoment, formatQuantity, formatUnit, parseQuantity } from "../lib/quantities.ts";
import { useKitchen } from "./kitchen.tsx";
import { Field, Notice, Picture, Select, ZoneName } from "./ui.tsx";

/** What is left of an item and where, and what goes in and out between two counts. */
export function ItemStock({ item, zones }: { item: Item; zones: StorageZone[] }) {
  const { can } = useKitchen();
  if (can("stock.view")) return <Stock item={item} zones={zones} />;
  if (!can("stock_movement.create") || item.archived) return null;
  return (
    <section aria-labelledby="stock">
      <h2 id="stock">Stock</h2>
      <Movements item={item} zones={zones} onChange={async () => {}} />
    </section>
  );
}

function Stock({ item, zones }: { item: Item; zones: StorageZone[] }) {
  const { catalog, can } = useKitchen();
  const {
    data: stock,
    error,
    reload,
  } = useLoad(
    useCallback(
      () =>
        read(catalog.GET("/v1/items/{itemId}/stock", { params: { path: { itemId: item.id } } })),
      [catalog, item.id],
    ),
  );
  const known = stock && stock.places.length > 0;
  const gauge = known ? gaugeOf(stock.quantity, item) : null;
  const low = known && item.minStock !== null && stock.quantity < item.minStock;

  return (
    <section aria-labelledby="stock">
      <h2 id="stock">Stock</h2>
      {error && <Notice>{error}</Notice>}
      {!stock && !error && <p role="status">Chargement…</p>}
      {stock && !known && <p>Pas encore compté : le premier inventaire le dira.</p>}
      {known && (
        <>
          <p className="left">
            <strong>{formatQuantity(stock.quantity, item.baseUnit)}</strong>
            {low && item.minStock !== null && (
              <span className="low">
                Sous l’alerte de {formatQuantity(item.minStock, item.baseUnit)}
              </span>
            )}
          </p>
          {gauge !== null && (
            <svg
              className={low ? "gauge low" : "gauge"}
              viewBox="0 0 100 1"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <rect width={gauge * 100} height="1" />
            </svg>
          )}
          {stock.unitCost !== null && stock.value !== null && (
            <p>
              Vaut {formatAmount(stock.value)} HT, à{" "}
              {formatUnitPrice(stock.unitCost, item.baseUnit)}.
            </p>
          )}
          {stock.quantity < 0 && (
            <p>Plus de sorties que d’entrées : une livraison n’a sans doute pas été notée.</p>
          )}
          <p>
            {stock.lastCountedAt
              ? `Dernier inventaire ${formatMoment(stock.lastCountedAt)}.`
              : "Jamais compté : calculé d’après les entrées et les sorties."}
          </p>
          <ul className="lines">
            {stock.places
              .filter((place) => place.quantity !== 0)
              .map((place) => {
                const zone = zones.find((it) => it.id === place.zoneId);
                return (
                  <li key={place.zoneId}>
                    {zone ? (
                      <ZoneName type={zone.zoneType}>{zone.name}</ZoneName>
                    ) : (
                      <span>Endroit non précisé</span>
                    )}
                    <strong>{formatQuantity(place.quantity, item.baseUnit)}</strong>
                  </li>
                );
              })}
          </ul>
        </>
      )}
      {can("stock_movement.create") && !item.archived && (
        <Movements item={item} zones={zones} onChange={reload} />
      )}
    </section>
  );
}

interface MovementsProps {
  item: Item;
  zones: StorageZone[];
  onChange: () => Promise<void>;
}

function Movements({ item, zones, onChange }: MovementsProps) {
  const { catalog, can } = useKitchen();
  const { busy, error, setError, run } = useAction();
  const key = useIdempotencyKey();
  const asked = readMovementType(useSearchParams().get("noter"));
  const [open, setOpen] = useState(asked);
  const [last, setLast] = useState<{ id: string; type: MovementType; text: string }>();

  const record = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const quantity = parseQuantity(String(form.get("quantity")));
    if (!quantity) {
      setError("Indique une quantité, comme 2,5.");
      return;
    }
    const type = String(form.get("type")) as MovementType;
    const totalPrice = parsePrice(String(form.get("totalPrice") ?? ""));
    if (Number.isNaN(totalPrice)) {
      setError("Le prix payé n’est pas lisible. Écris-le comme 12,50, ou laisse vide.");
      return;
    }
    const zoneId = String(form.get("zoneId"));
    void run(async () => {
      const line = {
        ...toLine(item, quantity, String(form.get("measure"))),
        ...(zoneId && { zoneId }),
        ...(totalPrice !== null && { totalPrice }),
      };
      const { movements } = await read(
        catalog.POST("/v1/stock-movements", {
          params: { header: { "Idempotency-Key": key.get() } },
          body: { type, lines: [line] },
        }),
      );
      key.renew();
      setOpen(undefined);
      const [saved] = movements;
      if (saved) {
        const text = formatQuantity(Math.abs(saved.quantity), item.baseUnit);
        setLast({ id: saved.id, type, text });
      }
      await onChange();
    });
  };

  const cancel = (movementId: string) =>
    run(async () => {
      await read(
        catalog.POST("/v1/stock-movements/{movementId}/cancel", {
          params: { path: { movementId } },
        }),
      );
      setLast(undefined);
      await onChange();
    });

  if (!open) {
    return (
      <>
        {last && (
          <p className="done" role="status">
            {MOVEMENTS[last.type].done} : {last.text}.{" "}
            <button type="button" className="link" disabled={busy} onClick={() => cancel(last.id)}>
              Annuler
            </button>
          </p>
        )}
        {error && <Notice>{error}</Notice>}
        <h3>Noter un mouvement</h3>
        <div className="shortcuts">
          {MOVEMENT_TYPES.map((type) => (
            <button key={type} type="button" onClick={() => setOpen(type)}>
              <Picture name={type} />
              {MOVEMENTS[type].label}
            </button>
          ))}
        </div>
      </>
    );
  }

  const kept = zones.filter((zone) => !zone.archived && item.zoneIds.includes(zone.id));
  const others = zones.filter((zone) => !zone.archived && !item.zoneIds.includes(zone.id));
  return (
    // Another quantity is another request: a refused one must not block it.
    <form method="post" onSubmit={record} onChange={key.renew}>
      <fieldset className="choices">
        <legend>Que s’est-il passé ?</legend>
        {MOVEMENT_TYPES.map((type) => (
          <label key={type}>
            <input
              type="radio"
              name="type"
              value={type}
              checked={type === open}
              onChange={() => setOpen(type)}
            />
            {MOVEMENTS[type].label}
          </label>
        ))}
      </fieldset>
      <div className="pair">
        <Field
          label="Quantité"
          name="quantity"
          inputMode="decimal"
          autoComplete="off"
          required
          autoFocus
        />
        <Select label="Unité" name="measure" defaultValue={usualMeasure(item)}>
          {item.packagings.map(({ id, label, baseQuantity }) => (
            <option key={id} value={id}>
              {label} ({formatQuantity(baseQuantity, item.baseUnit)})
            </option>
          ))}
          {unitsFor(item.baseUnit).map(([code]) => (
            <option key={code} value={code}>
              {formatUnit(code)}
            </option>
          ))}
        </Select>
      </div>
      <Select label="Où" name="zoneId" defaultValue={kept.length === 1 ? kept[0]?.id : ""}>
        {kept.length !== 1 && <option value="">Je ne sais pas</option>}
        {[...kept, ...others].map((zone) => (
          <option key={zone.id} value={zone.id}>
            {zone.name}
          </option>
        ))}
      </Select>
      {open === "receipt" && can("supplier.view") && (
        <Field
          label="Prix payé pour le tout, HT (€)"
          hint="Facultatif. Si tu laisses vide, c’est le prix du fournisseur qui compte."
          name="totalPrice"
          inputMode="decimal"
          autoComplete="off"
        />
      )}
      {error && <Notice>{error}</Notice>}
      <div className="actions">
        <button type="submit" className="button" disabled={busy}>
          Noter
        </button>
        <button type="button" className="button quiet" onClick={() => setOpen(undefined)}>
          Fermer
        </button>
      </div>
    </form>
  );
}
