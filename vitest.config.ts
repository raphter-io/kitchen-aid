import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const source = (path: string) => fileURLToPath(new URL(`./packages/${path}.ts`, import.meta.url));

export default defineConfig({
  // Tests read the packages' source, so they never run against a stale build.
  resolve: {
    alias: {
      "@app/contracts/testing": source("contracts/src/testing"),
      "@app/contracts": source("contracts/src/index"),
      "@app/shared": source("shared/src/index"),
    },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["{apps,packages,services}/*/src/**/*.test.ts"],
          exclude: ["**/*.integration.test.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          include: ["{packages,services}/*/src/**/*.integration.test.ts"],
          testTimeout: 30_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
});
