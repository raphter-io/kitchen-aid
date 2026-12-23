import { withScope } from "@app/shared";
import { Inject, Injectable } from "@nestjs/common";
import pg from "pg";
import { ACTIVE_MEMBERSHIP } from "../access/access.service.ts";
import { hashToken, newToken } from "../secrets.ts";
import { logSecurityEvent, type Origin } from "../security-log.ts";
import { type Credentials, CredentialsService } from "./credentials.service.ts";
import type { Session } from "./session.guard.ts";

export const SESSION_DAYS = 30;

export interface Me {
  id: string;
  email: string;
  displayName: string;
  twoFactorEnabled: boolean;
  establishments: { id: string; name: string }[];
}

export interface SignedIn {
  token: string;
  me: Me;
}

@Injectable()
export class AuthService {
  readonly #pool: pg.Pool;
  readonly #credentials: CredentialsService;

  constructor(
    @Inject(pg.Pool) pool: pg.Pool,
    @Inject(CredentialsService) credentials: CredentialsService,
  ) {
    this.#pool = pool;
    this.#credentials = credentials;
  }

  async signIn(credentials: Credentials, origin: Origin): Promise<SignedIn> {
    return this.openSession(await this.#credentials.verify(credentials, origin), origin);
  }

  /** Signs in someone who has already proved who they are. */
  async openSession(userId: string, origin: Origin): Promise<SignedIn> {
    const token = newToken();
    await withScope(this.#pool, { userId }, async (db) => {
      await db.query(
        `INSERT INTO sessions (user_id, token_hash, device, expires_at)
         VALUES ($1, $2, $3, now() + make_interval(days => $4))`,
        [userId, hashToken(token), origin.device?.slice(0, 300), SESSION_DAYS],
      );
      await logSecurityEvent(db, { type: "sign_in.succeeded", origin, userId });
    });
    return { token, me: await this.me(userId) };
  }

  async signOut({ id, userId }: Session, origin: Origin): Promise<void> {
    await withScope(this.#pool, { userId }, async (db) => {
      await db.query("UPDATE sessions SET revoked_at = now() WHERE id = $1", [id]);
      await logSecurityEvent(db, { type: "sign_out", origin, userId });
    });
  }

  async me(userId: string): Promise<Me> {
    return withScope(this.#pool, { userId }, async (db) => {
      const user = await db.query<Omit<Me, "establishments">>(
        `SELECT id, email, display_name AS "displayName",
           totp_secret_encrypted IS NOT NULL AS "twoFactorEnabled"
         FROM users WHERE id = $1`,
        [userId],
      );
      const establishments = await db.query<{ id: string; name: string }>(
        `SELECT e.id, e.name FROM establishments e JOIN memberships m ON m.establishment_id = e.id
         WHERE m.user_id = $1 AND ${ACTIVE_MEMBERSHIP} ORDER BY e.name`,
        [userId],
      );
      const row = user.rows[0];
      if (!row) throw new Error("The session points to a missing account");
      return { ...row, establishments: establishments.rows };
    });
  }
}
