"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useKitchen } from "../../../components/kitchen.tsx";
import { TwoFactorSetup } from "../../../components/two-factor-setup.tsx";
import { Notice, Select } from "../../../components/ui.tsx";
import { identityApi, read } from "../../../lib/api.ts";
import { useAction } from "../../../lib/hooks.ts";

export default function AccountPage() {
  const router = useRouter();
  const { me, establishment, choose, mustSecure, can } = useKitchen();
  const { busy, error, run } = useAction();

  const signOut = () =>
    run(async () => {
      await read(identityApi.DELETE("/v1/sessions/current"));
      router.replace("/connexion");
    });

  return (
    <>
      <title>Compte</title>
      <h1>{mustSecure ? "Protège ton compte" : me.displayName}</h1>
      {mustSecure ? (
        <p>
          Ton rôle permet de gérer l’équipe. Avant d’entrer, ajoute un code à ton mot de passe : si
          quelqu’un te le vole, il ne pourra rien en faire.
        </p>
      ) : (
        <p>{me.email}</p>
      )}
      {me.establishments.length > 1 && (
        <Select
          label="Restaurant"
          value={establishment?.id}
          onChange={(event) => choose(event.target.value)}
        >
          {me.establishments.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </Select>
      )}
      <TwoFactorSetup />
      {can("member.manage") && (
        <section aria-labelledby="team">
          <h2 id="team">Équipe</h2>
          <p>Invite quelqu’un à utiliser l’appli avec son propre compte.</p>
          <Link href="/equipe" className="button quiet">
            Inviter quelqu’un
          </Link>
        </section>
      )}
      {can("member.manage") && (
        <section aria-labelledby="agents">
          <h2 id="agents">Agents</h2>
          <p>Une IA peut mettre le stock à jour à partir de ce que tu lui dis.</p>
          <Link href="/agents" className="button quiet">
            Gérer les accès des agents
          </Link>
        </section>
      )}
      {error && <Notice>{error}</Notice>}
      <button type="button" className="button quiet" disabled={busy} onClick={signOut}>
        Se déconnecter
      </button>
    </>
  );
}
