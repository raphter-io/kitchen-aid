"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";
import { useKitchen } from "../../../../components/kitchen.tsx";
import { RecipeForm } from "../../../../components/recipe-form.tsx";
import { Notice } from "../../../../components/ui.tsx";
import { read } from "../../../../lib/api.ts";
import { useKeyOf, useLoad } from "../../../../lib/hooks.ts";

export default function NewRecipePage() {
  const router = useRouter();
  const itemId = useSearchParams().get("article");
  const { catalog, can } = useKitchen();
  const keyOf = useKeyOf();
  // Coming from an item that is made here: only its recipe is missing.
  const { data, error } = useLoad(
    useCallback(
      async () => ({
        made: itemId
          ? await read(catalog.GET("/v1/items/{itemId}", { params: { path: { itemId } } }))
          : undefined,
      }),
      [catalog, itemId],
    ),
  );
  if (!can("recipe.manage") || (!itemId && !can("item.create"))) {
    return <p>Ton rôle ne permet pas d’écrire des recettes.</p>;
  }
  if (error) return <Notice>{error}</Notice>;
  if (!data) return <p role="status">Chargement…</p>;
  const title = data.made ? `Recette : ${data.made.name}` : "Écrire une recette";

  return (
    <>
      <title>{title}</title>
      <h1>{title}</h1>
      <RecipeForm
        made={data.made}
        cancel={() => router.back()}
        save={async (fields) => {
          const { id } = await read(
            catalog.POST("/v1/recipes", {
              params: { header: { "Idempotency-Key": keyOf(fields) } },
              body: { ...fields, ...(itemId && { itemId }) },
            }),
          );
          router.replace(`/recettes/${id}`);
        }}
      />
    </>
  );
}
