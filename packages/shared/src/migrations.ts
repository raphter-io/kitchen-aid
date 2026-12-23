import { runner } from "node-pg-migrate";

/** Applies pending migrations. A database lock keeps two runs from overlapping. */
export async function runMigrations(databaseUrl: string, dir: string): Promise<string[]> {
  const applied = await runner({
    databaseUrl,
    dir,
    direction: "up",
    migrationsTable: "schema_migrations",
    log: () => {},
  });
  return applied.map((migration) => migration.name);
}
