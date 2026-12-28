import { randomUUID } from "node:crypto";
import type { AccessTokenClaims } from "@app/contracts";
import { ApiError, withScope } from "@app/shared";
import { Inject, Injectable } from "@nestjs/common";
import pg from "pg";
import { z } from "zod";
import { record as recordInJournal } from "../journal/record.ts";
import { type Creation, change, create } from "../writes.ts";
import { seesCosts } from "./costs.ts";
import { actorOf, pageQuery, readCursor, toPage } from "./history.ts";
import { convert, happenedAt, moment, spokenQuantity } from "./quantities.ts";

const line = spokenQuantity.safeExtend({ quantity: spokenQuantity.shape.quantity.positive() });

/** What the whole line cost, before VAT. Free goods cost 0. */
const totalPrice = z.number().min(0).max(1_000_000);

export const newMovements = z
  .strictObject({
    type: z.enum(["receipt", "issue", "waste"]),
    occurredAt: moment.optional(),
    lines: z
      .array(line.safeExtend({ zoneId: z.uuid().nullish(), totalPrice: totalPrice.optional() }))
      .min(1)
      .max(500),
  })
  .refine(
    ({ type, lines }) => type === "receipt" || lines.every((it) => it.totalPrice === undefined),
    "Only a receipt has a price",
  );
export const newTransfer = z
  .strictObject({
    fromZoneId: z.uuid(),
    toZoneId: z.uuid(),
    occurredAt: moment.optional(),
    lines: z.array(line).min(1).max(500),
  })
  .refine((it) => it.fromZoneId !== it.toZoneId, "The zones must differ");
export const movementQuery = pageQuery.extend({ itemId: z.uuid().optional() });

export interface Movement {
  id: string;
  type: string;
  occurredAt: Date;
  cancels: string | null;
  cancelledBy: string | null;
  transferId: string | null;
  productionId: string | null;
}

/** `$1` tells whether the reader may see what things cost. */
const SELECT = `
  SELECT m.id, m.item_id AS "itemId", i.name AS "itemName", i.base_unit_code AS "baseUnit",
    m.zone_id AS "zoneId", m.movement_type AS type, m.quantity::float AS quantity,
    CASE WHEN $1 THEN m.unit_cost::float END AS "unitCost",
    m.occurred_at AS "occurredAt", m.recorded_at AS "recordedAt",
    m.service_date::text AS "serviceDate", m.transfer_group_id AS "transferId",
    m.reverses_id AS cancels,
    (SELECT r.id FROM stock_movements r WHERE r.reverses_id = m.id) AS "cancelledBy",
    CASE WHEN m.source_type = 'stock_count' THEN m.source_id END AS "countId",
    CASE WHEN m.source_type = 'purchase_order_line' THEN
      (SELECT l.order_id FROM purchase_order_lines l WHERE l.id = m.source_id) END AS "orderId",
    CASE WHEN m.source_type = 'production' THEN m.source_id END AS "productionId",
    ${actorOf("m")}
  FROM stock_movements m JOIN items i ON i.id = m.item_id`;

export interface Row {
  itemId: string;
  zoneId: string | null;
  /** Signed, in the base unit. Kept as text: decimals stay exact. */
  quantity: string;
  transferId: string | null;
  /** What all of it cost, when it is known. */
  totalPrice?: number | string | null | undefined;
  /** Why it moved. */
  source?: { type: "purchase_order_line" | "production"; id: string };
}

@Injectable()
export class StockMovementsService {
  readonly #pool: pg.Pool;

  constructor(@Inject(pg.Pool) pool: pg.Pool) {
    this.#pool = pool;
  }

  record(access: AccessTokenClaims, creation: Creation<z.infer<typeof newMovements>>) {
    const { type, occurredAt, lines } = creation.body;
    const time = happenedAt(occurredAt);
    return create(this.#pool, access, creation, async (db) => {
      await checkZones(
        db,
        lines.flatMap(({ zoneId }) => zoneId ?? []),
      );
      const usual = await usualZones(
        db,
        lines.map(({ itemId }) => itemId),
      );
      const converted = await convert(
        db,
        lines.map(({ zoneId: _, totalPrice: __, ...quantity }) => quantity),
      );
      const rows = converted.map(({ itemId, base }, index) => ({
        itemId,
        zoneId: lines[index]?.zoneId ?? usual.get(itemId) ?? null,
        quantity: type === "receipt" ? base : `-${base}`,
        transferId: null,
        totalPrice: lines[index]?.totalPrice,
      }));
      return tell(db, access, "added", await insert(db, access, type, time, rows));
    });
  }

  transfer(access: AccessTokenClaims, creation: Creation<z.infer<typeof newTransfer>>) {
    const { fromZoneId, toZoneId, occurredAt, lines } = creation.body;
    const time = happenedAt(occurredAt);
    return create(this.#pool, access, creation, async (db) => {
      await checkZones(db, [fromZoneId, toZoneId]);
      const rows = (await convert(db, lines)).flatMap(({ itemId, base }) => {
        const transferId = randomUUID();
        return [
          { itemId, zoneId: fromZoneId, quantity: `-${base}`, transferId },
          { itemId, zoneId: toZoneId, quantity: base, transferId },
        ];
      });
      return tell(db, access, "added", await insert(db, access, "transfer", time, rows));
    });
  }

  /** Adds the opposite movement. Both halves of a transfer are cancelled together. */
  cancel(access: AccessTokenClaims, id: string) {
    return change(this.#pool, access, async (db) => {
      const { rows } = await db.query<Movement>(`${SELECT} WHERE m.id = $2`, [
        seesCosts(access),
        id,
      ]);
      const [movement] = rows;
      if (!movement) throw new ApiError(404, "not_found", "Nothing here has this id");
      if (movement.cancelledBy) {
        throw new ApiError(409, "already_cancelled", "This movement is already cancelled");
      }
      if (movement.type === "adjustment" || movement.cancels) {
        throw new ApiError(
          409,
          "not_cancellable",
          "Count again to fix a count, record a new movement to undo a cancellation",
        );
      }
      if (movement.productionId) {
        throw new ApiError(409, "part_of_production", "Cancel the whole production");
      }
      const undone = movement.transferId
        ? await reverse(db, access, "transfer_group_id", movement.transferId)
        : await reverse(db, access, "id", id);
      return tell(db, access, "cancelled", undone);
    });
  }

  async list(access: AccessTokenClaims, query: z.infer<typeof movementQuery>) {
    const { rows } = await withScope(this.#pool, { establishmentId: access.establishment }, (db) =>
      db.query<Movement>(
        `${SELECT}
         WHERE ($2::uuid IS NULL OR m.item_id = $2)
           AND ($3::timestamptz IS NULL OR (m.occurred_at, m.id) < ($3, $4::uuid))
         ORDER BY m.occurred_at DESC, m.id DESC LIMIT $5`,
        [seesCosts(access), query.itemId, ...readCursor(query.cursor), query.limit + 1],
      ),
    );
    const page = toPage(rows, query.limit, (row) => row.occurredAt);
    return { movements: page.rows, nextCursor: page.nextCursor };
  }
}

/** Records in the journal what was just said in one go. */
async function tell(
  db: pg.PoolClient,
  access: AccessTokenClaims,
  action: "added" | "cancelled",
  told: { movements: Movement[] },
) {
  const [first] = told.movements;
  if (!first) return told;
  await recordInJournal(db, access, {
    action,
    subject: {
      type: first.type as "receipt" | "issue" | "waste" | "transfer",
      id: told.movements.length === 1 ? first.id : null,
      name: null,
    },
    occurredAt: first.occurredAt,
    lines: { movements: told.movements.map(({ id }) => id) },
  });
  return told;
}

export async function checkZones(db: pg.PoolClient, zoneIds: string[]): Promise<void> {
  const wanted = [...new Set(zoneIds)];
  const { rowCount } = await db.query(
    "SELECT FROM storage_zones WHERE id = ANY ($1::uuid[]) AND archived_at IS NULL",
    [wanted],
  );
  if (rowCount !== wanted.length) {
    throw new ApiError(400, "unknown_zone", "No such active storage zone");
  }
}

/** The zone of each item that is kept in one zone only: no need to say it. */
export async function usualZones(
  db: pg.PoolClient,
  itemIds: string[],
): Promise<Map<string, string>> {
  const { rows } = await db.query<{ itemId: string; zoneId: string }>(
    `SELECT s.item_id AS "itemId", (array_agg(s.zone_id))[1] AS "zoneId"
     FROM item_storage_zones s JOIN storage_zones z ON z.id = s.zone_id AND z.archived_at IS NULL
     WHERE s.item_id = ANY ($1::uuid[]) GROUP BY s.item_id HAVING count(*) = 1`,
    [itemIds],
  );
  return new Map(rows.map((row) => [row.itemId, row.zoneId]));
}

/**
 * Each movement keeps what its goods cost at that time: a price that changes later does not
 * change the past. A delivery is taken at the price paid, otherwise at the supplier's. What is
 * made here is worth its ingredients, or nothing known. What goes out is worth what was last paid.
 */
export async function insert(
  db: pg.PoolClient,
  access: AccessTokenClaims,
  type: string,
  time: Date,
  rows: Row[],
) {
  if (rows.some(({ quantity }) => Number(quantity) === 0)) {
    throw new ApiError(400, "quantity_too_small", "Less than a thousandth of the base unit");
  }
  const { rows: added } = await db.query<{ id: string }>(
    `INSERT INTO stock_movements (establishment_id, movement_type, occurred_at, actor_id,
       actor_type, item_id, zone_id, quantity, transfer_group_id, unit_cost,
       source_type, source_id)
     SELECT $1, $2, $3, $4, $5, l.item_id, l.zone_id, l.quantity, l.transfer_id,
       CASE WHEN $2 = 'receipt'
         THEN coalesce(l.total_price / l.quantity, c.supplier_price, c.last_paid)
         WHEN $2 = 'production_in' THEN l.total_price / l.quantity
         ELSE coalesce(c.last_paid, c.supplier_price)
       END,
       l.source_type, l.source_id
     FROM unnest($6::uuid[], $7::uuid[], $8::numeric[], $9::uuid[], $10::numeric[],
         $11::text[], $12::uuid[])
       WITH ORDINALITY AS l(item_id, zone_id, quantity, transfer_id, total_price, source_type,
         source_id, position)
     LEFT JOIN item_costs($3, $6::uuid[]) c ON c.item_id = l.item_id
     ORDER BY l.position RETURNING id`,
    [
      access.establishment,
      type,
      time,
      access.sub,
      access.actor,
      rows.map((row) => row.itemId),
      rows.map((row) => row.zoneId),
      rows.map((row) => row.quantity),
      rows.map((row) => row.transferId),
      rows.map((row) => row.totalPrice ?? null),
      rows.map((row) => row.source?.type ?? null),
      rows.map((row) => row.source?.id ?? null),
    ],
  );
  return readAll(db, access, added);
}

/** Adds the opposite of each movement that goes together. */
export async function reverse(
  db: pg.PoolClient,
  access: AccessTokenClaims,
  column: "id" | "transfer_group_id" | "source_id",
  value: string,
) {
  const { rows: added } = await db.query<{ id: string }>(
    `INSERT INTO stock_movements (establishment_id, item_id, zone_id, quantity, movement_type,
       unit_cost, source_type, source_id, transfer_group_id, reverses_id, occurred_at, actor_id, actor_type)
     SELECT establishment_id, item_id, zone_id, -quantity, movement_type, unit_cost,
       source_type, source_id,
       CASE WHEN transfer_group_id IS NOT NULL THEN $2::uuid END, id, occurred_at, $3, $4
     FROM stock_movements WHERE ${column} = $1 AND reverses_id IS NULL RETURNING id`,
    [value, randomUUID(), access.sub, access.actor],
  );
  return readAll(db, access, added);
}

async function readAll(db: pg.PoolClient, access: AccessTokenClaims, added: { id: string }[]) {
  const { rows } = await db.query<Movement>(
    `${SELECT} WHERE m.id = ANY ($2::uuid[]) ORDER BY m.id`,
    [seesCosts(access), added.map(({ id }) => id)],
  );
  return { movements: rows };
}
