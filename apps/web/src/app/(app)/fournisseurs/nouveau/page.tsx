"use client";

import { useRouter } from "next/navigation";
import { useKitchen } from "../../../../components/kitchen.tsx";
import { SupplierForm } from "../../../../components/supplier-form.tsx";
import { read } from "../../../../lib/api.ts";
import { useIdempotencyKey } from "../../../../lib/hooks.ts";

export default function NewSupplierPage() {
  const router = useRouter();
  const { catalog, can } = useKitchen();
  const key = useIdempotencyKey();
  if (!can("supplier.manage")) return <p>Ton rôle ne permet pas d’ajouter des fournisseurs.</p>;

  return (
    <>
      <title>Ajouter un fournisseur</title>
      <h1>Ajouter un fournisseur</h1>
      <SupplierForm
        cancel={() => router.back()}
        save={async (body) => {
          const params = { header: { "Idempotency-Key": key.get() } };
          const { id } = await read(catalog.POST("/v1/suppliers", { params, body }));
          key.renew();
          router.replace(`/fournisseurs/${id}`);
        }}
      />
    </>
  );
}
