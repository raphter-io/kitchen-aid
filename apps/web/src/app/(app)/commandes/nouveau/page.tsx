"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";
import { useKitchen } from "../../../../components/kitchen.tsx";
import { OrderForm } from "../../../../components/order-form.tsx";
import { Notice } from "../../../../components/ui.tsx";
import { read } from "../../../../lib/api.ts";
import { useIdempotencyKey, useLoad } from "../../../../lib/hooks.ts";

/** An order to one supplier, starting from everything they sell that runs low. */
export default function NewOrderPage() {
  const router = useRouter();
  const { catalog } = useKitchen();
  const supplierId = useSearchParams().get("fournisseur") ?? "";
  const key = useIdempotencyKey();
  const { data, error } = useLoad(
    useCallback(async () => {
      const [supplier, { needs }] = await Promise.all([
        read(catalog.GET("/v1/suppliers/{supplierId}", { params: { path: { supplierId } } })),
        read(catalog.GET("/v1/order-needs", { params: { query: { supplierId } } })),
      ]);
      return { supplier, lines: needs.flatMap(({ line }) => line ?? []) };
    }, [catalog, supplierId]),
  );
  if (error) return <Notice>{error}</Notice>;
  if (!data) return <p role="status">Chargement…</p>;
  const { supplier, lines } = data;
  return (
    <>
      <title>{`Commander chez ${supplier.name}`}</title>
      <h1>Commander chez {supplier.name}</h1>
      {lines.length > 0 && <p>Voici ce qui manque et que ce fournisseur vend. Ajuste.</p>}
      <OrderForm
        supplierId={supplier.id}
        lines={lines}
        submit="Préparer la commande"
        onChange={key.renew}
        save={async (fields) => {
          const order = await read(
            catalog.POST("/v1/purchase-orders", {
              params: { header: { "Idempotency-Key": key.get() } },
              body: { supplierId: supplier.id, ...fields },
            }),
          );
          router.replace(`/commandes/${order.id}`);
        }}
      />
    </>
  );
}
