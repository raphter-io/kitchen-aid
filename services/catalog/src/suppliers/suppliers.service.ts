import type { AccessTokenClaims } from "@app/contracts";
import { ApiError, withScope } from "@app/shared";
import { Inject, Injectable } from "@nestjs/common";
import pg from "pg";
import { compare, record } from "../journal/record.ts";
import {
  type Creation,
  change,
  checkVersion,
  create,
  refuseArchived,
  updateRow,
} from "../writes.ts";
import type { ChangedSupplier, Contact, NewSupplier, Supplier } from "./suppliers.schemas.ts";

const SUPPLIER = `json_build_object(
  'id', s.id, 'name', s.name, 'websiteUrl', s.website_url,
  'takesOrdersOnline', s.takes_orders_online, 'deliveryDays', s.delivery_days, 'note', s.note,
  'contacts', ARRAY(
    SELECT json_build_object('id', c.id, 'name', c.name, 'role', c.role, 'phone', c.phone,
      'email', c.email, 'takesOrdersBy', c.takes_orders_by, 'note', c.note)
    FROM supplier_contacts c WHERE c.supplier_id = s.id ORDER BY c.position
  ),
  'archived', s.archived_at IS NOT NULL, 'version', s.version
) AS supplier`;

const inOrder = (days: number[] | undefined) => days?.toSorted((a, b) => a - b);

@Injectable()
export class SuppliersService {
  readonly #pool: pg.Pool;

  constructor(@Inject(pg.Pool) pool: pg.Pool) {
    this.#pool = pool;
  }

  async list(access: AccessTokenClaims, archived: boolean): Promise<Supplier[]> {
    const { rows } = await withScope(this.#pool, { establishmentId: access.establishment }, (db) =>
      db.query<{ supplier: Supplier }>(
        `SELECT ${SUPPLIER} FROM suppliers s WHERE s.archived_at IS NULL OR $1
         ORDER BY s.name COLLATE "fr-x-icu", s.id`,
        [archived],
      ),
    );
    return rows.map((row) => row.supplier);
  }

  get(access: AccessTokenClaims, id: string): Promise<Supplier> {
    return withScope(this.#pool, { establishmentId: access.establishment }, (db) => read(db, id));
  }

  add(access: AccessTokenClaims, creation: Creation<NewSupplier>): Promise<Supplier> {
    const { body } = creation;
    return create(this.#pool, access, creation, async (db) => {
      await claimName(db, undefined, body.name);
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO suppliers
           (establishment_id, name, website_url, takes_orders_online, delivery_days, note)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [
          access.establishment,
          body.name,
          body.websiteUrl,
          body.takesOrdersOnline ?? false,
          inOrder(body.deliveryDays) ?? [],
          body.note,
        ],
      );
      const id = rows[0]?.id ?? "";
      await replaceContacts(db, access, id, body.contacts ?? []);
      return tell(db, access, id, "added");
    });
  }

  update(access: AccessTokenClaims, id: string, body: ChangedSupplier): Promise<Supplier> {
    return change(this.#pool, access, async (db) => {
      const supplier = checkVersion(await find(db, id), body.version);
      refuseArchived(supplier);
      if (body.name !== undefined) await claimName(db, id, body.name);
      if (body.contacts) await replaceContacts(db, access, id, body.contacts);
      await updateRow(db, "suppliers", id, {
        name: body.name,
        website_url: body.websiteUrl,
        takes_orders_online: body.takesOrdersOnline,
        delivery_days: inOrder(body.deliveryDays),
        note: body.note,
      });
      return tell(db, access, id, "changed", supplier);
    });
  }

  archive(access: AccessTokenClaims, id: string, version: number): Promise<Supplier> {
    return change(this.#pool, access, async (db) => {
      refuseArchived(checkVersion(await find(db, id), version));
      await updateRow(db, "suppliers", id, { archived_at: new Date() });
      return tell(db, access, id, "archived");
    });
  }

  restore(access: AccessTokenClaims, id: string, version: number): Promise<Supplier> {
    return change(this.#pool, access, async (db) => {
      const supplier = checkVersion(await find(db, id), version);
      if (!supplier.archived) return supplier;
      await claimName(db, id, supplier.name);
      await updateRow(db, "suppliers", id, { archived_at: null });
      return tell(db, access, id, "restored");
    });
  }
}

async function find(db: pg.PoolClient, id: string): Promise<Supplier | undefined> {
  const { rows } = await db.query<{ supplier: Supplier }>(
    `SELECT ${SUPPLIER} FROM suppliers s WHERE s.id = $1`,
    [id],
  );
  return rows[0]?.supplier;
}

/** Two active suppliers cannot share a name, whatever the case and accents. */
async function claimName(db: pg.PoolClient, id: string | undefined, name: string): Promise<void> {
  const { rowCount } = await db.query(
    `SELECT FROM suppliers WHERE archived_at IS NULL AND id IS DISTINCT FROM $1
       AND name_key(name) = name_key($2) LIMIT 1`,
    [id, name],
  );
  if (rowCount) throw new ApiError(409, "name_taken", "Another supplier has this name");
}

async function read(db: pg.PoolClient, id: string): Promise<Supplier> {
  const supplier = await find(db, id);
  if (!supplier) throw new ApiError(404, "not_found", "Nothing here has this id");
  return supplier;
}

const describe = (supplier: Supplier) => ({
  name: supplier.name,
  website: supplier.websiteUrl as string | null,
  takesOrdersOnline: supplier.takesOrdersOnline as boolean,
  deliveryDays: (supplier.deliveryDays as number[]).map(String),
  note: supplier.note as string | null,
});

/** Records the change for the journal. Returns the supplier as it now stands. */
async function tell(
  db: pg.PoolClient,
  access: AccessTokenClaims,
  id: string,
  action: "added" | "changed" | "archived" | "restored",
  before?: Supplier,
): Promise<Supplier> {
  const supplier = await read(db, id);
  const edited = action === "added" || action === "changed";
  const changes = edited ? compare(before && describe(before), describe(supplier)) : [];
  // Contacts are people, and can be erased: the journal only says that the list changed.
  if (edited && JSON.stringify(before?.contacts ?? []) !== JSON.stringify(supplier.contacts)) {
    changes.push({ field: "contacts", from: null, to: null, unit: null });
  }
  const subject = { type: "supplier" as const, id, name: supplier.name };
  await record(db, access, { action, subject, changes });
  return supplier;
}

/** Makes the list the one given, in its order. A contact that is left out is erased. */
async function replaceContacts(
  db: pg.PoolClient,
  access: AccessTokenClaims,
  supplierId: string,
  contacts: Contact[],
): Promise<void> {
  const kept = contacts.flatMap(({ id }) => id ?? []);
  const { rowCount } = await db.query(
    "SELECT FROM supplier_contacts WHERE supplier_id = $1 AND id = ANY ($2::uuid[])",
    [supplierId, kept],
  );
  // Also when the same one is sent twice.
  if (rowCount !== kept.length) {
    throw new ApiError(400, "unknown_contact", "This supplier has no such contact");
  }
  await db.query(
    "DELETE FROM supplier_contacts WHERE supplier_id = $1 AND id <> ALL ($2::uuid[])",
    [supplierId, kept],
  );
  for (const [position, contact] of contacts.entries()) {
    const values = [
      supplierId,
      contact.name,
      contact.role,
      contact.phone,
      contact.email,
      contact.takesOrdersBy ?? [],
      contact.note,
      position,
    ];
    if (contact.id) {
      await db.query(
        `UPDATE supplier_contacts SET name = $2, role = $3, phone = $4, email = $5,
           takes_orders_by = $6, note = $7, position = $8
         WHERE supplier_id = $1 AND id = $9`,
        [...values, contact.id],
      );
    } else {
      await db.query(
        `INSERT INTO supplier_contacts
           (supplier_id, name, role, phone, email, takes_orders_by, note, position, establishment_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [...values, access.establishment],
      );
    }
  }
}
