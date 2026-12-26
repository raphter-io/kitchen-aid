"use client";

import Link from "next/link";
import { useCallback } from "react";
import { type CatalogApi, type Item, read, type SupplierProduct } from "../lib/api.ts";
import { useLoad } from "../lib/hooks.ts";
import { byPrice, dayFromNow, describeChange, formatUnitPrice } from "../lib/prices.ts";
import { useKitchen } from "./kitchen.tsx";
import { Notice } from "./ui.tsx";

interface Filter {
  supplierId?: string;
  itemId?: string;
  risenSince?: string;
}

/** Every page of the list: what one supplier sells, or who sells one item. */
export async function readProducts(
  catalog: CatalogApi,
  filter: Filter,
): Promise<SupplierProduct[]> {
  const all: SupplierProduct[] = [];
  let cursor: string | null = null;
  do {
    const query: Filter & { limit: number; cursor?: string } = {
      ...filter,
      limit: 200,
      ...(cursor && { cursor }),
    };
    const page = await read(catalog.GET("/v1/supplier-products", { params: { query } }));
    all.push(...page.products);
    cursor = page.nextCursor;
  } while (cursor);
  return all;
}

/** What one base unit costs, and how that moved. */
export function UnitPrice({ product }: { product: SupplierProduct }) {
  const { unitPrice, previousUnitPrice, baseUnit } = product;
  if (unitPrice === null) return <span className="aside">Sans prix</span>;
  const change = describeChange(previousUnitPrice, unitPrice);
  return (
    <span className="price">
      <strong>{formatUnitPrice(unitPrice, baseUnit)}</strong>
      {change && <small className={change.up ? "low" : "better"}>{change.text}</small>}
    </span>
  );
}

/** Who sells an item, the cheapest first. */
export function ItemOffers({ item }: { item: Item }) {
  const { catalog, can } = useKitchen();
  const { data: offers, error } = useLoad(
    useCallback(
      async () => (await readProducts(catalog, { itemId: item.id })).sort(byPrice),
      [catalog, item.id],
    ),
  );
  const priced = offers?.filter((it) => it.unitPrice !== null) ?? [];
  const cheapest = priced.length > 1 ? priced[0] : undefined;
  return (
    <section aria-labelledby="offers">
      <h2 id="offers">Prix</h2>
      {error && <Notice>{error}</Notice>}
      {offers?.length === 0 && <p>Aucun fournisseur pour cet article.</p>}
      <ul className="rows">
        {offers?.map((offer) => (
          <li key={offer.id}>
            <Link href={`/produits/${offer.id}`}>
              <span>
                <strong>{offer.supplierName}</strong>
                <small className="under">{offer.label}</small>
                {offer === cheapest && <small className="under better">Le moins cher</small>}
                {offer.isPreferred && <small className="under">Commandé en priorité</small>}
              </span>
              <UnitPrice product={offer} />
            </Link>
          </li>
        ))}
      </ul>
      {can("supplier.manage") && !item.archived && (
        <Link href={`/produits/nouveau?article=${item.id}`} className="button quiet">
          Ajouter un fournisseur et son prix
        </Link>
      )}
    </section>
  );
}

/** What one supplier sells. */
export function SupplierProducts({ supplierId, open }: { supplierId: string; open: boolean }) {
  const { catalog, can } = useKitchen();
  const { data: products, error } = useLoad(
    useCallback(() => readProducts(catalog, { supplierId }), [catalog, supplierId]),
  );
  return (
    <section aria-labelledby="products">
      <h2 id="products">Produits</h2>
      {error && <Notice>{error}</Notice>}
      {products?.length === 0 && <p>Aucun produit pour l’instant.</p>}
      <ul className="rows">
        {products?.map((product) => (
          <li key={product.id}>
            <Link href={`/produits/${product.id}`}>
              <span>
                <strong>{product.itemName}</strong>
                <small className="under">{product.label}</small>
              </span>
              <UnitPrice product={product} />
            </Link>
          </li>
        ))}
      </ul>
      {can("supplier.manage") && open && (
        <Link href={`/articles?vendu-par=${supplierId}`} className="button quiet">
          Ajouter un produit
        </Link>
      )}
    </section>
  );
}

const RECENT_DAYS = 30;

/** Nothing to show means nothing to do: the section disappears. */
export function RecentRises() {
  const { catalog } = useKitchen();
  const { data: products, error } = useLoad(
    useCallback(() => readProducts(catalog, { risenSince: dayFromNow(-RECENT_DAYS) }), [catalog]),
  );
  if (error) return <Notice>{error}</Notice>;
  if (!products?.length) return null;
  return (
    <section aria-labelledby="rises">
      <h2 id="rises">A augmenté depuis {RECENT_DAYS} jours</h2>
      <ul className="rows">
        {products.map((product) => (
          <li key={product.id}>
            <Link href={`/produits/${product.id}`}>
              <span>
                <strong>{product.itemName}</strong>
                <small className="under">{product.supplierName}</small>
              </span>
              <UnitPrice product={product} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
