"use client";

import { type FormEvent, useState } from "react";
import { encode } from "uqr";
import { ApiFailure, identityApi, read } from "../lib/api.ts";
import { useAction } from "../lib/hooks.ts";
import { useKitchen } from "./kitchen.tsx";
import { Field, Notice } from "./ui.tsx";

type Step =
  | { name: "idle" }
  | { name: "password" }
  | { name: "scan"; secret: string; uri: string }
  | { name: "recovery"; codes: string[] };

export function TwoFactorSetup() {
  const { me, mustSecure, refresh } = useKitchen();
  const { busy, error, run } = useAction();
  const [step, setStep] = useState<Step>(mustSecure ? { name: "password" } : { name: "idle" });

  const start = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const code = String(form.get("code") ?? "").trim();
    void run(async () => {
      const body = { password: String(form.get("password")), ...(code && { code }) };
      const setup = await read(identityApi.POST("/v1/me/two-factor", { body }));
      setStep({ name: "scan", ...setup });
    });
  };

  const confirm = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("code")).trim();
    void run(async () => {
      const { recoveryCodes } = await read(
        identityApi.POST("/v1/me/two-factor/confirmation", { body: { code } }),
      ).catch((failure) => {
        // Started again elsewhere, or already finished in another tab.
        if (failure instanceof ApiFailure && failure.code === "no_setup_in_progress") {
          setStep({ name: "password" });
        }
        throw failure;
      });
      setStep({ name: "recovery", codes: recoveryCodes });
    });
  };

  const finish = async () => {
    setStep({ name: "idle" });
    await refresh();
  };

  return (
    <section aria-labelledby="two-factor">
      <h2 id="two-factor">Double authentification</h2>
      {step.name === "idle" && (
        <>
          <p>
            {me.twoFactorEnabled
              ? "Activée. Un code de ton téléphone est demandé à chaque connexion."
              : "Désactivée. Un code de ton téléphone protégerait ton compte même si on vole ton mot de passe."}
          </p>
          <button type="button" className="link" onClick={() => setStep({ name: "password" })}>
            {me.twoFactorEnabled ? "Changer de téléphone" : "Activer"}
          </button>
        </>
      )}
      {step.name === "password" && (
        <form method="post" onSubmit={start}>
          <Field
            label="Confirme ton mot de passe"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            maxLength={128}
          />
          {me.twoFactorEnabled && (
            <Field
              label="Code actuel"
              hint="Celui de l’ancien téléphone, ou un code de secours."
              name="code"
              autoComplete="one-time-code"
              required
              minLength={6}
              maxLength={30}
            />
          )}
          <button type="submit" className="button" disabled={busy}>
            Continuer
          </button>
        </form>
      )}
      {step.name === "scan" && (
        <form method="post" onSubmit={confirm}>
          <p>
            Ajoute ce compte dans une application de codes, comme Google Authenticator ou celle de
            ton téléphone.
          </p>
          <p>
            <a className="button quiet" href={step.uri}>
              Ouvrir mon application de codes
            </a>
          </p>
          <p>Depuis un autre appareil, scanne ce dessin :</p>
          <QrCode text={step.uri} />
          <p>
            Ou tape cette clé : <code>{step.secret.match(/.{1,4}/g)?.join(" ")}</code>
          </p>
          <Field
            label="Code à 6 chiffres affiché"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            minLength={6}
            maxLength={10}
          />
          <button type="submit" className="button" disabled={busy}>
            Activer
          </button>
        </form>
      )}
      {step.name === "recovery" && (
        <>
          <p>
            <strong>Note ces codes de secours maintenant.</strong> Ils ne seront plus affichés.
            Chacun remplace ton téléphone une fois, si tu le perds.
          </p>
          <ul className="codes">
            {step.codes.map((code) => (
              <li key={code}>
                <code>{code}</code>
              </li>
            ))}
          </ul>
          <button type="button" className="button" onClick={finish}>
            J’ai noté mes codes
          </button>
        </>
      )}
      {error && <Notice>{error}</Notice>}
    </section>
  );
}

function QrCode({ text }: { text: string }) {
  const { data, size } = encode(text, { border: 2 });
  const path = data
    .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : "")))
    .join("");
  return (
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="QR code à scanner">
      <path d={path} />
    </svg>
  );
}
