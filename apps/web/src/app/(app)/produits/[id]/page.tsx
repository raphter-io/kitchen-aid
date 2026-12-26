"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { type FormEvent, useCallback, useState } from "react";
import { useKitchen } from "../../../../components/kitchen.tsx";
import { UnitPrice } from "../../../../components/offers.tsx";
import { ProductForm } from "../../../../components/product-form.tsx";
import { Field, Notice, Select } from "../../../../components/ui.tsx";
import { read, type SupplierProduct } from "../../../../lib/api.ts";
import { useAction, useIdempotencyKey, useLoad } from "../../../../lib/hooks.ts";
import { dayFromNow, formatDay, formatPrice, parsePrice } from "../../../../lib/prices.ts";
import { formatQuantity, nameOfActor } from "../../../../lib/quantities.ts";

export default function ProductPage() {
  const { id } = useParams<{ id: string }>();
  const { catalog, can } = useKitchen();
  const [editing, setEditing] = useState(false);
  const { busy, error: actionError, run } = useAction();
  const params = { path: { productId: id } };

  const { data, error, reload } = useLoad(
    useCallback(async () => {
      const params = { path: { productId: id } };
      const [product, history] = await Promise.all([
        read(catalog.GET("/v1/supplier-products/{productId}", { params })),
        read(catalog.GET("/v1/supplier-products/{productId}/prices", { params })),
      ]);
      return { product, prices: history.prices };
    }, [catalog, id]),
  );

  if (error) return <Notice>{error}</Notice>;
  if (!data) return <p role="status">Chargement…</p>;
  const { product, prices } = data;
  const editable = can("supplier.manage");

  if (editing) {
    return (
      <>
        <title>{`Modifier ${product.label}`}</title>
        <h1>Modifier {product.label}</h1>
        <ProductForm
          product={product}
          baseUnit={product.baseUnit}
          cancel={() => {
            setEditing(false);
            void reload();
          }}
          save={async (fields) => {
            const body = { ...fields, version: product.version };
            await read(catalog.PATCH("/v1/supplier-products/{productId}", { params, body }));
            await reload();
            setEditing(false);
          }}
        />
      </>
    );
  }

  const toggleArchive = () =>
    run(async () => {
      const request = { params, body: { version: product.version } };
      await read(
        product.archived
          ? catalog.POST("/v1/supplier-products/{productId}/restore", request)
          : catalog.POST("/v1/supplier-products/{productId}/archive", request),
      );
      await reload();
    });

  return (
    <>
      <title>{product.label}</title>
      <h1>{product.label}</h1>
      {product.archived && <p role="status">Archivé : il n’est plus proposé.</p>}
      <p className="big">
        <UnitPrice product={product} />
      </p>
      <dl className="facts">
        <div>
          <dt>Fournisseur</dt>
          <dd>
            <Link href={`/fournisseurs/${product.supplierId}`}>{product.supplierName}</Link>
          </dd>
        </div>
        <div>
          <dt>Article</dt>
          <dd>
            <Link href={`/articles/${product.itemId}`}>{product.itemName}</Link>
          </dd>
        </div>
        {product.brand && (
          <div>
            <dt>Marque</dt>
            <dd>{product.brand}</dd>
          </div>
        )}
        {product.reference && (
          <div>
            <dt>Référence</dt>
            <dd>{product.reference}</dd>
          </div>
        )}
        <div>
          <dt>Commandé en priorité</dt>
          <dd>{product.isPreferred ? "Oui" : "Non"}</dd>
        </div>
      </dl>

      <h2>Comment il est vendu</h2>
      <ul className="lines">
        {product.packagings.map((packaging) => (
          <li key={packaging.id}>
            <div>
              <strong>{packaging.label}</strong>{" "}
              {formatQuantity(packaging.baseQuantity, product.baseUnit)}
              <small>{describeUse(packaging)}</small>
            </div>
            <strong>{packaging.price === null ? "Sans prix" : formatPrice(packaging.price)}</strong>
          </li>
        ))}
      </ul>
      {editable && !product.archived && <NewPrice product={product} onChange={reload} />}

      {prices.length > 0 && (
        <section aria-labelledby="history">
          <h2 id="history">Prix passés et à venir</h2>
          <ul className="lines">
            {prices.map((it) => (
              <li key={it.id}>
                <div>
                  {it.packagingLabel}
                  <small>
                    Depuis le {formatDay(it.validFrom)}, noté par {nameOfActor(it.actor)}
                  </small>
                </div>
                <strong>{formatPrice(it.price)}</strong>
              </li>
            ))}
          </ul>
        </section>
      )}
      {actionError && <Notice>{actionError}</Notice>}
      {editable && (
        <div className="actions">
          {!product.archived && (
            <button type="button" className="button quiet" onClick={() => setEditing(true)}>
              Modifier
            </button>
          )}
          <button type="button" className="button quiet" disabled={busy} onClick={toggleArchive}>
            {product.archived ? "Restaurer" : "Archiver"}
          </button>
        </div>
      )}
    </>
  );
}

function describeUse(packaging: SupplierProduct["packagings"][number]): string {
  const { isOrdered, isInvoiceUnit, minOrder, orderMultiple } = packaging;
  return [
    isOrdered
      ? `Se commande ainsi${isInvoiceUnit ? ", sur la facture" : ""}`
      : isInvoiceUnit
        ? "Sur la facture seulement"
        : "Ne se commande pas",
    isOrdered && minOrder !== null && `minimum ${minOrder.toLocaleString("fr-FR")}`,
    isOrdered && orderMultiple !== 1 && `par lots de ${orderMultiple.toLocaleString("fr-FR")}`,
  ]
    .filter(Boolean)
    .join(", ");
}

function NewPrice({
  product,
  onChange,
}: {
  product: SupplierProduct;
  onChange: () => Promise<void>;
}) {
  const { catalog } = useKitchen();
  const { busy, error, setError, run } = useAction();
  const key = useIdempotencyKey();
  const [open, setOpen] = useState(false);
  const { packagings } = product;

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const price = parsePrice(String(form.get("price")));
    if (!price) {
      setError("Écris le prix hors taxes, par exemple 12,50.");
      return;
    }
    void run(async () => {
      await read(
        catalog.POST("/v1/supplier-products/{productId}/prices", {
          params: { path: { productId: product.id }, header: { "Idempotency-Key": key.get() } },
          body: {
            packagingId: String(form.get("packagingId")),
            price,
            validFrom: String(form.get("validFrom")),
          },
        }),
      );
      key.renew();
      setOpen(false);
      await onChange();
    });
  };

  if (!open) {
    return (
      <button type="button" className="button" onClick={() => setOpen(true)}>
        Noter un nouveau prix
      </button>
    );
  }
  return (
    // Another price is another request: a refused one must not block it.
    <form method="post" onSubmit={save} onChange={key.renew}>
      <Select
        label="Vendu par"
        name="packagingId"
        defaultValue={(packagings.find((it) => it.isInvoiceUnit) ?? packagings[0])?.id}
      >
        {packagings.map(({ id, label }) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </Select>
      <div className="pair">
        <Field
          label="Prix HT (€)"
          name="price"
          inputMode="decimal"
          autoComplete="off"
          required
          autoFocus
        />
        <Field
          label="À partir du"
          name="validFrom"
          type="date"
          required
          defaultValue={dayFromNow()}
        />
      </div>
      {error && <Notice>{error}</Notice>}
      <div className="actions">
        <button type="submit" className="button" disabled={busy}>
          Noter
        </button>
        <button type="button" className="button quiet" onClick={() => setOpen(false)}>
          Fermer
        </button>
      </div>
    </form>
  );
}
