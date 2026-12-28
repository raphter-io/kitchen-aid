import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { runMigrations, withScope } from "@app/shared";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { runner } from "node-pg-migrate";
import pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { replicaHandlers } from "./replicas.ts";

const migrations = fileURLToPath(new URL("../migrations", import.meta.url));

let container: StartedPostgreSqlContainer;
let owner: pg.Pool;
let app: pg.Pool;

interface Restaurant {
  id: string;
  butter: string;
  fridge: string;
}
let camping: Restaurant;
let bistro: Restaurant;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:18.7-alpine").start();
  owner = new pg.Pool({ connectionString: container.getConnectionUri() });
  owner.on("error", () => {}); // the database stops before its last connections do
  await owner.query("CREATE ROLE catalog_app LOGIN PASSWORD 'test'");
  await runMigrations(container.getConnectionUri(), migrations);

  const url = new URL(container.getConnectionUri());
  url.username = "catalog_app";
  url.password = "test";
  app = new pg.Pool({ connectionString: url.href });
  app.on("error", () => {});

  camping = await createRestaurant("Camping");
  bistro = await createRestaurant("Bistro");
});

afterAll(async () => {
  await app?.end();
  await owner?.end();
  await container?.stop();
});

const inside = (establishmentId: string, sql: string, values: unknown[] = []) =>
  withScope(app, { establishmentId }, (db) => db.query(sql, values));

/** Delivers an event the way the consumer does: the handler sets its own scope. */
async function receive(type: string, data: Record<string, unknown>): Promise<void> {
  const event = { id: randomUUID(), type, occurredAt: new Date().toISOString(), data };
  await withScope(app, {}, async (db) => replicaHandlers[type]?.(db, event));
}

const saveEstablishment = (establishmentId: string, name: string, version = 1) =>
  receive("identity.establishment.saved.v1", {
    establishmentId,
    name,
    timezone: "Europe/Paris",
    serviceDayCutoff: "04:00:00",
    version,
  });

const saveMember = (establishmentId: string, userId: string, displayName: string, version = 1) =>
  receive("identity.member.saved.v1", { establishmentId, userId, displayName, version });

/** Goes through the service's own account, so it also proves that these writes are allowed. */
async function createRestaurant(name: string): Promise<Restaurant> {
  const id = randomUUID();
  await saveEstablishment(id, name);
  await saveMember(id, randomUUID(), `Chef ${name}`);
  return withScope(app, { establishmentId: id }, async (db) => {
    const insert = async (sql: string, ...values: unknown[]): Promise<string> =>
      (await db.query<{ id: string }>(`${sql} RETURNING id`, [id, ...values])).rows[0]?.id ?? "";
    const butter = await insert(
      `INSERT INTO items (establishment_id, name, kind, base_unit_code, category_id)
       SELECT $1, 'Beurre doux', 'purchased', 'g', id FROM categories WHERE name LIKE 'Crémerie%'`,
    );
    const fridge = await insert(
      `INSERT INTO storage_zones (establishment_id, name, zone_type)
       VALUES ($1, 'Chambre froide', 'chilled')`,
    );
    await insert(
      `INSERT INTO item_packagings (establishment_id, item_id, label, base_quantity, is_count_default)
       VALUES ($1, $2, 'Plaquette', 250, true)`,
      butter,
    );
    await insert(
      "INSERT INTO item_aliases (establishment_id, item_id, alias) VALUES ($1, $2, 'Beurre')",
      butter,
    );
    await db.query(
      "INSERT INTO item_storage_zones (establishment_id, item_id, zone_id) VALUES ($1, $2, $3)",
      [id, butter, fridge],
    );
    await db.query(
      `INSERT INTO idempotency_keys (establishment_id, actor_id, key, request_hash)
       VALUES ($1, $1, 'key', '')`,
      [id],
    );
    const count = await insert(
      `INSERT INTO stock_counts (establishment_id, zone_id, covered_zone_ids, counted_at, actor_id, actor_type)
       VALUES ($1, $2, ARRAY[$2::uuid], now(), $1, 'user')`,
      fridge,
    );
    await insert(
      `INSERT INTO stock_count_lines
         (establishment_id, count_id, item_id, entered_quantity, entered_unit_code, counted_quantity)
       VALUES ($1, $2, $3, 1, 'kg', 1000)`,
      count,
      butter,
    );
    await insert(
      `INSERT INTO stock_movements
         (establishment_id, item_id, quantity, movement_type, occurred_at, actor_id, actor_type)
       VALUES ($1, $2, 500, 'receipt', now(), $1, 'user')`,
      butter,
    );
    const supplier = await insert(
      "INSERT INTO suppliers (establishment_id, name) VALUES ($1, 'Grossiste')",
    );
    await insert(
      `INSERT INTO supplier_contacts (establishment_id, supplier_id, name, position)
       VALUES ($1, $2, 'Camille', 1)`,
      supplier,
    );
    const product = await insert(
      `INSERT INTO supplier_products (establishment_id, supplier_id, item_id, label)
       VALUES ($1, $2, $3, 'Beurre 82 %')`,
      supplier,
      butter,
    );
    const box = await insert(
      `INSERT INTO supplier_product_packagings
         (establishment_id, product_id, position, label, base_quantity)
       VALUES ($1, $2, 0, 'Carton', 5000)`,
      product,
    );
    await insert(
      `INSERT INTO supplier_prices (establishment_id, packaging_id, price, base_quantity,
         valid_from, source, actor_id, actor_type)
       VALUES ($1, $2, 40, 5000, '2026-01-01', 'entered', $1, 'user')`,
      box,
    );
    const order = await insert(
      `INSERT INTO purchase_orders (establishment_id, supplier_id, actor_id, actor_type)
       VALUES ($1, $2, $1, 'user')`,
      supplier,
    );
    await insert(
      `INSERT INTO purchase_order_lines
         (establishment_id, order_id, packaging_id, position, quantity)
       VALUES ($1, $2, $3, 1, 2)`,
      order,
      box,
    );
    const recipe = await insert(
      "INSERT INTO recipes (establishment_id, item_id) VALUES ($1, $2)",
      butter,
    );
    const revision = await insert(
      `INSERT INTO recipe_revisions
         (establishment_id, recipe_id, number, yield_quantity, actor_id, actor_type)
       VALUES ($1, $2, 1, 100, $1, 'user')`,
      recipe,
    );
    await insert(
      `INSERT INTO recipe_lines (establishment_id, revision_id, position, item_id,
         entered_quantity, entered_unit_code, net_quantity, gross_quantity)
       VALUES ($1, $2, 1, $3, 100, 'g', 100, 100)`,
      revision,
      butter,
    );
    await insert(
      `INSERT INTO productions (establishment_id, recipe_id, revision, quantity, is_stocked,
         occurred_at, actor_id, actor_type)
       VALUES ($1, $2, 1, 100, true, now(), $1, 'user')`,
      recipe,
    );
    await db.query(
      "INSERT INTO agent_replicas (establishment_id, agent_id, name) VALUES ($1, $1, 'Helper')",
      [id],
    );
    await insert(
      `INSERT INTO journal_entries
         (establishment_id, actor_id, actor_type, action, subject_type)
       VALUES ($1, $1, 'user', 'added', 'count')`,
    );
    return { id, butter, fridge };
  });
}

const TENANT_TABLES = [
  "user_replicas",
  "categories",
  "items",
  "item_packagings",
  "item_aliases",
  "storage_zones",
  "item_storage_zones",
  "idempotency_keys",
  "stock_counts",
  "stock_count_lines",
  "stock_movements",
  "suppliers",
  "supplier_contacts",
  "supplier_products",
  "supplier_product_packagings",
  "supplier_prices",
  "purchase_orders",
  "purchase_order_lines",
  "recipes",
  "recipe_revisions",
  "recipe_lines",
  "productions",
  "agent_replicas",
  "journal_entries",
];

test.each(TENANT_TABLES)("%s: an establishment only sees its own rows", async (table) => {
  const { rows } = await inside(camping.id, `SELECT DISTINCT establishment_id FROM ${table}`);
  expect(rows).toEqual([{ establishment_id: camping.id }]);
});

test("every table with an establishment is covered by the test above", async () => {
  const { rows } = await owner.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.columns
     JOIN information_schema.tables t USING (table_schema, table_name)
     WHERE table_schema = 'public' AND column_name = 'establishment_id'
       AND t.table_type = 'BASE TABLE'`,
  );
  expect(rows.map((row) => row.table_name).sort()).toEqual([...TENANT_TABLES].sort());
});

test.each([...TENANT_TABLES, "establishment_replicas", "current_supplier_prices"])(
  "%s: nothing is visible without a scope",
  async (table) => {
    expect((await app.query(`SELECT * FROM ${table}`)).rowCount).toBe(0);
  },
);

test("an establishment cannot write into another", async () => {
  await expect(
    inside(
      camping.id,
      "INSERT INTO storage_zones (establishment_id, name, zone_type) VALUES ($1, 'Spy', 'dry')",
      [bistro.id],
    ),
  ).rejects.toThrow("row-level security");
  const update = await inside(camping.id, "UPDATE items SET name = 'Hacked' WHERE id = $1", [
    bistro.butter,
  ]);
  expect(update.rowCount).toBe(0);
});

test.each<[string, string, () => unknown[]]>([
  [
    "store an item in another establishment's zone",
    "INSERT INTO item_storage_zones (establishment_id, item_id, zone_id) VALUES ($1, $2, $3)",
    () => [camping.id, camping.butter, bistro.fridge],
  ],
  [
    "describe another establishment's item",
    `INSERT INTO item_packagings (establishment_id, item_id, label, base_quantity)
     VALUES ($1, $2, 'Spy', 1)`,
    () => [camping.id, bistro.butter],
  ],
  [
    "put a zone inside another establishment's zone",
    `INSERT INTO storage_zones (establishment_id, name, zone_type, parent_zone_id)
     VALUES ($1, 'Spy', 'dry', $2)`,
    () => [camping.id, bistro.fridge],
  ],
])("an establishment cannot %s", async (_, sql, values) => {
  await expect(inside(camping.id, sql, values())).rejects.toThrow("foreign key");
});

const newItem = (name: string) =>
  inside(
    camping.id,
    `INSERT INTO items (establishment_id, name, kind, base_unit_code)
     VALUES ($1, $2, 'purchased', 'g') RETURNING id`,
    [camping.id, name],
  );

test("two items cannot share a name, unless one is archived", async () => {
  await expect(newItem("BEURRE DOUX")).rejects.toThrow("items_name_key");
  const { rows } = await newItem("Farine");
  await inside(camping.id, "UPDATE items SET archived_at = now() WHERE id = $1", [rows[0].id]);
  await expect(newItem("farine")).resolves.toBeDefined();
});

test("two zones can share a name only in different places", async () => {
  const add = (parent: string | null) =>
    inside(
      camping.id,
      `INSERT INTO storage_zones (establishment_id, name, zone_type, parent_zone_id)
       VALUES ($1, 'Bac', 'chilled', $2)`,
      [camping.id, parent],
    );
  await add(null);
  await add(camping.fridge);
  await expect(add(null)).rejects.toThrow("storage_zones_name_key");
  await expect(add(camping.fridge)).rejects.toThrow("storage_zones_name_key");
});

test("an item has a single packaging to count with", async () => {
  await expect(
    inside(
      camping.id,
      `INSERT INTO item_packagings (establishment_id, item_id, label, base_quantity, is_count_default)
       VALUES ($1, $2, 'Carton', 5000, true)`,
      [camping.id, camping.butter],
    ),
  ).rejects.toThrow("item_packagings_count_default_key");
});

test("quantities are exact", async () => {
  const { rows } = await inside(camping.id, "SELECT 0.1::numeric(14,3) + 0.2 AS sum");
  expect(rows[0].sum).toBe("0.300");
});

test("units of the same nature convert, counted ones do not", async () => {
  const { rows } = await app.query("SELECT code, factor::float FROM units ORDER BY position");
  expect(Object.fromEntries(rows.map(({ code, factor }) => [code, factor]))).toEqual({
    g: 1,
    kg: 1000,
    ml: 1,
    cl: 10,
    l: 1000,
    pc: null,
    portion: null,
  });
});

test.each([
  ["delete an item", "DELETE FROM items"],
  ["rewrite a movement", "UPDATE stock_movements SET quantity = 1"],
  ["delete a count", "DELETE FROM stock_counts"],
  ["rewrite a price", "UPDATE supplier_prices SET price = 1"],
  ["rewrite what a recipe said", "UPDATE recipe_lines SET net_quantity = 1"],
  ["rewrite a production", "UPDATE productions SET quantity = 1"],
  ["rewrite the journal", "UPDATE journal_entries SET actor_type = 'user'"],
  ["erase the journal", "DELETE FROM journal_entries"],
  ["add a unit", "INSERT INTO units VALUES ('x', 'x', 'count', NULL, 9)"],
  ["turn isolation off", "ALTER TABLE items DISABLE ROW LEVEL SECURITY"],
])("the service cannot %s", async (_, sql) => {
  await expect(inside(camping.id, sql)).rejects.toThrow(/permission denied|must be owner/);
});

test("a new establishment starts with a list of categories, then changes it freely", async () => {
  const names = async () =>
    (
      await inside(
        camping.id,
        "SELECT name FROM categories WHERE archived_at IS NULL ORDER BY position",
      )
    ).rows.map((row) => row.name);
  expect(await names()).toHaveLength(11);

  await inside(camping.id, "UPDATE categories SET archived_at = now() WHERE name = 'Boissons'");
  await saveEstablishment(camping.id, "Camping", 2);
  expect(await names()).not.toContain("Boissons");
  expect(await names()).toHaveLength(10);
});

test("an event that arrives late does not bring an old name back", async () => {
  const user = randomUUID();
  await saveMember(camping.id, user, "New name", 5);
  await saveMember(camping.id, user, "Old name", 4);
  await saveEstablishment(camping.id, "Camping des Pins", 9);
  await saveEstablishment(camping.id, "Camping", 8);

  const member = await inside(
    camping.id,
    "SELECT display_name FROM user_replicas WHERE user_id = $1",
    [user],
  );
  expect(member.rows).toEqual([{ display_name: "New name" }]);
  const establishment = await inside(camping.id, "SELECT name FROM establishment_replicas");
  expect(establishment.rows).toEqual([{ name: "Camping des Pins" }]);
});

test("the journal starts with what is already known", async () => {
  const options = {
    databaseUrl: container.getConnectionUri(),
    dir: migrations,
    migrationsTable: "schema_migrations",
    log: () => {},
  };
  await runner({ ...options, direction: "down", file: "20270101100000_create-journal" });
  await runMigrations(options.databaseUrl, migrations);

  const { rows } = await inside(
    camping.id,
    `SELECT action, subject_type AS type, subject_name AS name, changes, lines
     FROM journal_entries ORDER BY subject_type`,
  );
  const line = { itemName: "Beurre doux", baseUnit: "g", previous: null, fromZone: null };
  expect(rows).toMatchObject([
    { action: "added", type: "count", name: "Chambre froide" },
    { action: "added", type: "order", name: "Grossiste", lines: [] },
    {
      action: "added",
      type: "price",
      name: "Beurre doux, Carton, Grossiste",
      changes: [
        { field: "price", from: null, to: 40, unit: "EUR" },
        { field: "validFrom", to: "2026-01-01" },
      ],
    },
    { action: "added", type: "production", name: "Beurre doux", lines: [{ quantity: 100 }] },
    { action: "added", type: "receipt", name: null, lines: [{ ...line, quantity: 500 }] },
    { action: "added", type: "recipe", name: "Beurre doux" },
  ]);
  expect(rows[0].lines).toEqual([
    { ...line, itemId: camping.butter, quantity: 1000, zone: "Chambre froide" },
  ]);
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
