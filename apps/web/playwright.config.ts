import { defineConfig, devices } from "@playwright/test";

/** Runs against the local stack: docker compose -f deploy/compose.yaml up --build --wait */
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  use: {
    ...devices["Pixel 7"],
    baseURL: `http://localhost:${process.env.GATEWAY_PORT ?? 8080}`,
    locale: "fr-FR",
    trace: "off",
    screenshot: "only-on-failure",
  },
});
