import { ApiError, withScope } from "@app/shared";
import { Inject, Injectable } from "@nestjs/common";
import pg from "pg";

/** SQL condition on `memberships m` and `establishments e`: the person works there today. */
export const ACTIVE_MEMBERSHIP = `e.archived_at IS NULL AND (now() AT TIME ZONE e.timezone)::date
  BETWEEN m.starts_on AND coalesce(m.ends_on, 'infinity')`;

/** Whoever holds one of these can give themselves the others: never without a second factor. */
export const SENSITIVE_PERMISSIONS: readonly string[] = ["member.manage", "role.manage"];

@Injectable()
export class AccessService {
  readonly #pool: pg.Pool;

  constructor(@Inject(pg.Pool) pool: pg.Pool) {
    this.#pool = pool;
  }

  /** What a person may do in an establishment, or a refusal. */
  async permissionsOf(userId: string, establishmentId: string): Promise<string[]> {
    const { rows } = await withScope(this.#pool, { userId, establishmentId }, (db) =>
      db.query<{ permissions: string[]; two_factor: boolean }>(
        `SELECT u.totp_secret_encrypted IS NOT NULL AS two_factor, ARRAY(
           SELECT p.permission_code FROM role_permissions p WHERE p.role_id = m.role_id ORDER BY 1
         ) AS permissions
         FROM memberships m
         JOIN establishments e ON e.id = m.establishment_id
         JOIN users u ON u.id = m.user_id
         WHERE m.user_id = $1 AND m.establishment_id = $2 AND ${ACTIVE_MEMBERSHIP}`,
        [userId, establishmentId],
      ),
    );
    const access = rows[0];
    if (!access) throw new ApiError(403, "forbidden", "No access to this establishment");
    if (!access.two_factor && access.permissions.some((it) => SENSITIVE_PERMISSIONS.includes(it))) {
      throw new ApiError(
        403,
        "two_factor_setup_required",
        "This role needs two-factor authentication",
      );
    }
    return access.permissions;
  }

  /** Refuses unless the person has `permission`. Returns everything they may do. */
  async require(userId: string, establishmentId: string, permission: string): Promise<string[]> {
    const permissions = await this.permissionsOf(userId, establishmentId);
    if (!permissions.includes(permission)) {
      throw new ApiError(403, "forbidden", `Needs the ${permission} permission`);
    }
    return permissions;
  }
}
