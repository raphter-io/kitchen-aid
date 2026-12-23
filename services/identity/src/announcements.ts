import { establishmentSaved, memberSaved } from "@app/contracts";
import { appendEvent } from "@app/shared";
import type { PoolClient } from "pg";
import type { z } from "zod";

// Call these in the transaction that makes the change, once it is made.

/** Tells the other services about an establishment as it now stands. */
export async function announceEstablishment(db: PoolClient, id: string): Promise<void> {
  const { rows } = await db.query<z.infer<typeof establishmentSaved>["data"]>(
    `SELECT id AS "establishmentId", name, timezone, service_day_cutoff AS "serviceDayCutoff",
       version FROM establishments WHERE id = $1`,
    [id],
  );
  if (!rows[0]) throw new Error("No such establishment to announce");
  await appendEvent(db, { type: establishmentSaved.shape.type.value, data: rows[0] });
}

/** Tells the other services the name of someone who works in an establishment. */
export async function announceMember(
  db: PoolClient,
  establishmentId: string,
  userId: string,
): Promise<void> {
  const { rows } = await db.query<{ displayName: string; version: number }>(
    `SELECT display_name AS "displayName", version FROM users WHERE id = $1`,
    [userId],
  );
  if (!rows[0]) throw new Error("No such member to announce");
  const data = { establishmentId, userId, ...rows[0] };
  await appendEvent(db, { type: memberSaved.shape.type.value, data });
}
