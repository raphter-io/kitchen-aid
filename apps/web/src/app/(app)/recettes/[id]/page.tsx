"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";
import { useKitchen } from "../../../../components/kitchen.tsx";
import { RecipeCost } from "../../../../components/recipe-cost.tsx";
import { RecipeForm } from "../../../../components/recipe-form.tsx";
import { RecipeProductions } from "../../../../components/recipe-productions.tsx";
import { ItemPicture, Notice } from "../../../../components/ui.tsx";
import { type Recipe, type RecipeLine, read } from "../../../../lib/api.ts";
import { useAction, useLoad } from "../../../../lib/hooks.ts";
import {
  formatAbout,
  formatMoment,
  formatQuantity,
  nameOfActor,
} from "../../../../lib/quantities.ts";
import { describeQuantity, type Row, toRow } from "../../../../lib/recipes.ts";

export default function RecipePage() {
  const { id } = useParams<{ id: string }>();
  const just = useSearchParams().get("fait") === "1";
  const { catalog, can } = useKitchen();
  const { busy, error: actionError, run } = useAction();
  const [rows, setRows] = useState<Row[]>();
  const params = { path: { recipeId: id } };
  const { data, error, setData } = useLoad(
    useCallback(async () => {
      const [recipe, categories] = await Promise.all([
        read(catalog.GET("/v1/recipes/{recipeId}", { params: { path: { recipeId: id } } })),
        read(catalog.GET("/v1/categories", { params: { query: { archived: true } } })),
      ]);
      return { recipe, categories };
    }, [catalog, id]),
  );
  if (error) return <Notice>{error}</Notice>;
  if (!data) return <p role="status">Chargement…</p>;
  const { recipe, categories } = data;

  /** The form offers the packagings of each ingredient: a recipe does not hold them. */
  const edit = () =>
    run(async () => {
      const items = await Promise.all(
        recipe.lines.map(({ itemId }) =>
          read(catalog.GET("/v1/items/{itemId}", { params: { path: { itemId } } })),
        ),
      );
      setRows(
        recipe.lines.flatMap((line, index) => {
          const item = items[index];
          return item ? [toRow(line, item)] : [];
        }),
      );
      scrollTo(0, 0);
    });

  if (rows) {
    return (
      <>
        <title>{`Modifier ${recipe.name}`}</title>
        <h1>Modifier {recipe.name}</h1>
        <RecipeForm
          made={recipe}
          recipe={recipe}
          rows={rows}
          cancel={() => setRows(undefined)}
          save={async (fields) => {
            const body = { ...fields, version: recipe.version };
            const saved = await read(catalog.PATCH("/v1/recipes/{recipeId}", { params, body }));
            setData({ ...data, recipe: saved });
            setRows(undefined);
            scrollTo(0, 0);
          }}
        />
      </>
    );
  }

  const toggleArchive = () =>
    run(async () => {
      const request = { params, body: { version: recipe.version } };
      const saved = await read(
        recipe.archived
          ? catalog.POST("/v1/recipes/{recipeId}/restore", request)
          : catalog.POST("/v1/recipes/{recipeId}/archive", request),
      );
      setData({ ...data, recipe: saved });
    });

  const productions = (can("stock_movement.view") || can("stock_movement.create")) && (
    <RecipeProductions recipeId={id} just={just} />
  );
  return (
    <>
      <title>{recipe.name}</title>
      <div className="headline">
        <ItemPicture item={{ ...recipe, zoneIds: [] }} zones={undefined} categories={categories} />
        <h1>{recipe.name}</h1>
      </div>
      {recipe.itemArchived ? (
        <p role="status">
          L’article est archivé. Pour retrouver la recette,{" "}
          <Link href={`/articles/${recipe.itemId}`}>restaure-le</Link>.
        </p>
      ) : (
        recipe.archived && <p role="status">Archivée : elle n’apparaît plus dans les listes.</p>
      )}
      {can("stock_movement.create") && !recipe.archived && !recipe.itemArchived && (
        <Link href={`/recettes/${id}/faire`} className="button">
          Je fais cette recette
        </Link>
      )}
      {just && productions}
      <h2>Pour {formatQuantity(recipe.yieldQuantity, recipe.baseUnit)}</h2>
      <Lines lines={recipe.lines} />
      <RecipeCost key={`cost-${recipe.version}`} recipe={recipe} />
      {recipe.method && (
        <>
          <h2>Préparation</h2>
          <p className="written">{recipe.method}</p>
        </>
      )}
      <p>
        {recipe.isStocked
          ? "Une fois prêt, le plat entre en stock."
          : "Le plat est servi tout de suite : il n’entre pas en stock."}{" "}
        <Link href={`/articles/${recipe.itemId}`}>Voir l’article</Link>
      </p>
      {!just && productions}
      {recipe.revision > 1 && <Before key={recipe.revision} recipe={recipe} />}
      {actionError && <Notice>{actionError}</Notice>}
      {can("recipe.manage") && (
        <div className="actions">
          {!recipe.archived && !recipe.itemArchived && (
            <button type="button" className="button quiet" disabled={busy} onClick={edit}>
              Modifier
            </button>
          )}
          {!recipe.itemArchived && (
            <button type="button" className="button quiet" disabled={busy} onClick={toggleArchive}>
              {recipe.archived ? "Restaurer" : "Archiver"}
            </button>
          )}
        </div>
      )}
    </>
  );
}

function Lines({ lines }: { lines: RecipeLine[] }) {
  return (
    <ul className="lines">
      {lines.map((line, index) => (
        // The same item can be there twice: butter for the pan, and butter for the sauce.
        // biome-ignore lint/suspicious/noArrayIndexKey: a recipe is shown as a whole
        <li key={index}>
          <span>
            {line.recipeId ? (
              <Link href={`/recettes/${line.recipeId}`}>
                <strong>{line.name}</strong>
              </Link>
            ) : (
              <strong>{line.name}</strong>
            )}
            {line.lossPercent > 0 && (
              <small>
                {formatAbout(line.grossQuantity, line.baseUnit)} à sortir,{" "}
                {line.lossPercent.toLocaleString("fr-FR")} % de perte
              </small>
            )}
            {line.archived && <small className="low">Article archivé : à remplacer</small>}
          </span>
          <span>{describeQuantity(line)}</span>
        </li>
      ))}
    </ul>
  );
}

/** What the recipe said before it was changed. Read only when someone asks. */
function Before({ recipe }: { recipe: Recipe }) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        Changée {formatMoment(recipe.revisedAt)} par {nameOfActor(recipe.actor)}
      </summary>
      {open && <Revisions recipe={recipe} />}
    </details>
  );
}

function Revisions({ recipe }: { recipe: Recipe }) {
  const { catalog } = useKitchen();
  const recipeId = recipe.id;
  const { data: revisions, error } = useLoad(
    useCallback(
      () =>
        read(catalog.GET("/v1/recipes/{recipeId}/revisions", { params: { path: { recipeId } } })),
      [catalog, recipeId],
    ),
  );
  if (error) return <Notice>{error}</Notice>;
  if (!revisions) return <p role="status">Chargement…</p>;
  return revisions
    .filter((it) => it.revision !== recipe.revision)
    .map((it) => (
      <section key={it.revision} className="card" aria-label={`Version ${it.revision}`}>
        <h3>Version {it.revision}</h3>
        <p>
          Écrite {formatMoment(it.revisedAt)} par {nameOfActor(it.actor)}, pour{" "}
          {formatQuantity(it.yieldQuantity, recipe.baseUnit)}.
        </p>
        <Lines lines={it.lines} />
        {it.method && <p className="written">{it.method}</p>}
      </section>
    ));
}
