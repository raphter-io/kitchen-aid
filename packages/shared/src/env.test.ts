import { expect, test } from "vitest";
import { requireEnv } from "./env.ts";

test("returns the requested variables and nothing else", () => {
  const env = { DATABASE_URL: "postgres://localhost/test", PORT: "3000", OTHER: "x" };

  expect(requireEnv(["DATABASE_URL", "PORT"], env)).toEqual({
    DATABASE_URL: "postgres://localhost/test",
    PORT: "3000",
  });
});

test("names every missing or blank variable in a single error", () => {
  const env = { DATABASE_URL: " ", PORT: "3000" };

  expect(() => requireEnv(["DATABASE_URL", "PORT", "RABBITMQ_URL"], env)).toThrow(
    "Missing environment variables: DATABASE_URL, RABBITMQ_URL",
  );
});

test("does not print the value of variables that are set", () => {
  const env = { TOKEN: "private-value" };

  expect(() => requireEnv(["TOKEN", "PORT"], env)).toThrow(/^(?!.*private-value).*$/);
});
