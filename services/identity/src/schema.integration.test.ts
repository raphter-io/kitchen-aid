import { randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { runMigrations, type Scope, withScope } from "@app/shared";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { runner } from "node-pg-migrate";
import pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";

const migrations = fileURLToPath(new URL("../migrations", import.meta.url));

let container: StartedPostgreSqlContainer;
let owner: pg.Pool;
let app: pg.Pool;

interface Restaurant {
  id: string;
  roleId: string;
  chef: string;
}
let camping: Restaurant;
let bistro: Restaurant;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:18.7-alpine").start();
  owner = new pg.Pool({ connectionString: container.getConnectionUri() });
  await owner.query("CREATE ROLE identity_app LOGIN PASSWORD 'test'");
  await runMigrations(container.getConnectionUri(), migrations);

  const url = new URL(container.getConnectionUri());
  url.username = "identity_app";
  url.password = "test";
  app = new pg.Pool({ connectionString: url.href });

  camping = await createRestaurant("Camping");
  bistro = await createRestaurant("Bistro");
});

afterAll(async () => {
  await app?.end();
  await owner?.end();
  await container?.stop();
});

/** Goes through the service's own account, so it also proves that these writes are allowed. */
async function createRestaurant(name: string): Promise<Restaurant> {
  const [id, roleId, chef] = [randomUUID(), randomUUID(), randomUUID()];
  await withScope(app, { establishmentId: id, userId: chef }, async (db) => {
    await db.query("INSERT INTO users (id, email, display_name) VALUES ($1, $2, $3)", [
      chef,
      `${name}@example.com`,
      `Chef ${name}`,
    ]);
    await db.query("INSERT INTO establishments (id, name, owner_user_id) VALUES ($1, $2, $3)", [
      id,
      name,
      chef,
    ]);
    await db.query("INSERT INTO roles (id, establishment_id, name) VALUES ($1, $2, 'Chef')", [
      roleId,
      id,
    ]);
    await db.query(
      `INSERT INTO role_permissions (establishment_id, role_id, permission_code)
       SELECT $1, $2, code FROM permissions`,
      [id, roleId],
    );
    await db.query(
      `INSERT INTO memberships (establishment_id, user_id, role_id, starts_on)
       VALUES ($1, $2, $3, '2026-01-01')`,
      [id, chef, roleId],
    );
    await db.query(
      `INSERT INTO invitations (establishment_id, email, role_id, token_hash, invited_by, expires_at)
       VALUES ($1, 'new@example.com', $2, $3, $4, now() + interval '1 day')`,
      [id, roleId, randomBytes(32), chef],
    );
    await db.query(
      "INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day')",
      [chef, randomBytes(32)],
    );
    const token = await db.query<{ id: string }>(
      `INSERT INTO agent_tokens (establishment_id, agent_name, token_hash, created_by)
       VALUES ($1, 'Agent', $2, $3) RETURNING id`,
      [id, randomBytes(32), chef],
    );
    await db.query(
      `INSERT INTO agent_token_permissions (establishment_id, agent_token_id, permission_code)
       VALUES ($1, $2, 'stock.view')`,
      [id, token.rows[0]?.id],
    );
    await db.query(
      `INSERT INTO security_events (establishment_id, actor_type, actor_id, event_type)
       VALUES ($1, 'user', $2, 'test')`,
      [id, chef],
    );
  });
  return { id, roleId, chef };
}

const inScope = (scope: Scope, sql: string, values: unknown[] = []) =>
  withScope(app, scope, (db) => db.query(sql, values));

const TENANT_TABLES = [
  "roles",
  "role_permissions",
  "memberships",
  "invitations",
  "agent_tokens",
  "agent_token_permissions",
  "security_events",
];

test.each(TENANT_TABLES)("%s: an establishment only sees its own rows", async (table) => {
  const { rows } = await inScope(
    { establishmentId: camping.id },
    `SELECT DISTINCT establishment_id FROM ${table}`,
  );
  expect(rows).toEqual([{ establishment_id: camping.id }]);
});

test("every table with an establishment is covered by the test above", async () => {
  const { rows } = await owner.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.columns
     WHERE table_schema = 'public' AND column_name = 'establishment_id'`,
  );
  expect(rows.map((row) => row.table_name).sort()).toEqual([...TENANT_TABLES].sort());
});

test.each([...TENANT_TABLES, "users", "establishments", "sessions", "recovery_codes"])(
  "%s: nothing is visible without a scope",
  async (table) => {
    expect((await app.query(`SELECT * FROM ${table}`)).rowCount).toBe(0);
  },
);

test("the scope does not leak to the next query on the same connection", async () => {
  const single = new pg.Pool({ ...app.options, max: 1 });
  await withScope(single, { establishmentId: camping.id }, (db) => db.query("SELECT 1"));
  expect((await single.query("SELECT * FROM roles")).rowCount).toBe(0);
  await single.end();
});

test("an establishment cannot write into another", async () => {
  await expect(
    inScope(
      { establishmentId: camping.id },
      "INSERT INTO roles (establishment_id, name) VALUES ($1, 'Spy')",
      [bistro.id],
    ),
  ).rejects.toThrow("row-level security");

  const update = await inScope(
    { establishmentId: camping.id },
    "UPDATE establishments SET name = 'Hacked' WHERE id = $1",
    [bistro.id],
  );
  expect(update.rowCount).toBe(0);
});

test("a member cannot be given another establishment's role", async () => {
  await expect(
    inScope(
      { establishmentId: camping.id },
      "UPDATE memberships SET role_id = $1 WHERE user_id = $2",
      [bistro.roleId, camping.chef],
    ),
  ).rejects.toThrow("foreign key");
});

test("a person sees their establishments and colleagues, not other people", async () => {
  const mine = await inScope({ userId: camping.chef }, "SELECT id FROM establishments");
  expect(mine.rows).toEqual([{ id: camping.id }]);

  const people = await inScope({ establishmentId: camping.id }, "SELECT id FROM users");
  expect(people.rows).toEqual([{ id: camping.chef }]);
});

test("a colleague can be seen but not changed", async () => {
  const { rowCount } = await inScope(
    { establishmentId: camping.id },
    "UPDATE users SET display_name = 'Other' WHERE id = $1",
    [camping.chef],
  );
  expect(rowCount).toBe(0);
});

test("a person cannot hold two roles at once in an establishment", async () => {
  await expect(
    inScope(
      { establishmentId: camping.id },
      `INSERT INTO memberships (establishment_id, user_id, role_id, starts_on)
       VALUES ($1, $2, $3, '2026-06-01')`,
      [camping.id, camping.chef, camping.roleId],
    ),
  ).rejects.toThrow("memberships_one_at_a_time");
});

test("two accounts cannot share an email address, whatever the case", async () => {
  const id = randomUUID();
  await expect(
    inScope(
      { userId: id },
      "INSERT INTO users (id, email, display_name) VALUES ($1, 'CAMPING@EXAMPLE.COM', 'Twin')",
      [id],
    ),
  ).rejects.toThrow("users_email_key");
});

test.each([
  ["change the security log", "UPDATE security_events SET event_type = 'x'"],
  ["erase the security log", "DELETE FROM security_events"],
  ["delete an account", "DELETE FROM users"],
  ["add a permission", "INSERT INTO permissions VALUES ('a.b', 'x')"],
  ["turn isolation off", "ALTER TABLE roles DISABLE ROW LEVEL SECURITY"],
])("the service cannot %s", async (_, sql) => {
  await expect(inScope({ establishmentId: camping.id }, sql)).rejects.toThrow(
    /permission denied|must be owner/,
  );
});

test("each change raises the version of a row", async () => {
  const { rows } = await inScope(
    { establishmentId: camping.id },
    "UPDATE roles SET name = 'Head chef' WHERE id = $1 RETURNING version",
    [camping.roleId],
  );
  expect(rows).toEqual([{ version: 2 }]);
});

// Last: it empties the database.
test("migrations can be undone and applied again", async () => {
  const options = {
    databaseUrl: container.getConnectionUri(),
    dir: migrations,
    migrationsTable: "schema_migrations",
    log: () => {},
  };
  const down = await runner({ ...options, direction: "down", count: Number.POSITIVE_INFINITY });
  expect(down.length).toBeGreaterThan(1);
  const up = await runMigrations(options.databaseUrl, migrations);
  expect(up.length).toBe(down.length);
});
