"use client";

import { useRouter } from "next/navigation";
import { ItemForm } from "../../../../components/item-form.tsx";
import { useKitchen } from "../../../../components/kitchen.tsx";
import { read } from "../../../../lib/api.ts";
import { useIdempotencyKey } from "../../../../lib/hooks.ts";

export default function NewItemPage() {
  const router = useRouter();
  const { catalog, can } = useKitchen();
  const key = useIdempotencyKey();
  if (!can("item.create")) return <p>Ton rôle ne permet pas d’ajouter des articles.</p>;

  return (
    <>
      <title>Ajouter un article</title>
      <h1>Ajouter un article</h1>
      <ItemForm
        cancel={() => router.back()}
        save={async (body) => {
          const params = { header: { "Idempotency-Key": key.get() } };
          const { id } = await read(catalog.POST("/v1/items", { params, body }));
          key.renew();
          router.replace(`/articles/${id}`);
        }}
      />
    </>
  );
}
