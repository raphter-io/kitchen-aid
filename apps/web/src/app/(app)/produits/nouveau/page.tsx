"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";
import { useKitchen } from "../../../../components/kitchen.tsx";
import { ProductForm } from "../../../../components/product-form.tsx";
import { Notice, Select } from "../../../../components/ui.tsx";
import { read } from "../../../../lib/api.ts";
import { useIdempotencyKey, useLoad } from "../../../../lib/hooks.ts";

/** The item is always known here. The supplier too, when coming from its page. */
export default function NewProductPage() {
  const router = useRouter();
  const params = useSearchParams();
  const { catalog, can } = useKitchen();
  const key = useIdempotencyKey();
  const itemId = params.get("article") ?? "";
  const [chosen, setChosen] = useState(params.get("fournisseur") ?? "");
  const { data, error } = useLoad(
    useCallback(async () => {
      const [item, suppliers] = await Promise.all([
        read(catalog.GET("/v1/items/{itemId}", { params: { path: { itemId } } })),
        read(catalog.GET("/v1/suppliers")),
      ]);
      return { item, suppliers };
    }, [catalog, itemId]),
  );

  if (!can("supplier.manage")) return <p>Ton rôle ne permet pas d’ajouter des produits.</p>;
  if (error) return <Notice>{error}</Notice>;
  if (!data) return <p role="status">Chargement…</p>;
  const { item, suppliers } = data;
  const supplierId = chosen || suppliers[0]?.id;

  return (
    <>
      <title>{`Qui vend ${item.name}`}</title>
      <h1>{item.name}</h1>
      {supplierId ? (
        <>
          <Select
            label="Vendu par le fournisseur"
            value={supplierId}
            onChange={(event) => setChosen(event.target.value)}
          >
            {suppliers.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
          <ProductForm
            baseUnit={item.baseUnit}
            suggestion={item.name}
            cancel={() => router.back()}
            save={async (fields) => {
              const { id } = await read(
                catalog.POST("/v1/supplier-products", {
                  params: { header: { "Idempotency-Key": key.get() } },
                  body: { ...fields, supplierId, itemId: item.id },
                }),
              );
              key.renew();
              router.replace(`/produits/${id}`);
            }}
          />
        </>
      ) : (
        <p>
          Aucun fournisseur pour l’instant.{" "}
          <Link href="/fournisseurs/nouveau">Ajoute d’abord le premier</Link>.
        </p>
      )}
    </>
  );
}
