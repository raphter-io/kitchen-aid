import { fileURLToPath } from "node:url";
import { requireEnv, runMigrations } from "@app/shared";

const { DATABASE_URL } = requireEnv(["DATABASE_URL"]);
const applied = await runMigrations(
  DATABASE_URL,
  fileURLToPath(new URL("../migrations", import.meta.url)),
);
console.log(JSON.stringify({ message: "Migrations applied", applied }));
