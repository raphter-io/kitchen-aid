"use client";

import { useParams } from "next/navigation";
import { useCallback, useState } from "react";
import { ItemForm } from "../../../../components/item-form.tsx";
import { ItemRecipes } from "../../../../components/item-recipes.tsx";
import { ItemStock } from "../../../../components/item-stock.tsx";
import { useKitchen } from "../../../../components/kitchen.tsx";
import { ItemOffers } from "../../../../components/offers.tsx";
import { Packagings } from "../../../../components/packagings.tsx";
import { ItemPicture, Notice, ZoneName } from "../../../../components/ui.tsx";
import { read } from "../../../../lib/api.ts";
import { useAction, useLoad } from "../../../../lib/hooks.ts";
import { formatQuantity, formatUnit } from "../../../../lib/quantities.ts";

export default function ItemPage() {
  const { id } = useParams<{ id: string }>();
  const { catalog, can } = useKitchen();
  const [editing, setEditing] = useState(false);
  const { busy, error: actionError, run } = useAction();
  const path = { itemId: id };

  const { data, error, reload, setData } = useLoad(
    useCallback(async () => {
      const [item, zones, categories] = await Promise.all([
        read(catalog.GET("/v1/items/{itemId}", { params: { path: { itemId: id } } })),
        read(catalog.GET("/v1/storage-zones", { params: { query: { archived: true } } })),
        read(catalog.GET("/v1/categories", { params: { query: { archived: true } } })),
      ]);
      return { item, zones, categories };
    }, [catalog, id]),
  );

  if (error) return <Notice>{error}</Notice>;
  if (!data) return <p role="status">Chargement…</p>;
  const { item, zones, categories } = data;

  if (editing) {
    return (
      <>
        <title>{`Modifier ${item.name}`}</title>
        <h1>Modifier {item.name}</h1>
        <ItemForm
          item={item}
          cancel={() => {
            setEditing(false);
            void reload();
          }}
          save={async ({ baseUnit: _, ...fields }) => {
            const body = { ...fields, version: item.version };
            const saved = await read(
              catalog.PATCH("/v1/items/{itemId}", { params: { path }, body }),
            );
            setData({ ...data, item: saved });
            setEditing(false);
          }}
        />
      </>
    );
  }

  const toggleArchive = () =>
    run(async () => {
      const request = { params: { path }, body: { version: item.version } };
      const saved = await read(
        item.archived
          ? catalog.POST("/v1/items/{itemId}/restore", request)
          : catalog.POST("/v1/items/{itemId}/archive", request),
      );
      setData({ ...data, item: saved });
    });

  const quantity = (value: number | null) =>
    value === null ? "Non réglé" : formatQuantity(value, item.baseUnit);
  const vat = item.vatRate?.replace("fr-", "").replace(".", ",");

  return (
    <>
      <title>{item.name}</title>
      <div className="headline">
        <ItemPicture item={item} zones={zones} categories={categories} />
        <h1>{item.name}</h1>
      </div>
      {item.archived && (
        <p role="status">Archivé : il n’apparaît plus dans les listes ni dans les recherches.</p>
      )}
      <p className="places">
        {zones
          .filter((zone) => item.zoneIds.includes(zone.id))
          .map((zone) => (
            <ZoneName key={zone.id} type={zone.zoneType}>
              {zone.name}
            </ZoneName>
          ))}
      </p>
      <ItemStock item={item} zones={zones} />
      {can("supplier.view") && item.kind === "purchased" && <ItemOffers item={item} />}
      {can("recipe.view") && <ItemRecipes item={item} />}
      <h2>Fiche</h2>
      <dl className="facts">
        {item.aliases.length > 0 && (
          <div>
            <dt>Autres noms</dt>
            <dd>{item.aliases.join(", ")}</dd>
          </div>
        )}
        <div>
          <dt>Origine</dt>
          <dd>{item.kind === "produced" ? "Fait maison" : "Acheté"}</dd>
        </div>
        <div>
          <dt>Catégorie</dt>
          <dd>{categories.find((it) => it.id === item.categoryId)?.name ?? "Aucune"}</dd>
        </div>
        <div>
          <dt>Unité de base</dt>
          <dd>{formatUnit(item.baseUnit)}</dd>
        </div>
        <div>
          <dt>Alerte en dessous de</dt>
          <dd>{quantity(item.minStock)}</dd>
        </div>
        <div>
          <dt>Stock visé</dt>
          <dd>{quantity(item.parLevel)}</dd>
        </div>
        {item.shelfLifeDays !== null && (
          <div>
            <dt>Conservation</dt>
            <dd>{item.shelfLifeDays} jours</dd>
          </div>
        )}
        {vat && (
          <div>
            <dt>TVA</dt>
            <dd>{vat} %</dd>
          </div>
        )}
      </dl>
      <Packagings item={item} onChange={(saved) => setData({ ...data, item: saved })} />
      {actionError && <Notice>{actionError}</Notice>}
      <div className="actions">
        {can("item.update") && !item.archived && (
          <button type="button" className="button" onClick={() => setEditing(true)}>
            Modifier
          </button>
        )}
        {can("item.archive") && (
          <button type="button" className="button quiet" disabled={busy} onClick={toggleArchive}>
            {item.archived ? "Restaurer" : "Archiver"}
          </button>
        )}
      </div>
    </>
  );
}
