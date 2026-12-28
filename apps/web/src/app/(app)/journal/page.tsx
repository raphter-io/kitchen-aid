"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { useKitchen } from "../../../components/kitchen.tsx";
import { Notice } from "../../../components/ui.tsx";
import { type JournalActor, type JournalEntry, read } from "../../../lib/api.ts";
import { useAction, useLoad } from "../../../lib/hooks.ts";
import { detailsOf, groupByDay, pageOf, titleOf } from "../../../lib/journal.ts";
import { formatHour, nameOfActor } from "../../../lib/quantities.ts";

const PAGE = 30;
/** What fits without scrolling past the entry. The rest unfolds. */
const SHOWN = 4;

export default function JournalPage() {
  const { can } = useKitchen();
  return (
    <>
      <title>Journal</title>
      <h1>Journal</h1>
      {can("stock_movement.view") ? (
        <Journal />
      ) : (
        <p>Ton rôle ne permet pas de voir ce que les autres ont fait.</p>
      )}
    </>
  );
}

const nameOf = ({ type, name }: Pick<JournalActor, "type" | "name">) =>
  nameOfActor({ type, name, id: "" });

function Journal() {
  const { catalog } = useKitchen();
  const [chosen, setChosen] = useState<JournalActor>();
  const { data: actors, error: actorsError } = useLoad(
    useCallback(() => read(catalog.GET("/v1/journal/actors")), [catalog]),
  );
  const load = useCallback(
    (cursor?: string) =>
      read(
        catalog.GET("/v1/journal", {
          params: {
            query: {
              limit: PAGE,
              ...(chosen && { actorId: chosen.ids.slice(0, 50) }),
              ...(cursor && { cursor }),
            },
          },
        }),
      ),
    [catalog, chosen],
  );
  const { data, error, setData } = useLoad(load);
  const { busy, error: moreError, run } = useAction();

  const choose = (actor?: JournalActor) => {
    setChosen(actor);
    setData(undefined);
  };
  const more = (cursor: string) =>
    run(async () => {
      const next = await load(cursor);
      setData((now) => ({ ...next, entries: [...(now?.entries ?? []), ...next.entries] }));
    });
  const failure = error ?? actorsError ?? moreError;

  return (
    <>
      <p>Qui a fait quoi, et quand. Rien ne s’efface : une annulation s’ajoute.</p>
      {actors && actors.length > 1 && (
        <fieldset className="choices">
          <legend className="unseen">Montrer ce qu’a fait</legend>
          <label>
            <input type="radio" name="actor" checked={!chosen} onChange={() => choose()} />
            Tous
          </label>
          {actors.map((actor) => (
            <label key={actor.ids[0]}>
              <input
                type="radio"
                name="actor"
                checked={chosen?.ids[0] === actor.ids[0]}
                onChange={() => choose(actor)}
              />
              {nameOf(actor)}
              {actor.type === "agent" && <Agent />}
            </label>
          ))}
        </fieldset>
      )}
      {failure && <Notice>{failure}</Notice>}
      {!data && !error && <p role="status">Chargement…</p>}
      {data?.entries.length === 0 && <p>Rien pour l’instant.</p>}
      {groupByDay(data?.entries ?? []).map(({ day, entries }) => (
        <section key={day} aria-label={day}>
          <h2>{day}</h2>
          <ul className="lines">
            {entries.map((entry) => (
              <Entry key={entry.id} entry={entry} />
            ))}
          </ul>
        </section>
      ))}
      {data?.nextCursor && (
        <button
          type="button"
          className="button quiet"
          disabled={busy}
          onClick={() => more(data.nextCursor ?? "")}
        >
          Voir plus ancien
        </button>
      )}
    </>
  );
}

const Agent = () => <span className="tag">IA</span>;

function Entry({ entry }: { entry: JournalEntry }) {
  const page = pageOf(entry);
  const title = titleOf(entry);
  const details = detailsOf(entry);
  // One more line is not worth unfolding.
  const shown = details.length > SHOWN + 1 ? details.slice(0, SHOWN) : details;
  const rest = details.slice(shown.length);
  return (
    <li className="entry">
      <strong>{page ? <Link href={page}>{title}</Link> : title}</strong>
      <small>
        {formatHour(entry.recordedAt)}, {nameOf(entry.actor)}
        {entry.actor.type === "agent" && <Agent />}
      </small>
      <Details details={shown} />
      {rest.length > 0 && (
        <details>
          <summary>Voir les {rest.length} autres lignes</summary>
          <Details details={rest} />
        </details>
      )}
    </li>
  );
}

const Details = ({ details }: { details: string[] }) =>
  // biome-ignore lint/suspicious/noArrayIndexKey: an entry never changes
  details.map((detail, index) => <p key={index}>{detail}</p>);
