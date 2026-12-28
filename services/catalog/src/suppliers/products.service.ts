import type { AccessTokenClaims } from "@app/contracts";
import { ApiError, withScope } from "@app/shared";
import { Inject, Injectable } from "@nestjs/common";
import pg from "pg";
import type { z } from "zod";
import { nameCursor, readNameCursor } from "../cursors.ts";
import { compare, record } from "../journal/record.ts";
import { actorOf, readCursor, toPage } from "../stock/history.ts";
import {
  type Creation,
  change,
  checkVersion,
  create,
  refuseArchived,
  updateRow,
} from "../writes.ts";
import type {
  ChangedProduct,
  NewPrice,
  NewProduct,
  Packaging,
  ProductQuery,
  priceQuery,
  SupplierProduct,
} from "./products.schemas.ts";

const PRODUCT = `json_build_object(
  'id', p.id, 'supplierId', p.supplier_id, 'supplierName', s.name,
  'itemId', p.item_id, 'itemName', i.name, 'baseUnit', i.base_unit_code,
  'label', p.label, 'brand', p.brand, 'reference', p.reference, 'ean', p.ean,
  'isPreferred', p.is_preferred,
  'packagings', ARRAY(
    SELECT json_build_object('id', k.id, 'label', k.label, 'baseQuantity', k.base_quantity,
      'isOrdered', k.is_ordered, 'orderMultiple', k.order_multiple, 'minOrder', k.min_order,
      'isInvoiceUnit', k.is_invoice_unit, 'price', c.price)
    FROM supplier_product_packagings k LEFT JOIN current_supplier_prices c ON c.packaging_id = k.id
    WHERE k.product_id = p.id AND k.archived_at IS NULL ORDER BY k.position
  ),
  'unitPrice', r.unit_price, 'previousUnitPrice', r.previous_unit_price,
  'pricedFrom', r.valid_from,
  'archived', p.archived_at IS NOT NULL, 'version', p.version
) AS product`;

const FROM = `supplier_products p
  JOIN suppliers s ON s.id = p.supplier_id
  JOIN items i ON i.id = p.item_id
  LEFT JOIN current_supplier_prices r ON r.product_id = p.id AND r.is_reference`;

const NAME = `i.name COLLATE "fr-x-icu"`;

/** What each supplier sells for the items of the kitchen, and at what price. */
@Injectable()
export class SupplierProductsService {
  readonly #pool: pg.Pool;

  constructor(@Inject(pg.Pool) pool: pg.Pool) {
    this.#pool = pool;
  }

  async list(access: AccessTokenClaims, query: ProductQuery) {
    const { rows } = await withScope(this.#pool, { establishmentId: access.establishment }, (db) =>
      db.query<{ product: SupplierProduct }>(
        // A product also goes with its supplier or its item when one is archived.
        `SELECT ${PRODUCT} FROM ${FROM}
         WHERE (p.archived_at IS NOT NULL OR s.archived_at IS NOT NULL
             OR i.archived_at IS NOT NULL) = $1
           AND ($2::uuid IS NULL OR p.supplier_id = $2)
           AND ($3::uuid IS NULL OR p.item_id = $3)
           AND ($4::date IS NULL
             OR (r.valid_from >= $4 AND r.unit_price > r.previous_unit_price))
           AND ($5::text IS NULL OR (${NAME}, p.id) > ($5, $6::uuid))
         ORDER BY ${NAME}, p.id LIMIT $7`,
        [
          query.archived,
          query.supplierId,
          query.itemId,
          query.risenSince,
          ...readNameCursor(query.cursor),
          query.limit + 1, // one more tells whether there is a next page
        ],
      ),
    );
    const products = rows.slice(0, query.limit).map((row) => row.product);
    const last = products.at(-1);
    return {
      products,
      nextCursor: rows.length > query.limit && last ? nameCursor(last.itemName, last.id) : null,
    };
  }

  get(access: AccessTokenClaims, id: string): Promise<SupplierProduct> {
    return withScope(this.#pool, { establishmentId: access.establishment }, (db) => read(db, id));
  }

  add(access: AccessTokenClaims, creation: Creation<NewProduct>): Promise<SupplierProduct> {
    const { body } = creation;
    return create(this.#pool, access, creation, async (db) => {
      await checkActive(db, "suppliers", body.supplierId, "unknown_supplier");
      await checkActive(db, "items", body.itemId, "unknown_item");
      if (body.isPreferred) await clearPreferred(db, body.itemId);
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO supplier_products
           (establishment_id, supplier_id, item_id, label, brand, reference, ean, is_preferred)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [
          access.establishment,
          body.supplierId,
          body.itemId,
          body.label,
          body.brand,
          body.reference,
          body.ean,
          body.isPreferred ?? false,
        ],
      );
      const id = rows[0]?.id ?? "";
      await replacePackagings(db, access, id, body.packagings);
      return tell(db, access, id, "added");
    });
  }

  update(access: AccessTokenClaims, id: string, body: ChangedProduct): Promise<SupplierProduct> {
    return change(this.#pool, access, async (db) => {
      const product = checkVersion(await find(db, id), body.version);
      refuseArchived(product);
      if (body.isPreferred) await clearPreferred(db, product.itemId, id);
      if (body.packagings) await replacePackagings(db, access, id, body.packagings);
      await updateRow(db, "supplier_products", id, {
        label: body.label,
        brand: body.brand,
        reference: body.reference,
        ean: body.ean,
        is_preferred: body.isPreferred,
      });
      return tell(db, access, id, "changed", product);
    });
  }

  archive(access: AccessTokenClaims, id: string, version: number): Promise<SupplierProduct> {
    return change(this.#pool, access, async (db) => {
      refuseArchived(checkVersion(await find(db, id), version));
      await updateRow(db, "supplier_products", id, {
        archived_at: new Date(),
        is_preferred: false,
      });
      return tell(db, access, id, "archived");
    });
  }

  restore(access: AccessTokenClaims, id: string, version: number): Promise<SupplierProduct> {
    return change(this.#pool, access, async (db) => {
      // Its supplier or its item can be what is archived.
      const product = checkVersion(await find(db, id), version);
      if (!product.archived) return product;
      await updateRow(db, "supplier_products", id, { archived_at: null });
      return tell(db, access, id, "restored");
    });
  }

  /** Does not raise the version: a price that comes in does not get in the way of an edit. */
  addPrice(
    access: AccessTokenClaims,
    id: string,
    creation: Creation<NewPrice>,
  ): Promise<SupplierProduct> {
    const { packagingId, price, validFrom, source } = creation.body;
    return create(this.#pool, access, creation, async (db) => {
      const product = await read(db, id);
      refuseArchived(product);
      if (!product.packagings.some((it) => it.id === packagingId)) throw unknownPackaging();
      await recordPrice(db, access, { packagingId, price, validFrom, source });
      return read(db, id);
    });
  }

  /** The most recent first. Of the prices recorded for the same day, only the last counts. */
  prices(access: AccessTokenClaims, id: string, query: z.infer<typeof priceQuery>) {
    return withScope(this.#pool, { establishmentId: access.establishment }, async (db) => {
      await read(db, id);
      const { rows } = await db.query<{ id: string; validFrom: string }>(
        `SELECT m.id, m.packaging_id AS "packagingId", k.label AS "packagingLabel",
           m.price::float AS price, m.unit_price::float AS "unitPrice",
           m.valid_from::text AS "validFrom", m.source, m.recorded_at AS "recordedAt",
           ${actorOf("m")}
         FROM supplier_prices m JOIN supplier_product_packagings k ON k.id = m.packaging_id
         WHERE k.product_id = $1
           AND NOT EXISTS (SELECT FROM supplier_prices x WHERE x.packaging_id = m.packaging_id
             AND x.valid_from = m.valid_from AND x.id > m.id)
           AND ($2::timestamptz IS NULL
             OR (m.valid_from, m.id) < (($2::timestamptz AT TIME ZONE 'UTC')::date, $3::uuid))
         ORDER BY m.valid_from DESC, m.id DESC LIMIT $4`,
        [id, ...readCursor(query.cursor), query.limit + 1],
      );
      const page = toPage(rows, query.limit, (row) => new Date(row.validFrom));
      return { prices: page.rows, nextCursor: page.nextCursor };
    });
  }
}

async function find(db: pg.PoolClient, id: string): Promise<SupplierProduct | undefined> {
  const { rows } = await db.query<{ product: SupplierProduct }>(
    `SELECT ${PRODUCT} FROM ${FROM} WHERE p.id = $1`,
    [id],
  );
  return rows[0]?.product;
}

async function read(db: pg.PoolClient, id: string): Promise<SupplierProduct> {
  const product = await find(db, id);
  if (!product) throw new ApiError(404, "not_found", "Nothing here has this id");
  return product;
}

function describe(product: SupplierProduct) {
  const packagings = product.packagings as unknown as {
    label: string;
    baseQuantity: number;
    isOrdered: boolean;
    orderMultiple: number;
    minOrder: number | null;
    isInvoiceUnit: boolean;
  }[];
  const ordered = packagings.filter((it) => it.isOrdered);
  return {
    label: product.label as string,
    brand: product.brand as string | null,
    reference: product.reference as string | null,
    ean: product.ean as string | null,
    isPreferred: product.isPreferred as boolean,
    packagings: packagings.map((it) => `${it.label} = ${it.baseQuantity} ${product.baseUnit}`),
    orderedIn: ordered.map((it) => it.label),
    orderMultiples: ordered.flatMap((it) =>
      it.orderMultiple === 1 ? [] : [`${it.orderMultiple} × ${it.label}`],
    ),
    minOrders: ordered.flatMap((it) => (it.minOrder ? [`${it.minOrder} × ${it.label}`] : [])),
    invoicedIn: packagings.find((it) => it.isInvoiceUnit)?.label ?? null,
  };
}

/** Records the change for the journal. Returns the product as it now stands. */
async function tell(
  db: pg.PoolClient,
  access: AccessTokenClaims,
  id: string,
  action: "added" | "changed" | "archived" | "restored",
  before?: SupplierProduct,
): Promise<SupplierProduct> {
  const product = await read(db, id);
  const edited = action === "added" || action === "changed";
  const changes = edited ? compare(before && describe(before), describe(product)) : [];
  const name = `${product.itemName}, ${product.supplierName}`;
  await record(db, access, { action, subject: { type: "product", id, name }, changes });
  return product;
}

async function checkActive(
  db: pg.PoolClient,
  table: "suppliers" | "items",
  id: string,
  code: string,
): Promise<void> {
  const { rowCount } = await db.query(
    `SELECT FROM ${table} WHERE id = $1 AND archived_at IS NULL`,
    [id],
  );
  if (!rowCount) throw new ApiError(400, code, "Nothing active has this id");
}

/** An item has one product that is ordered first. */
const clearPreferred = (db: pg.PoolClient, itemId: string, except?: string) =>
  db.query(
    `UPDATE supplier_products SET is_preferred = false
     WHERE item_id = $1 AND is_preferred AND id IS DISTINCT FROM $2`,
    [itemId, except],
  );

const unknownPackaging = () =>
  new ApiError(400, "unknown_packaging", "This product has no such packaging");

/** Makes the list the one given, in its order. A packaging that is left out is archived. */
async function replacePackagings(
  db: pg.PoolClient,
  access: AccessTokenClaims,
  productId: string,
  packagings: Packaging[],
): Promise<void> {
  const kept = packagings.flatMap(({ id }) => id ?? []);
  const { rowCount } = await db.query(
    `SELECT FROM supplier_product_packagings
     WHERE product_id = $1 AND id = ANY ($2::uuid[]) AND archived_at IS NULL`,
    [productId, kept],
  );
  // Also when the same one is sent twice.
  if (rowCount !== kept.length) throw unknownPackaging();
  await db.query(
    `UPDATE supplier_product_packagings SET archived_at = now()
     WHERE product_id = $1 AND id <> ALL ($2::uuid[]) AND archived_at IS NULL`,
    [productId, kept],
  );
  for (const [position, it] of packagings.entries()) {
    const values = [
      productId,
      position,
      it.label,
      it.baseQuantity,
      it.isOrdered,
      it.orderMultiple,
      it.minOrder,
      it.isInvoiceUnit,
    ];
    const { rows } = it.id
      ? await db.query<{ id: string }>(
          `UPDATE supplier_product_packagings SET position = $2, label = $3, base_quantity = $4,
             is_ordered = $5, order_multiple = $6, min_order = $7, is_invoice_unit = $8
           WHERE product_id = $1 AND id = $9 RETURNING id`,
          [...values, it.id],
        )
      : await db.query<{ id: string }>(
          `INSERT INTO supplier_product_packagings (product_id, position, label, base_quantity,
             is_ordered, order_multiple, min_order, is_invoice_unit, establishment_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
          [...values, access.establishment],
        );
    if (it.price !== undefined) {
      const packagingId = rows[0]?.id ?? "";
      await recordPrice(db, access, { packagingId, price: it.price, source: "entered" });
    }
  }
}

/** Adds a price, from today unless told otherwise. The same price again adds nothing. */
export async function recordPrice(
  db: pg.PoolClient,
  access: AccessTokenClaims,
  {
    packagingId,
    price,
    validFrom,
    source,
  }: Omit<NewPrice, "validFrom"> & { validFrom?: string | undefined },
): Promise<void> {
  const { rows } = await db.query<{ validFrom: string }>(
    `INSERT INTO supplier_prices
       (establishment_id, packaging_id, price, base_quantity, valid_from, source, actor_id, actor_type)
     SELECT k.establishment_id, k.id, $2, k.base_quantity, d.day, $4, $5, $6
     FROM supplier_product_packagings k, (SELECT coalesce($3::date, service_day(now())) AS day) d
     WHERE k.id = $1 AND $2::numeric IS DISTINCT FROM (
       SELECT CASE WHEN x.base_quantity = k.base_quantity THEN x.price END
       FROM supplier_prices x WHERE x.packaging_id = k.id AND x.valid_from <= d.day
       ORDER BY x.valid_from DESC, x.id DESC LIMIT 1)
     RETURNING valid_from::text AS "validFrom"`,
    [packagingId, price, validFrom, source, access.sub, access.actor],
  );
  const day = rows[0]?.validFrom;
  if (!day) return;
  const { rows: told } = await db.query<{ id: string; name: string; previous: number | null }>(
    `SELECT p.id, concat_ws(', ', i.name, k.label, s.name) AS name,
       (SELECT x.price::float FROM supplier_prices x
         WHERE x.packaging_id = k.id AND x.valid_from <= $2::date
         ORDER BY x.valid_from DESC, x.id DESC OFFSET 1 LIMIT 1) AS previous
     FROM supplier_product_packagings k JOIN supplier_products p ON p.id = k.product_id
     JOIN suppliers s ON s.id = p.supplier_id JOIN items i ON i.id = p.item_id
     WHERE k.id = $1`,
    [packagingId, day],
  );
  const { id = null, name = null, previous = null } = told[0] ?? {};
  await record(db, access, {
    action: previous === null ? "added" : "changed",
    subject: { type: "price", id, name },
    changes: [
      { field: "price", from: previous, to: price, unit: "EUR" },
      { field: "validFrom", from: null, to: day, unit: null },
    ],
  });
}
