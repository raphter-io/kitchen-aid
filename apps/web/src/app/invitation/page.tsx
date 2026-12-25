"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Field, Notice } from "../../components/ui.tsx";
import { ApiFailure, identityApi, read } from "../../lib/api.ts";
import { useAction, useLoad } from "../../lib/hooks.ts";

export default function InvitationPage() {
  // Only known in the browser: what follows the # is never sent to the server.
  const [token, setToken] = useState<string>();
  useEffect(() => {
    const update = () => setToken(location.hash.slice(1));
    update();
    addEventListener("hashchange", update);
    return () => removeEventListener("hashchange", update);
  }, []);

  return (
    <main className="door">
      <title>Invitation</title>
      <h1>Bienvenue</h1>
      {token === undefined && <p role="status">Chargement…</p>}
      {token === "" && <Notice>Ce lien est incomplet. Copie-le en entier, puis réessaie.</Notice>}
      {token && <Invitation key={token} token={token} />}
    </main>
  );
}

function Invitation({ token }: { token: string }) {
  const router = useRouter();
  const { busy, error: actionError, run } = useAction();
  const { data: invitation, error } = useLoad(
    useCallback(
      () => read(identityApi.POST("/v1/invitations/preview", { body: { token } })),
      [token],
    ),
  );

  const createAccount = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () => {
      await read(
        identityApi.POST("/v1/invitations/acceptance", {
          body: {
            token,
            displayName: String(form.get("displayName")).trim(),
            password: String(form.get("password")),
          },
        }),
      );
      router.replace("/");
    });
  };

  const join = () =>
    run(async () => {
      try {
        await read(identityApi.POST("/v1/me/memberships", { body: { token } }));
      } catch (failure) {
        // The API does not say whose invitation it is. This page just checked that it is valid.
        if (failure instanceof ApiFailure && failure.code === "invalid_invitation") {
          throw new ApiFailure("other_account");
        }
        throw failure;
      }
      router.replace("/");
    });

  if (error) return <Notice>{error}</Notice>;
  if (!invitation) return <p role="status">Chargement…</p>;

  if (invitation.accountExists) {
    return (
      <>
        <p>
          {invitation.establishmentName} t’invite. {invitation.email} a déjà un compte :
          connecte-toi avec, puis rouvre ce lien pour rejoindre la cuisine.
        </p>
        {actionError && <Notice>{actionError}</Notice>}
        <button type="button" className="button" disabled={busy} onClick={join}>
          Rejoindre la cuisine
        </button>
      </>
    );
  }

  return (
    <>
      <p>{invitation.establishmentName} t’invite. Crée ton compte pour entrer.</p>
      {/* `post` keeps the password out of the address if scripts have not loaded yet. */}
      <form method="post" onSubmit={createAccount}>
        <Field
          label="Adresse e-mail"
          name="email"
          type="email"
          autoComplete="username"
          readOnly
          value={invitation.email}
        />
        <Field
          label="Ton prénom"
          hint="C’est le nom que l’équipe verra."
          name="displayName"
          autoComplete="given-name"
          required
          maxLength={100}
        />
        <Field
          label="Choisis un mot de passe"
          hint="12 caractères au moins. Une phrase est facile à retenir."
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={12}
          maxLength={128}
        />
        {actionError && <Notice>{actionError}</Notice>}
        <button type="submit" className="button" disabled={busy}>
          Créer mon compte
        </button>
      </form>
    </>
  );
}
