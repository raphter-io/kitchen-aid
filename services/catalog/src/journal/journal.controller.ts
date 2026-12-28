import type { AccessTokenClaims } from "@app/contracts";
import { parseBody, withScope } from "@app/shared";
import { Controller, Get, Inject, Query } from "@nestjs/common";
import pg from "pg";
import { z } from "zod";
import { CurrentAccess, RequireOneOf } from "../access/token.guard.ts";
import { actorOf, pageQuery, readCursor, toPage } from "../stock/history.ts";

const query = pageQuery.extend({
  // One value or several in the address: `?actorId=a&actorId=b`.
  actorId: z.preprocess(
    (value) => (typeof value === "string" ? [value] : value),
    z.array(z.uuid()).max(50).optional(),
  ),
});

/** What can only be read with another permission. */
const RESERVED: Readonly<Record<string, string[]>> = {
  "supplier.view": ["supplier", "product", "price", "order"],
  "recipe.view": ["recipe"],
};

const hiddenFrom = ({ permissions }: AccessTokenClaims) =>
  Object.entries(RESERVED).flatMap(([permission, types]) =>
    permissions.includes(permission) ? [] : types,
  );

/** Who did what. Written by `record`, next to each change. */
@Controller("v1/journal")
export class JournalController {
  readonly #pool: pg.Pool;

  constructor(@Inject(pg.Pool) pool: pg.Pool) {
    this.#pool = pool;
  }

  @RequireOneOf("stock_movement.view")
  @Get()
  async list(@CurrentAccess() access: AccessTokenClaims, @Query() params: unknown) {
    const { actorId, cursor, limit } = parseBody(query, params);
    const { rows } = await withScope(this.#pool, { establishmentId: access.establishment }, (db) =>
      db.query<{ id: string; recordedAt: Date }>(
        `SELECT j.id, j.recorded_at AS "recordedAt", j.occurred_at AS "occurredAt",
           ${actorOf("j")}, j.action, j.changes, j.lines,
           json_build_object('type', j.subject_type, 'id', j.subject_id, 'name', j.subject_name)
             AS subject
         FROM journal_entries j
         WHERE ($1::uuid[] IS NULL OR j.actor_id = ANY ($1))
           AND j.subject_type <> ALL ($2::text[])
           AND ($3::timestamptz IS NULL OR (j.recorded_at, j.id) < ($3, $4::uuid))
         ORDER BY j.recorded_at DESC, j.id DESC LIMIT $5`,
        [actorId, hiddenFrom(access), ...readCursor(cursor), limit + 1],
      ),
    );
    const page = toPage(rows, limit, (row) => row.recordedAt);
    return { entries: page.rows, nextCursor: page.nextCursor };
  }

  @RequireOneOf("stock_movement.view")
  @Get("actors")
  async actors(@CurrentAccess() access: AccessTokenClaims) {
    const { rows } = await withScope(this.#pool, { establishmentId: access.establishment }, (db) =>
      db.query(
        `SELECT type, name, array_agg(id ORDER BY seen DESC) AS ids, max(seen) AS "lastSeenAt"
         FROM (
           SELECT j.actor_type AS type, j.actor_id AS id, max(j.recorded_at) AS seen,
             coalesce(u.display_name, a.name) AS name
           FROM journal_entries j
           LEFT JOIN user_replicas u ON u.user_id = j.actor_id
           LEFT JOIN agent_replicas a ON a.agent_id = j.actor_id
           WHERE j.subject_type <> ALL ($1::text[])
           GROUP BY j.actor_type, j.actor_id, u.display_name, a.name
         ) known
         -- Two people can share a first name. An agent with a new access is still the same.
         GROUP BY type, name, CASE WHEN type = 'user' THEN id END
         ORDER BY max(seen) DESC`,
        [hiddenFrom(access)],
      ),
    );
    return rows;
  }
}
