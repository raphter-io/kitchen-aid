import { randomUUID } from "node:crypto";
import type { AccessTokenClaims } from "@app/contracts";
import { ApiError, withScope } from "@app/shared";
import { Inject, Injectable } from "@nestjs/common";
import pg from "pg";
import { z } from "zod";
import { type Creation, change, create } from "../writes.ts";
import { actorOf, pageQuery, readCursor, toPage } from "./history.ts";
import { convert, happenedAt, moment, spokenQuantity } from "./quantities.ts";

const line = spokenQuantity.safeExtend({ quantity: spokenQuantity.shape.quantity.positive() });

export const newMovements = z.strictObject({
  type: z.enum(["receipt", "issue", "waste"]),
  occurredAt: moment.optional(),
  lines: z
    .array(line.safeExtend({ zoneId: z.uuid().nullish() }))
    .min(1)
    .max(500),
});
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
}

const SELECT = `
  SELECT m.id, m.item_id AS "itemId", i.name AS "itemName", i.base_unit_code AS "baseUnit",
    m.zone_id AS "zoneId", m.movement_type AS type, m.quantity::float AS quantity,
    m.occurred_at AS "occurredAt", m.recorded_at AS "recordedAt",
    m.service_date::text AS "serviceDate", m.transfer_group_id AS "transferId",
    m.reverses_id AS cancels,
    (SELECT r.id FROM stock_movements r WHERE r.reverses_id = m.id) AS "cancelledBy",
    CASE WHEN m.source_type = 'stock_count' THEN m.source_id END AS "countId",
    ${actorOf("m")}
  FROM stock_movements m JOIN items i ON i.id = m.item_id`;

interface Row {
  itemId: string;
  zoneId: string | null;
  /** Signed, in the base unit. Kept as text: decimals stay exact. */
  quantity: string;
  transferId: string | null;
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
        lines.map(({ zoneId: _, ...quantity }) => quantity),
      );
      const rows = converted.map(({ itemId, base }, index) => ({
        itemId,
        zoneId: lines[index]?.zoneId ?? usual.get(itemId) ?? null,
        quantity: type === "receipt" ? base : `-${base}`,
        transferId: null,
      }));
      return insert(db, access, type, time, rows);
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
      return insert(db, access, "transfer", time, rows);
    });
  }

  /** Adds the opposite movement. Both halves of a transfer are cancelled together. */
  cancel(access: AccessTokenClaims, id: string) {
    return change(this.#pool, access, async (db) => {
      const { rows } = await db.query<Movement>(`${SELECT} WHERE m.id = $1`, [id]);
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
      const { rows: added } = await db.query<{ id: string }>(
        `INSERT INTO stock_movements (establishment_id, item_id, zone_id, quantity, movement_type,
           transfer_group_id, reverses_id, occurred_at, actor_id, actor_type)
         SELECT establishment_id, item_id, zone_id, -quantity, movement_type,
           CASE WHEN transfer_group_id IS NOT NULL THEN $2::uuid END, id, occurred_at, $3, $4
         FROM stock_movements WHERE id = $1 OR transfer_group_id = $5 RETURNING id`,
        [id, randomUUID(), access.sub, access.actor, movement.transferId],
      );
      return readAll(db, added);
    });
  }

  async list(access: AccessTokenClaims, query: z.infer<typeof movementQuery>) {
    const { rows } = await withScope(this.#pool, { establishmentId: access.establishment }, (db) =>
      db.query<Movement>(
        `${SELECT}
         WHERE ($1::uuid IS NULL OR m.item_id = $1)
           AND ($2::timestamptz IS NULL OR (m.occurred_at, m.id) < ($2, $3::uuid))
         ORDER BY m.occurred_at DESC, m.id DESC LIMIT $4`,
        [query.itemId, ...readCursor(query.cursor), query.limit + 1],
      ),
    );
    const page = toPage(rows, query.limit, (row) => row.occurredAt);
    return { movements: page.rows, nextCursor: page.nextCursor };
  }
}

async function checkZones(db: pg.PoolClient, zoneIds: string[]): Promise<void> {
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
async function usualZones(db: pg.PoolClient, itemIds: string[]): Promise<Map<string, string>> {
  const { rows } = await db.query<{ itemId: string; zoneId: string }>(
    `SELECT s.item_id AS "itemId", (array_agg(s.zone_id))[1] AS "zoneId"
     FROM item_storage_zones s JOIN storage_zones z ON z.id = s.zone_id AND z.archived_at IS NULL
     WHERE s.item_id = ANY ($1::uuid[]) GROUP BY s.item_id HAVING count(*) = 1`,
    [itemIds],
  );
  return new Map(rows.map((row) => [row.itemId, row.zoneId]));
}

async function insert(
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
       actor_type, item_id, zone_id, quantity, transfer_group_id)
     SELECT $1, $2, $3, $4, $5, l.*
     FROM unnest($6::uuid[], $7::uuid[], $8::numeric[], $9::uuid[]) l RETURNING id`,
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
    ],
  );
  return readAll(db, added);
}

async function readAll(db: pg.PoolClient, added: { id: string }[]) {
  const { rows } = await db.query<Movement>(
    `${SELECT} WHERE m.id = ANY ($1::uuid[]) ORDER BY m.id`,
    [added.map(({ id }) => id)],
  );
  return { movements: rows };
}
