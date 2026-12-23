"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Field, Notice } from "../../components/ui.tsx";
import { ApiFailure, identityApi, read } from "../../lib/api.ts";
import { useAction } from "../../lib/hooks.ts";

export default function SignInPage() {
  const router = useRouter();
  const { busy, error, run } = useAction();
  const [credentials, setCredentials] = useState({ email: "", password: "" });
  const [code, setCode] = useState("");
  const [needsCode, setNeedsCode] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const body = { ...credentials, email: credentials.email.trim() };
      try {
        await read(
          identityApi.POST("/v1/sessions", { body: needsCode ? { ...body, code } : body }),
        );
        router.replace("/");
      } catch (failure) {
        if (failure instanceof ApiFailure && failure.code === "two_factor_required") {
          setNeedsCode(true);
          return;
        }
        setCode("");
        throw failure;
      }
    });
  };

  return (
    <main className="door">
      <title>Connexion</title>
      <h1>{needsCode ? "Ton code" : "Connexion"}</h1>
      {/* `post` keeps the password out of the address if scripts have not loaded yet. */}
      <form method="post" onSubmit={submit}>
        {needsCode ? (
          <Field
            key="code"
            label="Code à 6 chiffres"
            hint="Il est dans ton application de codes. Un code de secours marche aussi."
            name="code"
            autoComplete="one-time-code"
            autoCapitalize="characters"
            required
            minLength={6}
            maxLength={30}
            autoFocus
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
        ) : (
          <>
            <Field
              label="Adresse e-mail"
              name="email"
              type="email"
              autoComplete="username"
              required
              value={credentials.email}
              onChange={(event) => setCredentials({ ...credentials, email: event.target.value })}
            />
            <Field
              label="Mot de passe"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              maxLength={128}
              value={credentials.password}
              onChange={(event) => setCredentials({ ...credentials, password: event.target.value })}
            />
          </>
        )}
        {error && <Notice>{error}</Notice>}
        <button type="submit" className="button" disabled={busy}>
          Se connecter
        </button>
        {needsCode && (
          <button type="button" className="link" onClick={() => setNeedsCode(false)}>
            Changer de compte
          </button>
        )}
      </form>
    </main>
  );
}
