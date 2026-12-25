import { randomUUID } from "node:crypto";
import { withScope } from "@app/shared";
import type { Pool, PoolClient } from "pg";
import { SENSITIVE_PERMISSIONS } from "./access/access.service.ts";
import { announceEstablishment, announceMember } from "./announcements.ts";
import { hashPassword, newPassword } from "./auth/passwords.ts";

export interface NewOwner {
  email: string;
  displayName: string;
  establishment: string;
  password: string;
}

/** Creates an account with its first establishment, where it holds every permission. */
export async function createOwner(pool: Pool, owner: NewOwner): Promise<string> {
  if (!newPassword.safeParse(owner.password).success) {
    throw new Error("The password must have between 12 and 128 characters");
  }
  const passwordHash = await hashPassword(owner.password);
  const userId = randomUUID();
  const establishmentId = randomUUID();
  await withScope(pool, { userId, establishmentId }, async (db) => {
    await db.query(
      "INSERT INTO users (id, email, display_name, password_hash) VALUES ($1, $2, $3, $4)",
      [userId, owner.email, owner.displayName, passwordHash],
    );
    await db.query("INSERT INTO establishments (id, name, owner_user_id) VALUES ($1, $2, $3)", [
      establishmentId,
      owner.establishment,
      userId,
    ]);
    const chefRoleId = await createRole(db, establishmentId, "Chef");
    await createRole(db, establishmentId, "Responsable", SENSITIVE_PERMISSIONS);
    await db.query(
      `INSERT INTO memberships (establishment_id, user_id, role_id, starts_on)
       SELECT id, $2, $3, (now() AT TIME ZONE timezone)::date FROM establishments WHERE id = $1`,
      [establishmentId, userId, chefRoleId],
    );
    await db.query(
      `INSERT INTO security_events (establishment_id, actor_type, actor_id, event_type)
       VALUES ($1, 'user', $2, 'account.created')`,
      [establishmentId, userId],
    );
    await announceEstablishment(db, establishmentId);
    await announceMember(db, establishmentId, userId);
  });
  return userId;
}

/** Creates a role that holds every permission, except those left out. */
async function createRole(
  db: PoolClient,
  establishmentId: string,
  name: string,
  without: readonly string[] = [],
): Promise<string> {
  const id = randomUUID();
  await db.query("INSERT INTO roles (id, establishment_id, name) VALUES ($1, $2, $3)", [
    id,
    establishmentId,
    name,
  ]);
  await db.query(
    `INSERT INTO role_permissions (establishment_id, role_id, permission_code)
     SELECT $1, $2, code FROM permissions WHERE code <> ALL ($3)`,
    [establishmentId, id, without],
  );
  return id;
}
