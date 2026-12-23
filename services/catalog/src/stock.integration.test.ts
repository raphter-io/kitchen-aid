import { randomUUID } from "node:crypto";
import { withScope } from "@app/shared";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { startCatalog } from "./testing.ts";

let catalog: Awaited<ReturnType<typeof startCatalog>>;
let app: pg.Pool;
let establishmentId: string;
let item: string;
let fridge: string;
let shelf: string; // in the fridge
let freezer: string;

beforeAll(async () => {
  catalog = await startCatalog();
  app = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  app.on("error", () => {}); // the database stops before its last connections do
});
afterAll(async () => {
  await app?.end();
  await catalog?.stop();
});

const query = async (sql: string, values: unknown[] = []) =>
  (await withScope(app, { establishmentId }, (db) => db.query(sql, values))).rows;

beforeEach(async () => {
  establishmentId = await catalog.newEstablishment("Auberge");
  const zone = async (name: string, parent: string | null = null) =>
    (
      await query(
        `INSERT INTO storage_zones (establishment_id, name, zone_type, parent_zone_id)
         VALUES ($1, $2, 'chilled', $3) RETURNING id`,
        [establishmentId, name, parent],
      )
    )[0].id;
  fridge = await zone("Frigo");
  shelf = await zone("Étagère", fridge);
  freezer = await zone("Congélateur");
  item = await newItem("Frites");
});

const newItem = async (name: string): Promise<string> =>
  (
    await query(
      `INSERT INTO items (establishment_id, name, kind, base_unit_code)
       VALUES ($1, $2, 'purchased', 'g') RETURNING id`,
      [establishmentId, name],
    )
  )[0].id;

/** Times are hours of a day in June: `at(20.5)` is 8:30 p.m. UTC. */
const at = (hour: number) => new Date(Date.UTC(2026, 5, 10) + hour * 3_600_000);

const covered = (zone: string | null) =>
  zone === null ? [] : zone === fridge ? [fridge, shelf] : [zone];

async function count(hour: number, zone: string | null, quantities: number[], of = item) {
  const [{ id }] = await query(
    `INSERT INTO stock_counts
       (establishment_id, zone_id, covered_zone_ids, counted_at, actor_id, actor_type)
     VALUES ($1, $2, $3, $4, $1, 'user') RETURNING id`,
    [establishmentId, zone, covered(zone), at(hour)],
  );
  for (const quantity of quantities) {
    await query(
      `INSERT INTO stock_count_lines
         (establishment_id, count_id, item_id, entered_quantity, entered_unit_code, counted_quantity)
       VALUES ($1, $2, $3, $4, 'g', $4)`,
      [establishmentId, id, of, quantity],
    );
  }
}

async function move(hour: number, zone: string | null, quantity: number, columns = {}) {
  const row = {
    establishment_id: establishmentId,
    item_id: item,
    zone_id: zone,
    quantity,
    movement_type: quantity > 0 ? "receipt" : "issue",
    occurred_at: at(hour),
    actor_id: randomUUID(),
    actor_type: "agent",
    ...columns,
  };
  const names = Object.keys(row);
  const [saved] = await query(
    `INSERT INTO stock_movements (${names.join(", ")})
     VALUES (${names.map((_, index) => `$${index + 1}`).join(", ")}) RETURNING *`,
    Object.values(row),
  );
  return saved;
}

async function stock(hour = 1000, of = item): Promise<Map<string | null, number>> {
  const rows = await query("SELECT zone_id, quantity::float FROM stock_at($1, $2)", [
    at(hour),
    [of],
  ]);
  return new Map(rows.map((row) => [row.zone_id, row.quantity]));
}
const total = async (hour?: number, of?: string) =>
  [...(await stock(hour, of)).values()].reduce((sum, quantity) => sum + quantity, 0);

test("the stock is the last count plus the movements since", async () => {
  await move(8, fridge, 900);
  await count(10, fridge, [500]);
  await move(11, fridge, 200);
  await move(12, fridge, -50.5);
  expect(await total()).toBe(649.5);
  expect(await total(11.5)).toBe(700);
  expect(await total(9)).toBe(900);
  expect(await total(7)).toBe(0);
});

test("only the items that were counted are affected, and zero means none left", async () => {
  const butter = await newItem("Beurre");
  await count(8, fridge, [300]);
  await count(8, fridge, [200], butter);
  await count(10, fridge, [0]);
  expect(await total()).toBe(0);
  expect(await total(undefined, butter)).toBe(200);
});

test("several lines for the same item add up", async () => {
  await count(8, fridge, [2000, 2250]);
  expect(await total()).toBe(4250);
});

test("what is recorded late counts at the time it happened", async () => {
  await count(10, fridge, [500]);
  await move(9, fridge, 1000); // already there when it was counted
  expect(await total()).toBe(500);
  await count(8, fridge, [9000]); // older than the count we have
  expect(await total()).toBe(500);
});

test("counting a zone leaves the others alone", async () => {
  await count(8, fridge, [300]);
  await count(8, freezer, [700]);
  await count(10, fridge, [100]);
  expect(await stock()).toEqual(
    new Map([
      [fridge, 100],
      [freezer, 700],
      // Nothing is without a place.
    ]),
  );
});

test("counting a zone settles its sub-zones, even if they are moved later", async () => {
  await count(8, shelf, [300]);
  await count(10, fridge, [250]);
  await query("UPDATE storage_zones SET parent_zone_id = NULL WHERE id = $1", [shelf]);
  expect(await total()).toBe(250);
  await count(11, shelf, [100]);
  expect(await total()).toBe(350);
});

test("a count also settles what was used without saying from where", async () => {
  await count(8, fridge, [2000]);
  await move(9, null, -500);
  expect(await total()).toBe(1500);
  await count(10, fridge, [1500]);
  expect(await total()).toBe(1500);
});

test("a count of the whole kitchen settles every zone", async () => {
  await count(8, fridge, [300]);
  await move(9, freezer, 700);
  await count(10, null, [800]);
  expect(await total()).toBe(800);
  await move(11, freezer, 100);
  expect(await total()).toBe(900);
});

test("a transfer changes the zones, not the total", async () => {
  await count(8, freezer, [1000]);
  const transfer = { movement_type: "transfer", transfer_group_id: randomUUID() };
  await move(9, freezer, -400, transfer);
  await move(9, fridge, 400, transfer);
  expect(await total()).toBe(1000);
  expect((await stock()).get(fridge)).toBe(400);
});

test("a movement is cancelled by the opposite one, at the same time", async () => {
  const receipt = await move(9, fridge, 1000);
  await count(10, fridge, [800]);
  const reversal = { movement_type: "receipt", reverses_id: receipt.id };
  await expect(move(11, fridge, -1000, reversal)).rejects.toThrow("foreign key");
  await move(9, fridge, -1000, reversal);
  expect(await total()).toBe(800); // the count had the last word
  expect(await total(9.5)).toBe(0);
  await expect(move(9, fridge, -1000, reversal)).rejects.toThrow("reverses_id");
});

test.each([
  ["a receipt that removes", -1, { movement_type: "receipt" }],
  ["a loss that adds", 1, { movement_type: "waste" }],
  ["a movement of nothing", 0, {}],
  ["a transfer without its other half", 1, { movement_type: "transfer" }],
])("%s is refused", async (_, quantity, columns) => {
  await expect(move(9, fridge, quantity, columns)).rejects.toThrow("check constraint");
});

test("a packaging of another item is refused", async () => {
  const butter = await newItem("Beurre");
  const [packaging] = await query(
    `INSERT INTO item_packagings (establishment_id, item_id, label, base_quantity)
     VALUES ($1, $2, 'Plaquette', 250) RETURNING id`,
    [establishmentId, butter],
  );
  await count(8, fridge, [1]);
  await expect(
    query(
      `INSERT INTO stock_count_lines
         (establishment_id, count_id, item_id, entered_quantity, packaging_id, counted_quantity)
       SELECT $1, id, $2, 1, $3, 250 FROM stock_counts`,
      [establishmentId, item, packaging.id],
    ),
  ).rejects.toThrow("foreign key");
});

test("the end of the night belongs to the day before, in local time", async () => {
  const day = async (hour: number) =>
    (await query("SELECT service_day($1)::text AS day", [at(hour)]))[0].day;
  // In June, Paris is two hours ahead of UTC and the day changes at 4 a.m.
  expect(await day(25)).toBe("2026-06-10");
  expect(await day(26)).toBe("2026-06-11");
  await move(25, fridge, 10);
  const [movement] = await query("SELECT service_date::text FROM stock_movements");
  expect(movement.service_date).toBe("2026-06-10");
});

test("the stock is right after any mix of counts and movements, in any order", async () => {
  // A fixed series of draws: a failure can be replayed.
  let seed = 7;
  const draw = (limit: number) => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed % limit;
  };
  for (let round = 0; round < 15; round++) {
    const subject = await newItem(`Article ${round}`);
    const zones = [fridge, shelf, freezer, null];
    const facts = Array.from({ length: 14 }, (_, hour) => ({
      hour,
      zone: zones[draw(4)] ?? null,
      quantity: draw(1000) + 1,
      kind: draw(3),
    }));

    // Recorded in a random order...
    const shuffled = facts.map((fact) => ({ fact, rank: draw(1000) }));
    for (const { fact } of shuffled.sort((a, b) => a.rank - b.rank)) {
      if (fact.kind === 0) await count(fact.hour, fact.zone, [fact.quantity], subject);
      else {
        const quantity = fact.kind === 1 ? fact.quantity : -fact.quantity;
        await move(fact.hour, fact.zone, quantity, { item_id: subject });
      }
    }

    // ...and replayed by hand in the order it happened.
    const expected = new Map<string | null, number>();
    for (const { zone, quantity, kind } of facts) {
      if (kind === 0) {
        const settled = zone === null ? [...expected.keys()] : [...covered(zone), null];
        for (const place of settled) if (expected.has(place)) expected.set(place, 0);
        expected.set(zone, quantity);
      } else {
        expected.set(zone, (expected.get(zone) ?? 0) + (kind === 1 ? quantity : -quantity));
      }
    }
    expect(await stock(1000, subject), `round ${round}`).toEqual(expected);
  }
});
