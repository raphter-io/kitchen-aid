import { expect, test } from "vitest";
import { requireEnv } from "./env.ts";

test("renvoie les variables demandées, et seulement elles", () => {
  const env = { DATABASE_URL: "postgres://localhost/test", PORT: "3000", AUTRE: "x" };

  expect(requireEnv(["DATABASE_URL", "PORT"], env)).toEqual({
    DATABASE_URL: "postgres://localhost/test",
    PORT: "3000",
  });
});

test("nomme toutes les variables absentes ou vides en une seule erreur", () => {
  const env = { DATABASE_URL: " ", PORT: "3000" };

  expect(() => requireEnv(["DATABASE_URL", "PORT", "RABBITMQ_URL"], env)).toThrow(
    "Variables d'environnement manquantes : DATABASE_URL, RABBITMQ_URL",
  );
});

test("n'affiche pas la valeur des variables présentes", () => {
  const env = { TOKEN: "valeur-privee" };

  expect(() => requireEnv(["TOKEN", "PORT"], env)).toThrow(/^(?!.*valeur-privee).*$/);
});
