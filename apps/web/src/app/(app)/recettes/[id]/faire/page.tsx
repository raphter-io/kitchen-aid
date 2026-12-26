"use client";

import { useParams } from "next/navigation";
import { useCallback } from "react";
import { useKitchen } from "../../../../../components/kitchen.tsx";
import { ProductionForm } from "../../../../../components/production-form.tsx";
import { Notice } from "../../../../../components/ui.tsx";
import { read } from "../../../../../lib/api.ts";
import { useLoad } from "../../../../../lib/hooks.ts";

export default function MakeRecipePage() {
  const { id } = useParams<{ id: string }>();
  const { catalog, can } = useKitchen();
  const { data, error } = useLoad(
    useCallback(async () => {
      const [recipe, zones] = await Promise.all([
        read(catalog.GET("/v1/recipes/{recipeId}", { params: { path: { recipeId: id } } })),
        read(catalog.GET("/v1/storage-zones")),
      ]);
      const params = { path: { itemId: recipe.itemId } };
      const dish = await read(catalog.GET("/v1/items/{itemId}", { params }));
      return { recipe, zones, dish };
    }, [catalog, id]),
  );
  if (!can("stock_movement.create")) {
    return <p>Ton rôle ne permet pas de sortir des articles du stock.</p>;
  }
  if (error) return <Notice>{error}</Notice>;
  if (!data) return <p role="status">Chargement…</p>;
  const title = `Je fais : ${data.recipe.name}`;
  return (
    <>
      <title>{title}</title>
      <h1>{title}</h1>
      {/* A missing sauce leads to its own page: its form must not keep these quantities. */}
      <ProductionForm key={id} {...data} />
    </>
  );
}
