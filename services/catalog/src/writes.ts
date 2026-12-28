import { createHash } from "node:crypto";
import type { AccessTokenClaims } from "@app/contracts";
import { ApiError, withScope } from "@app/shared";
import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import pg from "pg";
import { rememberAgent } from "./journal/record.ts";

const nameTaken = () => new ApiError(409, "name_taken", "This name is already used");

/** What a broken database rule means for the caller. */
const REFUSALS: Readonly<Record<string, () => ApiError>> = {
  items_name_key: nameTaken,
  item_aliases_alias_key: nameTaken,
  item_packagings_label_key: nameTaken,
  categories_name_key: nameTaken,
  storage_zones_name_key: nameTaken,
  suppliers_name_key: nameTaken,
  supplier_products_reference_key: () =>
    new ApiError(409, "reference_taken", "This supplier already has this reference"),
  items_base_unit_code_fkey: () => new ApiError(400, "unknown_unit", "No such unit"),
  suppliers_online_orders_need_website: () =>
    new ApiError(400, "website_required", "Taking orders online needs a website"),
  recipes_item_key: () => new ApiError(409, "recipe_exists", "This item already has a recipe"),
  recipes_vat_rate_code_fkey: () => new ApiError(400, "unknown_vat_rate", "No such VAT rate"),
  items_vat_rate_code_fkey: () => new ApiError(400, "unknown_vat_rate", "No such VAT rate"),
};

/** Runs a change on behalf of the caller, in one transaction. */
export async function change<Result>(
  pool: pg.Pool,
  access: AccessTokenClaims,
  work: (db: pg.PoolClient) => Promise<Result>,
): Promise<Result> {
  const { establishment: establishmentId } = access;
  try {
    return await withScope(pool, { establishmentId }, async (db) => {
      // One change at a time in an establishment. Rules that span several rows, such as
      // names that must not clash with aliases, can then be checked before writing.
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [establishmentId]);
      await rememberAgent(db, access);
      return work(db);
    });
  } catch (error) {
    const refusal =
      error instanceof pg.DatabaseError && error.constraint && REFUSALS[error.constraint];
    throw refusal ? refusal() : error;
  }
}

/** A request that adds something, and the key that recognizes it when it is repeated. */
export interface Creation<Body> {
  key: string;
  body: Body;
  /** What is being added, so that a key cannot be reused for something else. */
  target: string;
}

/** Like `change`, but a repeated request gets the first answer and adds nothing. */
export async function create<Body, Result>(
  pool: pg.Pool,
  access: AccessTokenClaims,
  { key, body, target }: Creation<Body>,
  work: (db: pg.PoolClient) => Promise<Result>,
): Promise<Result> {
  const hash = createHash("sha256")
    .update(JSON.stringify([target, body]))
    .digest();
  const id = [access.establishment, access.sub, key];
  return change(pool, access, async (db) => {
    const { rows } = await db.query<{ request_hash: Buffer; response: Result }>(
      `SELECT request_hash, response FROM idempotency_keys
       WHERE establishment_id = $1 AND actor_id = $2 AND key = $3`,
      id,
    );
    if (rows[0]) {
      if (rows[0].request_hash.equals(hash)) return rows[0].response;
      throw new ApiError(422, "idempotency_key_reused", "This key was used for another request");
    }
    const result = await work(db);
    await db.query(
      `INSERT INTO idempotency_keys (establishment_id, actor_id, key, request_hash, response)
       VALUES ($1, $2, $3, $4, $5)`,
      [...id, hash, JSON.stringify(result)],
    );
    return result;
  });
}

export const IdempotencyKey = createParamDecorator((_: unknown, context: ExecutionContext) => {
  const key = context.switchToHttp().getRequest<FastifyRequest>().headers["idempotency-key"];
  if (typeof key !== "string" || key.length < 8 || key.length > 100) {
    throw new ApiError(400, "idempotency_key_required", "Send an Idempotency-Key header");
  }
  return key;
});

interface Versioned {
  version: number;
  archived: boolean;
}

/** Refuses a change made from an outdated reading. */
export function checkVersion<Row extends Versioned>(row: Row | undefined, version: number): Row {
  if (!row) throw new ApiError(404, "not_found", "Nothing here has this id");
  if (row.version !== version) {
    throw new ApiError(409, "version_conflict", "Changed by someone else: read it again");
  }
  return row;
}

export function refuseArchived(row: Versioned): void {
  if (row.archived) throw new ApiError(409, "archived", "Restore it first");
}

/**
 * Updates the columns that have a value and leaves out the `undefined` ones. Column names
 * come from the code, never from the request.
 */
export async function updateRow(
  db: pg.PoolClient,
  table:
    | "items"
    | "item_packagings"
    | "categories"
    | "storage_zones"
    | "suppliers"
    | "supplier_products"
    | "purchase_orders"
    | "recipes",
  id: string,
  columns: Record<string, unknown>,
): Promise<void> {
  const changes = Object.entries(columns).filter(([, value]) => value !== undefined);
  const sets = changes.map(([column], index) => `${column} = $${index + 2}`);
  // Also without any change: a trigger raises the version.
  await db.query(
    `UPDATE ${table} SET ${[...sets, "updated_at = now()"].join(", ")} WHERE id = $1`,
    [id, ...changes.map(([, value]) => value)],
  );
}
