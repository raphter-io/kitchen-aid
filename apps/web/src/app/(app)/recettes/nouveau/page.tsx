"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useRef } from "react";
import { useKitchen } from "../../../../components/kitchen.tsx";
import { type RecipeFields, RecipeForm } from "../../../../components/recipe-form.tsx";
import { Notice } from "../../../../components/ui.tsx";
import { read } from "../../../../lib/api.ts";
import { useLoad } from "../../../../lib/hooks.ts";

export default function NewRecipePage() {
  const router = useRouter();
  const itemId = useSearchParams().get("article");
  const { catalog, can } = useKitchen();
  const sent = useRef({ text: "", key: "" });
  /** The same recipe sent twice is one request. A corrected one is another. */
  const keyOf = (fields: RecipeFields) => {
    const text = JSON.stringify(fields);
    if (text !== sent.current.text) sent.current = { text, key: crypto.randomUUID() };
    return sent.current.key;
  };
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
