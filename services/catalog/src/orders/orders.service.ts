import type { AccessTokenClaims } from "@app/contracts";
import { ApiError, withScope } from "@app/shared";
import { Inject, Injectable } from "@nestjs/common";
import pg from "pg";
import { actorOf, readCursor, toPage } from "../stock/history.ts";
import { type Creation, change, create, updateRow } from "../writes.ts";
import { linesOf } from "./lines.ts";
import type { ChangedOrder, NewOrder, Order, OrderQuery, SentOrder } from "./orders.schemas.ts";

const SELECT = `
  SELECT o.id, o.supplier_id AS "supplierId", s.name AS "supplierName", o.status,
    o.expected_on::text AS "expectedOn", o.note, o.created_at AS "createdAt", ${actorOf("o")},
    o.sent_at AS "sentAt", o.sent_through AS "sentThrough",
    CASE WHEN o.sent_by IS NOT NULL THEN json_build_object('type', 'user', 'id', o.sent_by, 'name',
      (SELECT u.display_name FROM user_replicas u WHERE u.user_id = o.sent_by)) END AS "sentBy",
    o.version
  FROM purchase_orders o JOIN suppliers s ON s.id = o.supplier_id`;

/** Orders to suppliers: prepared by anyone allowed to, agents included, and sent by a person. */
@Injectable()
export class OrdersService {
  readonly #pool: pg.Pool;

  constructor(@Inject(pg.Pool) pool: pg.Pool) {
    this.#pool = pool;
  }

  /** The most recent first. */
  list(access: AccessTokenClaims, query: OrderQuery) {
    return withScope(this.#pool, { establishmentId: access.establishment }, async (db) => {
      const { rows } = await db.query<Order>(
        `${SELECT}
         WHERE ($1::text IS NULL OR o.status = $1) AND ($2::uuid IS NULL OR o.supplier_id = $2)
           AND ($3::timestamptz IS NULL OR (o.created_at, o.id) < ($3, $4::uuid))
         ORDER BY o.created_at DESC, o.id DESC LIMIT $5`,
        [query.status, query.supplierId, ...readCursor(query.cursor), query.limit + 1],
      );
      const page = toPage(rows, query.limit, (row) => row.createdAt);
      return { orders: await withLines(db, access, page.rows), nextCursor: page.nextCursor };
    });
  }

  get(access: AccessTokenClaims, id: string): Promise<Order> {
    return withScope(this.#pool, { establishmentId: access.establishment }, (db) =>
      read(db, access, id),
    );
  }

  add(access: AccessTokenClaims, creation: Creation<NewOrder>): Promise<Order> {
    const { supplierId, expectedOn, note, lines } = creation.body;
    return create(this.#pool, access, creation, async (db) => {
      const { rowCount } = await db.query(
        "SELECT FROM suppliers WHERE id = $1 AND archived_at IS NULL",
        [supplierId],
      );
      if (!rowCount) {
        throw new ApiError(400, "unknown_supplier", "Nothing active has this id");
      }
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO purchase_orders
           (establishment_id, supplier_id, expected_on, note, actor_id, actor_type)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [access.establishment, supplierId, expectedOn, note, access.sub, access.actor],
      );
      const id = rows[0]?.id ?? "";
      await replaceLines(db, access, id, supplierId, lines);
      return read(db, access, id);
    });
  }

  update(access: AccessTokenClaims, id: string, body: ChangedOrder): Promise<Order> {
    return change(this.#pool, access, async (db) => {
      const order = await readToChange(db, access, id, body.version);
      refuseUnlessDraft(order);
      if (body.lines) await replaceLines(db, access, id, order.supplierId, body.lines);
      await updateRow(db, "purchase_orders", id, {
        expected_on: body.expectedOn,
        note: body.note,
      });
      return read(db, access, id);
    });
  }

  /** Says that a person sent it, and keeps what was ordered. The app itself sends nothing. */
  send(access: AccessTokenClaims, id: string, { version, through }: SentOrder): Promise<Order> {
    return change(this.#pool, access, async (db) => {
      refuseAgents(access);
      const order = await readToChange(db, access, id, version);
      refuseUnlessDraft(order);
      if (order.lines.some((line) => !line.orderable)) {
        throw new ApiError(409, "not_orderable", "A line can no longer be ordered: remove it");
      }
      await db.query(
        `UPDATE purchase_order_lines l
         SET packaging_label = k.label, base_quantity = k.base_quantity,
           price = (SELECT c.price FROM current_supplier_prices c WHERE c.packaging_id = k.id)
         FROM supplier_product_packagings k WHERE k.id = l.packaging_id AND l.order_id = $1`,
        [id],
      );
      await updateRow(db, "purchase_orders", id, {
        status: "sent",
        sent_at: new Date(),
        sent_by: access.sub,
        sent_through: through,
      });
      return read(db, access, id);
    });
  }

  /** Nothing of it is expected any more. Once sent, calling it off is a person's decision too. */
  cancel(access: AccessTokenClaims, id: string, version: number): Promise<Order> {
    return change(this.#pool, access, async (db) => {
      const order = await readToChange(db, access, id, version);
      if (order.status === "sent") {
        refuseAgents(access);
        if (!access.permissions.includes("order.send")) {
          throw new ApiError(403, "forbidden", "Needs order.send once the order is sent");
        }
      } else {
        refuseUnlessDraft(order);
      }
      await updateRow(db, "purchase_orders", id, { status: "cancelled" });
      return read(db, access, id);
    });
  }
}

async function withLines(
  db: pg.PoolClient,
  access: AccessTokenClaims,
  orders: Order[],
): Promise<Order[]> {
  const lines = await linesOf(
    db,
    access,
    orders.map(({ id }) => id),
  );
  return orders.map((order) => {
    const own = lines.get(order.id) ?? [];
    const priced = own.flatMap(({ total }) => total ?? []);
    const cents = priced.reduce((sum, total) => sum + Math.round(total * 100), 0);
    return { ...order, lines: own, total: priced.length ? cents / 100 : null };
  });
}

async function read(db: pg.PoolClient, access: AccessTokenClaims, id: string): Promise<Order> {
  const { rows } = await db.query<Order>(`${SELECT} WHERE o.id = $1`, [id]);
  const [order] = await withLines(db, access, rows);
  if (!order) throw new ApiError(404, "not_found", "Nothing here has this id");
  return order;
}

async function readToChange(
  db: pg.PoolClient,
  access: AccessTokenClaims,
  id: string,
  version: number,
): Promise<Order> {
  const order = await read(db, access, id);
  if (order.version !== version) {
    throw new ApiError(409, "version_conflict", "Changed by someone else: read it again");
  }
  return order;
}

function refuseUnlessDraft({ status }: Order): void {
  if (status !== "draft") {
    throw new ApiError(409, "not_a_draft", "This order was already sent or cancelled");
  }
}

/** Whatever its permissions, an agent never commits the restaurant to a purchase. */
function refuseAgents({ actor }: AccessTokenClaims): void {
  if (actor === "agent") {
    throw new ApiError(403, "person_required", "Only a person can do this");
  }
}

async function replaceLines(
  db: pg.PoolClient,
  access: AccessTokenClaims,
  orderId: string,
  supplierId: string,
  lines: NewOrder["lines"],
): Promise<void> {
  await db.query("DELETE FROM purchase_order_lines WHERE order_id = $1", [orderId]);
  const { rowCount } = await db.query(
    `INSERT INTO purchase_order_lines
       (establishment_id, order_id, position, packaging_id, quantity)
     SELECT $1, $2, l.position, k.id, l.quantity
     FROM unnest($3::uuid[], $4::numeric[])
       WITH ORDINALITY AS l(packaging_id, quantity, position)
     JOIN supplier_product_packagings k
       ON k.id = l.packaging_id AND k.archived_at IS NULL AND k.is_ordered
     JOIN supplier_products p
       ON p.id = k.product_id AND p.archived_at IS NULL AND p.supplier_id = $5
     JOIN items i ON i.id = p.item_id AND i.archived_at IS NULL`,
    [
      access.establishment,
      orderId,
      lines.map((line) => line.packagingId),
      lines.map((line) => line.quantity),
      supplierId,
    ],
  );
  if (rowCount !== lines.length) {
    throw new ApiError(
      400,
      "unknown_packaging",
      "This supplier has no such packaging, or it cannot be ordered",
    );
  }
}
