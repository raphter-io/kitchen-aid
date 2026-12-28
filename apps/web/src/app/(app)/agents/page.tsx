"use client";

import Link from "next/link";
import { type FormEvent, useCallback, useState } from "react";
import { useKitchen } from "../../../components/kitchen.tsx";
import { Field, Notice } from "../../../components/ui.tsx";
import { type AgentToken, identityApi, type NewAgentToken, read } from "../../../lib/api.ts";
import { useAction, useLoad } from "../../../lib/hooks.ts";
import { formatMoment } from "../../../lib/quantities.ts";

/** What an agent can be allowed to do. Accounts and roles are never on offer. */
const PERMISSIONS: readonly { code: string; label: string; usual?: boolean }[] = [
  { code: "stock.view", label: "Voir le stock", usual: true },
  { code: "stock_count.submit", label: "Saisir un inventaire", usual: true },
  { code: "stock_movement.create", label: "Noter pertes, sorties et livraisons", usual: true },
  { code: "stock_movement.view", label: "Voir l’historique" },
  { code: "item.create", label: "Ajouter des articles" },
  { code: "item.update", label: "Modifier des articles" },
  { code: "item.archive", label: "Archiver des articles" },
  { code: "threshold.update", label: "Changer les seuils d’alerte" },
  { code: "zone.manage", label: "Gérer les zones" },
  { code: "recipe.view", label: "Lire les recettes, pour noter ce qui est fait", usual: true },
  { code: "recipe.manage", label: "Écrire des recettes" },
  { code: "supplier.view", label: "Voir les fournisseurs et les prix" },
  { code: "supplier.manage", label: "Gérer les fournisseurs" },
  { code: "order.prepare", label: "Préparer les commandes, sans les envoyer" },
];
const labelOf = (code: string) => PERMISSIONS.find((it) => it.code === code)?.label ?? code;

export default function AgentsPage() {
  const { can } = useKitchen();
  return (
    <>
      <title>Agents</title>
      <h1>Agents</h1>
      {can("member.manage") ? (
        <Agents />
      ) : (
        <p>Seules les personnes qui gèrent l’équipe peuvent donner un accès à un agent.</p>
      )}
    </>
  );
}

function Agents() {
  const { can, establishment } = useKitchen();
  const establishmentId = establishment?.id ?? "";
  const { busy, error: actionError, setError, run } = useAction();
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<NewAgentToken>();
  const [removing, setRemoving] = useState<string>();
  const {
    data: agents,
    error,
    reload,
  } = useLoad(
    useCallback(
      () =>
        read(
          identityApi.GET("/v1/establishments/{establishmentId}/agent-tokens", {
            params: { path: { establishmentId } },
          }),
        ),
      [establishmentId],
    ),
  );

  const add = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const permissions = form.getAll("permissions").map(String);
    if (permissions.length === 0) {
      setError("Coche au moins une chose que l’agent peut faire.");
      return;
    }
    void run(async () => {
      const agentName = String(form.get("agentName")).trim();
      setAdded(
        await read(
          identityApi.POST("/v1/establishments/{establishmentId}/agent-tokens", {
            params: { path: { establishmentId } },
            body: { agentName, permissions },
          }),
        ),
      );
      setAdding(false);
      await reload();
    });
  };

  const remove = (agent: AgentToken) =>
    run(async () => {
      await read(
        identityApi.DELETE("/v1/establishments/{establishmentId}/agent-tokens/{agentTokenId}", {
          params: { path: { establishmentId, agentTokenId: agent.id } },
        }),
      );
      setRemoving(undefined);
      if (added?.id === agent.id) setAdded(undefined);
      await reload();
    });

  return (
    <>
      <p>
        Un agent est une IA qui met l’appli à jour pour toi, à partir de ce que tu lui dis. Il n’a
        que les droits cochés ici.
        {can("stock_movement.view") && (
          <>
            {" "}
            Tout ce qu’il fait est dans <Link href="/journal">le journal</Link>.
          </>
        )}
      </p>
      {added && <NewAccess agent={added} close={() => setAdded(undefined)} />}
      {!adding && !added && (
        <button type="button" className="button" onClick={() => setAdding(true)}>
          Donner un accès
        </button>
      )}
      {adding && (
        <form method="post" onSubmit={add}>
          <Field
            label="Nom de l’agent"
            name="agentName"
            required
            maxLength={100}
            autoComplete="off"
            autoFocus
          />
          <fieldset className="choices">
            <legend>Ce qu’il peut faire</legend>
            {PERMISSIONS.filter(({ code }) => can(code)).map(({ code, label, usual }) => (
              <label key={code}>
                <input type="checkbox" name="permissions" value={code} defaultChecked={usual} />
                {label}
              </label>
            ))}
          </fieldset>
          <div className="actions">
            <button type="submit" className="button" disabled={busy}>
              Créer l’accès
            </button>
            <button type="button" className="button quiet" onClick={() => setAdding(false)}>
              Fermer
            </button>
          </div>
        </form>
      )}
      {(error ?? actionError) && <Notice>{error ?? actionError}</Notice>}
      {!agents && !error && <p role="status">Chargement…</p>}
      {agents?.length === 0 && <p>Aucun agent n’a accès à ta cuisine.</p>}
      <ul className="lines">
        {agents?.map((agent) => (
          <li key={agent.id}>
            <div>
              <strong>{agent.agentName}</strong>
              <small>{agent.permissions.map(labelOf).join(", ")}</small>
              <small>
                {agent.lastUsedAt
                  ? `Dernier passage ${formatMoment(agent.lastUsedAt)}`
                  : "Pas encore venu"}
              </small>
            </div>
            {removing === agent.id ? (
              <div className="line-actions">
                <button
                  type="button"
                  className="link danger"
                  disabled={busy}
                  onClick={() => remove(agent)}
                >
                  Oui, retirer
                </button>
                <button type="button" className="link" onClick={() => setRemoving(undefined)}>
                  Garder
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="link"
                onClick={() => setRemoving(agent.id)}
                aria-label={`Retirer l’accès de ${agent.agentName}`}
              >
                Retirer l’accès
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

/** The only time the token is shown: the app itself only keeps its fingerprint. */
function NewAccess({ agent, close }: { agent: NewAgentToken; close: () => void }) {
  const [copied, setCopied] = useState(false);
  const guide = `${location.origin}/agent-guide.md`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(agent.token);
      setCopied(true);
    } catch {
      // Not allowed by the browser: the key can still be selected by hand.
    }
  };

  return (
    <section className="secret" aria-labelledby="new-access">
      <h2 id="new-access">Accès de {agent.agentName}</h2>
      <p>
        Copie cette clé maintenant : elle ne sera plus jamais affichée. Range-la dans les réglages
        secrets de l’agent, jamais dans une conversation ou un e-mail.
      </p>
      <code>{agent.token}</code>
      <button type="button" className="button" onClick={copy}>
        {copied ? "Clé copiée" : "Copier la clé"}
      </button>
      <p>
        Donne-lui aussi son mode d’emploi : <a href="/agent-guide.md">{guide}</a>
      </p>
      <button type="button" className="button quiet" onClick={close}>
        J’ai rangé la clé
      </button>
    </section>
  );
}
