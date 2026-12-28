import { ApiError } from "@app/shared";
import { z } from "zod";

// Counts and movements are both read page by page, the most recent first.

export const pageQuery = z.strictObject({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

/** Who did it, as a column. `table` is the name given to the table in the query. */
export const actorOf = (table: "c" | "j" | "m" | "o" | "p" | "v") => `
  json_build_object('type', ${table}.actor_type, 'id', ${table}.actor_id, 'name',
    coalesce((SELECT u.display_name FROM user_replicas u WHERE u.user_id = ${table}.actor_id),
      (SELECT a.name FROM agent_replicas a WHERE a.agent_id = ${table}.actor_id))) AS actor`;

/** Time and id of the last row already read, or nothing on the first page. */
export function readCursor(cursor: string | undefined): [string, string] | [null, null] {
  if (!cursor) return [null, null];
  const parts = Buffer.from(cursor, "base64url").toString().split(" ");
  const result = z.tuple([z.iso.datetime(), z.uuid()]).safeParse(parts);
  if (!result.success) throw new ApiError(400, "invalid_request", "Unknown cursor");
  return result.data;
}

/** Cuts the rows of a query that asked for one more than `limit`. */
export function toPage<Row extends { id: string }>(
  rows: Row[],
  limit: number,
  timeOf: (row: Row) => Date,
): { rows: Row[]; nextCursor: string | null } {
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  const nextCursor =
    rows.length > limit && last
      ? Buffer.from(`${timeOf(last).toISOString()} ${last.id}`).toString("base64url")
      : null;
  return { rows: page, nextCursor };
}
