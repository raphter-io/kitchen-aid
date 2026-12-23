import type { AccessTokenClaims } from "@app/contracts";
import { ApiError, withScope } from "@app/shared";
import { Inject, Injectable } from "@nestjs/common";
import pg from "pg";
import { z } from "zod";
import { type Creation, create } from "../writes.ts";
import {
  type ConvertedQuantity,
  convert,
  happenedAt,
  moment,
  spokenQuantity,
} from "./quantities.ts";

export const newStockCount = z.strictObject({
  zoneId: z.uuid().nullish(),
  countedAt: moment.optional(),
  lines: z.array(spokenQuantity).min(1).max(500),
});
export const stockCountQuery = z.strictObject({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

type NewStockCount = z.infer<typeof newStockCount>;

const SUMMARY = `
  c.id, c.zone_id AS "zoneId", c.counted_at AS "countedAt", c.recorded_at AS "recordedAt",
  c.service_date::text AS "serviceDate",
  json_build_object('type', c.actor_type, 'id', c.actor_id, 'name',
    (SELECT u.display_name FROM user_replicas u WHERE u.user_id = c.actor_id)) AS actor`;

/** How long after a loss a similar gain is taken for the same goods, found elsewhere. */
const MISPLACED_WITHIN = "2 days";
const MISPLACED_TOLERANCE = 0.2;

@Injectable()
export class StockCountsService {
  readonly #pool: pg.Pool;

  constructor(@Inject(pg.Pool) pool: pg.Pool) {
    this.#pool = pool;
  }

  submit(access: AccessTokenClaims, creation: Creation<NewStockCount>) {
    const { zoneId = null, countedAt: told, lines } = creation.body;
    const countedAt = happenedAt(told);
    return create(this.#pool, access, creation, async (db) => {
      const covered = zoneId === null ? [] : await coveredZones(db, zoneId);
      const converted = await convert(db, lines);
      const gaps = await findGaps(db, countedAt, zoneId, covered, converted);

      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO stock_counts
           (establishment_id, zone_id, covered_zone_ids, counted_at, actor_id, actor_type)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [access.establishment, zoneId, covered, countedAt, access.sub, access.actor],
      );
      const id = rows[0]?.id ?? "";
      await insertLines(db, access, id, converted, gaps);
      await insertAdjustments(db, access, id, countedAt, gaps);
      return read(db, access, id);
    });
  }

  get(access: AccessTokenClaims, id: string) {
    return withScope(this.#pool, { establishmentId: access.establishment }, (db) =>
      read(db, access, id),
    );
  }

  /** The most recent first. */
  async list(access: AccessTokenClaims, { cursor, limit }: z.infer<typeof stockCountQuery>) {
    const [beforeTime, beforeId] = cursor ? readCursor(cursor) : [null, null];
    const { rows } = await withScope(this.#pool, { establishmentId: access.establishment }, (db) =>
      db.query<{ id: string; countedAt: Date }>(
        `SELECT ${SUMMARY}, (SELECT count(DISTINCT l.item_id)::int FROM stock_count_lines l
           WHERE l.count_id = c.id) AS "itemCount"
         FROM stock_counts c
         WHERE $1::timestamptz IS NULL OR (c.counted_at, c.id) < ($1, $2::uuid)
         ORDER BY c.counted_at DESC, c.id DESC LIMIT $3`,
        [beforeTime, beforeId, limit + 1], // one more tells whether there is a next page
      ),
    );
    const counts = rows.slice(0, limit);
    const last = counts.at(-1);
    const nextCursor =
      rows.length > limit && last
        ? Buffer.from(`${last.countedAt.toISOString()} ${last.id}`).toString("base64url")
        : null;
    return { counts, nextCursor };
  }
}

function readCursor(cursor: string): [string, string] {
  const parts = Buffer.from(cursor, "base64url").toString().split(" ");
  const result = z.tuple([z.iso.datetime(), z.uuid()]).safeParse(parts);
  if (!result.success) throw new ApiError(400, "invalid_request", "Unknown cursor");
  return result.data;
}

async function coveredZones(db: pg.PoolClient, zoneId: string): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM storage_zones
     WHERE archived_at IS NULL AND (id = $1 OR parent_zone_id = $1)`,
    [zoneId],
  );
  const ids = rows.map((row) => row.id);
  if (!ids.includes(zoneId)) {
    throw new ApiError(400, "unknown_zone", "No such active storage zone");
  }
  return ids;
}

interface Gap {
  itemId: string;
  /** Empty when nothing was known about the item where it was counted. */
  expected: string | null;
  misplaced: boolean;
  /** What to add to each place so that it matches the count. */
  places: { zoneId: string | null; difference: string }[];
}

/** Compares a count with the stock computed just before it, wherever it settles the stock. */
async function findGaps(
  db: pg.PoolClient,
  countedAt: Date,
  zoneId: string | null,
  covered: string[],
  lines: ConvertedQuantity[],
): Promise<Gap[]> {
  const { rows } = await db.query<Gap>(
    `WITH counted AS (
       SELECT item_id, sum(quantity) AS quantity
       FROM unnest($1::uuid[], $2::numeric[]) l(item_id, quantity) GROUP BY item_id
     ), known AS (
       SELECT item_id, zone_id, quantity FROM stock_at($3, $1::uuid[])
       WHERE $4::uuid IS NULL OR zone_id IS NULL OR zone_id = ANY ($5::uuid[])
     ), places AS (
       SELECT item_id, zone_id, sum(quantity) AS difference FROM (
         SELECT item_id, zone_id, -quantity AS quantity FROM known
         UNION ALL SELECT item_id, $4::uuid, quantity FROM counted
       ) both_sides GROUP BY item_id, zone_id
     ), gaps AS (
       SELECT c.item_id, c.quantity - (SELECT sum(k.quantity) FROM known k
           WHERE k.item_id = c.item_id) AS difference, c.quantity
       FROM counted c
     )
     SELECT g.item_id AS "itemId", g.quantity - g.difference AS expected,
       g.difference > 0 AND EXISTS (
         SELECT FROM stock_counts c JOIN LATERAL (
           SELECT sum(l.counted_quantity) - max(l.expected_quantity) AS difference
           FROM stock_count_lines l WHERE l.count_id = c.id AND l.item_id = g.item_id
         ) loss ON loss.difference < 0
         WHERE c.counted_at < $3 AND c.counted_at >= $3 - $6::interval
           AND abs(loss.difference + g.difference) <= $7 * abs(loss.difference)
           -- The same loss does not explain two gains.
           AND NOT EXISTS (SELECT FROM stock_count_lines l JOIN stock_counts found ON found.id = l.count_id
             WHERE l.item_id = g.item_id AND l.adjustment_reason = 'misplaced'
               AND found.counted_at > c.counted_at)
       ) AS misplaced,
       (SELECT json_agg(json_build_object('zoneId', p.zone_id, 'difference', p.difference::text))
        FROM places p WHERE p.item_id = g.item_id) AS places
     FROM gaps g`,
    [
      lines.map((line) => line.itemId),
      lines.map((line) => line.base),
      countedAt,
      zoneId,
      covered,
      MISPLACED_WITHIN,
      MISPLACED_TOLERANCE,
    ],
  );
  return rows;
}

async function insertLines(
  db: pg.PoolClient,
  access: AccessTokenClaims,
  countId: string,
  lines: ConvertedQuantity[],
  gaps: Gap[],
): Promise<void> {
  const gapOf = new Map(gaps.map((gap) => [gap.itemId, gap]));
  await db.query(
    `INSERT INTO stock_count_lines (establishment_id, count_id, item_id, entered_quantity,
       packaging_id, entered_unit_code, counted_quantity, expected_quantity, adjustment_reason)
     SELECT $1, $2, l.* FROM unnest($3::uuid[], $4::numeric[], $5::uuid[], $6::text[],
       $7::numeric[], $8::numeric[], $9::text[]) l`,
    [
      access.establishment,
      countId,
      lines.map((line) => line.itemId),
      lines.map((line) => line.entered),
      lines.map((line) => line.packagingId),
      lines.map((line) => line.unit),
      lines.map((line) => line.base),
      lines.map((line) => gapOf.get(line.itemId)?.expected ?? null),
      lines.map((line) => (gapOf.get(line.itemId)?.misplaced ? "misplaced" : null)),
    ],
  );
}

/** Keeps a trace of the gaps. The stock does not need them: it starts from the count. */
async function insertAdjustments(
  db: pg.PoolClient,
  access: AccessTokenClaims,
  countId: string,
  countedAt: Date,
  gaps: Gap[],
): Promise<void> {
  const adjustments = gaps.flatMap(({ itemId, places }) =>
    places.map((place) => ({ itemId, ...place })),
  );
  await db.query(
    `INSERT INTO stock_movements (establishment_id, item_id, zone_id, quantity, movement_type,
       source_type, source_id, occurred_at, actor_id, actor_type)
     SELECT $1, item_id, zone_id, difference, 'adjustment', 'stock_count', $2, $3, $4, $5
     FROM unnest($6::uuid[], $7::uuid[], $8::numeric[]) a(item_id, zone_id, difference)
     WHERE difference <> 0`,
    [
      access.establishment,
      countId,
      countedAt,
      access.sub,
      access.actor,
      adjustments.map((it) => it.itemId),
      adjustments.map((it) => it.zoneId),
      adjustments.map((it) => it.difference),
    ],
  );
}

async function read(db: pg.PoolClient, access: AccessTokenClaims, id: string) {
  const { rows } = await db.query(
    `SELECT ${SUMMARY}, (
       SELECT json_agg(json_build_object(
         'itemId', i.id, 'name', i.name, 'baseUnit', i.base_unit_code,
         'counted', l.counted::float, 'expected', l.expected::float, 'misplaced', l.misplaced,
         'lines', l.lines,
         -- A count of the whole kitchen leaves nothing out.
         'otherZoneIds', ARRAY(SELECT s.zone_id FROM item_storage_zones s
           JOIN storage_zones z ON z.id = s.zone_id AND z.archived_at IS NULL
           WHERE s.item_id = i.id AND c.zone_id IS NOT NULL
             AND s.zone_id <> ALL (c.covered_zone_ids) ORDER BY 1)
       ) ORDER BY i.name COLLATE "fr-x-icu", i.id)
       FROM (
         SELECT item_id, sum(counted_quantity) AS counted,
           CASE WHEN $2 THEN max(expected_quantity) END AS expected,
           bool_or(adjustment_reason IS NOT NULL) AND $2 AS misplaced,
           json_agg(json_build_object('quantity', entered_quantity::float,
             'packagingId', packaging_id, 'unit', entered_unit_code) ORDER BY id) AS lines
         FROM stock_count_lines WHERE count_id = c.id GROUP BY item_id
       ) l JOIN items i ON i.id = l.item_id
     ) AS items
     FROM stock_counts c WHERE c.id = $1`,
    // Someone who only counts is not told what the app expected.
    [id, access.permissions.includes("stock.view")],
  );
  if (!rows[0]) throw new ApiError(404, "not_found", "Nothing here has this id");
  return rows[0];
}
