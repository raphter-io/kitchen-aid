import { randomUUID } from "node:crypto";
import { ApiError, withScope } from "@app/shared";
import { Inject, Injectable } from "@nestjs/common";
import pg from "pg";
import { AccessService } from "../access/access.service.ts";
import { announceMember } from "../announcements.ts";
import { hashPassword } from "../auth/passwords.ts";
import { hashToken, newToken } from "../secrets.ts";
import { logSecurityEvent, type Origin } from "../security-log.ts";

const INVITATION_DAYS = 7;

export interface Role {
  id: string;
  name: string;
  permissions: string[];
}

export interface Invitation {
  id: string;
  email: string;
  roleId: string;
  expiresAt: Date;
}

interface FoundInvitation {
  id: string;
  establishment_id: string;
  establishment_name: string;
  email: string;
  role_id: string;
  account_exists: boolean;
}

const INVITATION = `id, email, role_id AS "roleId", expires_at AS "expiresAt"`;
const ROLES = `SELECT r.id, r.name, ARRAY(
    SELECT p.permission_code FROM role_permissions p WHERE p.role_id = r.id ORDER BY 1
  ) AS permissions
  FROM roles r WHERE r.archived_at IS NULL`;

const isViolation = (error: unknown, constraint: string) =>
  error instanceof pg.DatabaseError && error.constraint === constraint;

@Injectable()
export class InvitationsService {
  readonly #pool: pg.Pool;
  readonly #access: AccessService;

  constructor(@Inject(pg.Pool) pool: pg.Pool, @Inject(AccessService) access: AccessService) {
    this.#pool = pool;
    this.#access = access;
  }

  async roles(userId: string, establishmentId: string): Promise<Role[]> {
    await this.#access.require(userId, establishmentId, "member.manage");
    const { rows } = await withScope(this.#pool, { userId, establishmentId }, (db) =>
      db.query<Role>(`${ROLES} ORDER BY r.name`),
    );
    return rows;
  }

  async list(userId: string, establishmentId: string): Promise<Invitation[]> {
    await this.#access.require(userId, establishmentId, "member.manage");
    const { rows } = await withScope(this.#pool, { userId, establishmentId }, (db) =>
      db.query<Invitation>(
        `SELECT ${INVITATION} FROM invitations
         WHERE accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now() ORDER BY id`,
      ),
    );
    return rows;
  }

  async create(
    userId: string,
    establishmentId: string,
    { email, roleId }: { email: string; roleId: string },
    origin: Origin,
  ): Promise<Invitation & { token: string }> {
    const own = await this.#access.require(userId, establishmentId, "member.manage");
    const token = newToken();
    return withScope(this.#pool, { userId, establishmentId }, async (db) => {
      const role = (await db.query<Role>(`${ROLES} AND r.id = $1`, [roleId])).rows[0];
      if (!role) throw new ApiError(400, "unknown_role", "No such role in this establishment");
      if (role.permissions.some((permission) => !own.includes(permission))) {
        throw new ApiError(403, "permission_not_grantable", "This role can do more than you");
      }
      await db.query(
        `UPDATE invitations SET revoked_at = now()
         WHERE lower(email) = lower($1) AND accepted_at IS NULL AND revoked_at IS NULL`,
        [email],
      );
      const { rows } = await db.query<Invitation>(
        `INSERT INTO invitations (establishment_id, email, role_id, token_hash, invited_by, expires_at)
         VALUES ($1, $2, $3, $4, $5, now() + make_interval(days => $6)) RETURNING ${INVITATION}`,
        [establishmentId, email, roleId, hashToken(token), userId, INVITATION_DAYS],
      );
      const invitation = rows[0];
      if (!invitation) throw new Error("The invitation insert returned no row");
      await logSecurityEvent(db, {
        type: "invitation.created",
        origin,
        userId,
        establishmentId,
        details: { invitationId: invitation.id, roleId },
      });
      return { ...invitation, token };
    });
  }

  async revoke(userId: string, establishmentId: string, id: string, origin: Origin): Promise<void> {
    await this.#access.require(userId, establishmentId, "member.manage");
    await withScope(this.#pool, { userId, establishmentId }, async (db) => {
      const { rowCount } = await db.query(
        `UPDATE invitations SET revoked_at = now()
         WHERE id = $1 AND accepted_at IS NULL AND revoked_at IS NULL`,
        [id],
      );
      if (rowCount !== 1) throw new ApiError(404, "not_found", "No such invitation");
      await logSecurityEvent(db, {
        type: "invitation.revoked",
        origin,
        userId,
        establishmentId,
        details: { invitationId: id },
      });
    });
  }

  async preview(token: string) {
    const invitation = await this.#find(token);
    return {
      establishmentName: invitation.establishment_name,
      email: invitation.email,
      accountExists: invitation.account_exists,
    };
  }

  /** Creates the account of the person invited. Returns its id. */
  async acceptWithNewAccount(
    { token, displayName, password }: { token: string; displayName: string; password: string },
    origin: Origin,
  ): Promise<string> {
    const invitation = await this.#find(token);
    const accountExists = () =>
      new ApiError(409, "account_exists", "Sign in to accept this invitation");
    if (invitation.account_exists) throw accountExists();
    const passwordHash = await hashPassword(password);
    const userId = randomUUID();
    try {
      await this.#join(invitation, userId, origin, (db) =>
        db.query(
          "INSERT INTO users (id, email, display_name, password_hash) VALUES ($1, $2, $3, $4)",
          [userId, invitation.email, displayName, passwordHash],
        ),
      );
    } catch (error) {
      throw isViolation(error, "users_email_key") ? accountExists() : error;
    }
    return userId;
  }

  /** Only for the person invited: a link that leaks is useless to another account. */
  async acceptWithAccount(userId: string, email: string, token: string, origin: Origin) {
    const invitation = await this.#find(token);
    if (invitation.email.toLowerCase() !== email.toLowerCase()) throw unknownInvitation();
    try {
      await this.#join(invitation, userId, origin);
    } catch (error) {
      if (!isViolation(error, "memberships_one_at_a_time")) throw error;
      throw new ApiError(409, "already_member", "Already works in this establishment");
    }
  }

  async #find(token: string): Promise<FoundInvitation> {
    const { rows } = await this.#pool.query<FoundInvitation>("SELECT * FROM find_invitation($1)", [
      hashToken(token),
    ]);
    if (!rows[0]) throw unknownInvitation();
    return rows[0];
  }

  async #join(
    { id, establishment_id: establishmentId, role_id: roleId }: FoundInvitation,
    userId: string,
    origin: Origin,
    createAccount?: (db: pg.PoolClient) => Promise<unknown>,
  ): Promise<void> {
    await withScope(this.#pool, { userId, establishmentId }, async (db) => {
      // Checked again while holding the row: the same link opened twice works once.
      const { rowCount } = await db.query(
        `UPDATE invitations SET accepted_at = now()
         WHERE id = $1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()`,
        [id],
      );
      if (rowCount !== 1) throw unknownInvitation();
      await createAccount?.(db);
      await db.query(
        `INSERT INTO memberships (establishment_id, user_id, role_id, starts_on)
         SELECT id, $2, $3, (now() AT TIME ZONE timezone)::date FROM establishments WHERE id = $1`,
        [establishmentId, userId, roleId],
      );
      await announceMember(db, establishmentId, userId);
      await logSecurityEvent(db, {
        type: "invitation.accepted",
        origin,
        userId,
        establishmentId,
        details: { invitationId: id },
      });
    });
  }
}

const unknownInvitation = () =>
  new ApiError(404, "invalid_invitation", "Unknown, used or expired invitation");
