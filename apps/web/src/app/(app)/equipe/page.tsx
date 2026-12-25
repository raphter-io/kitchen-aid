"use client";

import { type FormEvent, useCallback, useState } from "react";
import { useKitchen } from "../../../components/kitchen.tsx";
import { Field, Notice, Select } from "../../../components/ui.tsx";
import { identityApi, type NewInvitation, read } from "../../../lib/api.ts";
import { useAction, useLoad } from "../../../lib/hooks.ts";
import { formatMoment } from "../../../lib/quantities.ts";

export default function TeamPage() {
  const { can } = useKitchen();
  return (
    <>
      <title>Équipe</title>
      <h1>Équipe</h1>
      {can("member.manage") ? (
        <Team />
      ) : (
        <p>Seules les personnes qui gèrent l’équipe peuvent inviter quelqu’un.</p>
      )}
    </>
  );
}

function Team() {
  const { can, establishment } = useKitchen();
  const establishmentId = establishment?.id ?? "";
  const { busy, error: actionError, run } = useAction();
  const [inviting, setInviting] = useState(false);
  const [invited, setInvited] = useState<NewInvitation>();
  const { data, error, reload } = useLoad(
    useCallback(async () => {
      const params = { path: { establishmentId } };
      const [roles, invitations] = await Promise.all([
        read(identityApi.GET("/v1/establishments/{establishmentId}/roles", { params })),
        read(identityApi.GET("/v1/establishments/{establishmentId}/invitations", { params })),
      ]);
      return { roles, invitations };
    }, [establishmentId]),
  );

  // The API refuses a role that can do more than the person inviting.
  const roles = data?.roles.filter((role) => role.permissions.every(can)) ?? [];
  // The least powerful first, so that nobody becomes chef by accident.
  roles.sort((a, b) => a.permissions.length - b.permissions.length);
  const roleName = (id: string) => data?.roles.find((role) => role.id === id)?.name;

  const invite = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () => {
      setInvited(
        await read(
          identityApi.POST("/v1/establishments/{establishmentId}/invitations", {
            params: { path: { establishmentId } },
            body: { email: String(form.get("email")).trim(), roleId: String(form.get("roleId")) },
          }),
        ),
      );
      setInviting(false);
      await reload();
    });
  };

  const cancel = (invitationId: string) =>
    run(async () => {
      await read(
        identityApi.DELETE("/v1/establishments/{establishmentId}/invitations/{invitationId}", {
          params: { path: { establishmentId, invitationId } },
        }),
      );
      if (invited?.id === invitationId) setInvited(undefined);
      await reload();
    });

  return (
    <>
      <p>
        Chaque personne a son propre compte et choisit son mot de passe. Le rôle « Responsable »
        peut tout faire en cuisine, mais ne gère ni les comptes ni les agents.
      </p>
      {invited && <InvitationLink invitation={invited} close={() => setInvited(undefined)} />}
      {data && !inviting && !invited && (
        <button type="button" className="button" onClick={() => setInviting(true)}>
          Inviter quelqu’un
        </button>
      )}
      {inviting && (
        <form method="post" onSubmit={invite}>
          <Field
            label="Son adresse e-mail"
            name="email"
            type="email"
            required
            maxLength={254}
            autoComplete="off"
            autoFocus
          />
          <Select label="Son rôle" name="roleId" required>
            {roles.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
          <div className="actions">
            <button type="submit" className="button" disabled={busy}>
              Créer l’invitation
            </button>
            <button type="button" className="button quiet" onClick={() => setInviting(false)}>
              Fermer
            </button>
          </div>
        </form>
      )}
      {(error ?? actionError) && <Notice>{error ?? actionError}</Notice>}
      {!data && !error && <p role="status">Chargement…</p>}
      {data && data.invitations.length > 0 && (
        <section aria-labelledby="waiting">
          <h2 id="waiting">Invitations en attente</h2>
          <ul className="lines">
            {data.invitations.map(({ id, email, roleId, expiresAt }) => (
              <li key={id}>
                <div>
                  <strong>{email}</strong>
                  <small>{roleName(roleId)}</small>
                  <small>Valable jusqu’au {formatMoment(expiresAt)}</small>
                </div>
                <button
                  type="button"
                  className="link danger"
                  disabled={busy}
                  onClick={() => cancel(id)}
                  aria-label={`Annuler l’invitation de ${email}`}
                >
                  Annuler
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** The only time the link is shown: the app itself only keeps its fingerprint. */
function InvitationLink({ invitation, close }: { invitation: NewInvitation; close: () => void }) {
  const [copied, setCopied] = useState(false);
  // After the #, the token is never sent to a server, so it stays out of the logs.
  const link = `${location.origin}/invitation#${invitation.token}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // Not allowed by the browser: the link can still be selected by hand.
    }
  };

  return (
    <section className="secret" aria-labelledby="new-invitation">
      <h2 id="new-invitation">Invitation prête</h2>
      <p>
        Envoie ce lien à {invitation.email}, et à personne d’autre. Il marche une seule fois,
        pendant 7 jours, et ne sera plus affiché.
      </p>
      <code>{link}</code>
      <button type="button" className="button" onClick={copy}>
        {copied ? "Lien copié" : "Copier le lien"}
      </button>
      <button type="button" className="button quiet" onClick={close}>
        J’ai envoyé le lien
      </button>
    </section>
  );
}
