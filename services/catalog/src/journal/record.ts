import type { AccessTokenClaims } from "@app/contracts";
import type pg from "pg";

// Writing in the journal. Call these in the transaction that makes the change, once it is made.

type Value = string | number | boolean | null | string[];

/** A thing as people read it: names instead of ids. `unit` is the one of a quantity. */
export type Snapshot = Record<string, Value | { value: Value; unit: string }>;

type Action = "added" | "changed" | "archived" | "restored" | "cancelled" | "sent" | "received";

interface Subject {
  type:
    | "item"
    | "category"
    | "zone"
    | "supplier"
    | "product"
    | "price"
    | "order"
    | "recipe"
    | "production"
    | "count"
    | "receipt"
    | "issue"
    | "waste"
    | "transfer";
  id: string | null;
  name: string | null;
}

interface Change {
  field: string;
  from: Value;
  to: Value;
  unit: string | null;
}

interface Entry {
  action: Action;
  subject: Subject;
  changes?: Change[];
  occurredAt?: Date;
  /** Where the lines come from: see the functions of the same name in the database. */
  lines?: { movements: string[] } | { count: string } | { production: string };
}

/** `yes` is more telling than nothing, `no` and an empty list are not. */
const saysNothing = (value: Value) =>
  value === null || value === false || (Array.isArray(value) && value.length === 0);

const read = (field: Snapshot[string] | undefined): { value: Value; unit: string | null } =>
  typeof field === "object" && field !== null && !Array.isArray(field)
    ? field
    : { value: field ?? null, unit: null };

/** What differs between two readings. Without the first, all that something new started with. */
export function compare(before: Snapshot | undefined, after: Snapshot): Change[] {
  return Object.keys(after).flatMap((field) => {
    const { value: to, unit } = read(after[field]);
    const { value: from } = read(before?.[field]);
    const same = before ? JSON.stringify(from) === JSON.stringify(to) : saysNothing(to);
    return same ? [] : [{ field, from, to, unit }];
  });
}

export async function record(
  db: pg.PoolClient,
  access: AccessTokenClaims,
  { action, subject, changes = [], occurredAt, lines }: Entry,
): Promise<void> {
  // Saving a form without touching anything is not worth a line.
  if (action === "changed" && changes.length === 0) return;
  await db.query(
    `INSERT INTO journal_entries (establishment_id, actor_id, actor_type, action, subject_type,
       subject_id, subject_name, changes, occurred_at, lines)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CASE
       WHEN $10::uuid[] IS NOT NULL THEN journal_movement_lines($10)
       WHEN $11::uuid IS NOT NULL THEN journal_count_lines($11)
       WHEN $12::uuid IS NOT NULL THEN journal_production_lines($12)
       ELSE '[]' END)`,
    [
      access.establishment,
      access.sub,
      access.actor,
      action,
      subject.type,
      subject.id,
      subject.name,
      JSON.stringify(changes),
      occurredAt,
      lines && "movements" in lines ? lines.movements : null,
      lines && "count" in lines ? lines.count : null,
      lines && "production" in lines ? lines.production : null,
    ],
  );
}

/** Keeps the name of an agent, told by its access token, for whoever reads what it did. */
export async function rememberAgent(db: pg.PoolClient, access: AccessTokenClaims): Promise<void> {
  if (access.actor !== "agent" || !access.name) return;
  await db.query(
    `INSERT INTO agent_replicas (establishment_id, agent_id, name) VALUES ($1, $2, $3)
     ON CONFLICT (establishment_id, agent_id) DO UPDATE SET name = excluded.name
     WHERE agent_replicas.name <> excluded.name`,
    [access.establishment, access.sub, access.name],
  );
}
