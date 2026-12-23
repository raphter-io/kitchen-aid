import { randomBytes } from "node:crypto";
import { withScope } from "@app/shared";
import { Inject, Injectable } from "@nestjs/common";
import pg from "pg";
import { ApiError } from "../http.ts";
import { hashPassword, verifyPassword } from "./passwords.ts";
import { hashToken, type Session } from "./session.guard.ts";

export const SESSION_DAYS = 30;

/** Where a request comes from, for the security log. */
export interface Origin {
  ip: string;
  device: string | undefined;
}

export interface Me {
  id: string;
  email: string;
  displayName: string;
  establishments: { id: string; name: string }[];
}

interface SignInAttempt {
  user_id: string;
  password_hash: string | null;
  blocked: boolean;
}

@Injectable()
export class AuthService {
  readonly #pool: pg.Pool;
  /** Checked when there is no account, so that the answer takes the same time. */
  readonly #decoy = hashPassword(randomBytes(16).toString("hex"));

  constructor(@Inject(pg.Pool) pool: pg.Pool) {
    this.#pool = pool;
  }

  async signIn(
    email: string,
    password: string,
    origin: Origin,
  ): Promise<{ token: string; me: Me }> {
    const { rows } = await this.#pool.query<SignInAttempt>("SELECT * FROM begin_sign_in($1)", [
      email,
    ]);
    const attempt = rows[0];
    const matches = await verifyPassword(attempt?.password_hash ?? (await this.#decoy), password);

    if (!attempt || attempt.blocked || !matches) {
      const reason = !attempt ? "unknown_account" : attempt.blocked ? "blocked" : "wrong_password";
      // The address typed is left out: people sometimes type their password there.
      await this.#pool.query(
        `INSERT INTO security_events (actor_type, event_type, ip_address, details)
         VALUES ('anonymous', 'sign_in.failed', $1, $2)`,
        [origin.ip, { reason, userId: attempt?.user_id }],
      );
      throw new ApiError(401, "invalid_credentials", "Wrong credentials or blocked account");
    }

    const userId = attempt.user_id;
    const token = randomBytes(32).toString("base64url");
    await withScope(this.#pool, { userId }, async (db) => {
      await db.query("UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE id = $1", [
        userId,
      ]);
      await db.query(
        `INSERT INTO sessions (user_id, token_hash, device, expires_at)
         VALUES ($1, $2, $3, now() + make_interval(days => $4))`,
        [userId, hashToken(token), origin.device?.slice(0, 300), SESSION_DAYS],
      );
      await db.query(
        `INSERT INTO security_events (actor_type, actor_id, event_type, ip_address)
         VALUES ('user', $1, 'sign_in.succeeded', $2)`,
        [userId, origin.ip],
      );
    });
    return { token, me: await this.me(userId) };
  }

  async signOut(session: Session, origin: Origin): Promise<void> {
    await withScope(this.#pool, { userId: session.userId }, async (db) => {
      await db.query("UPDATE sessions SET revoked_at = now() WHERE id = $1", [session.id]);
      await db.query(
        `INSERT INTO security_events (actor_type, actor_id, event_type, ip_address)
         VALUES ('user', $1, 'sign_out', $2)`,
        [session.userId, origin.ip],
      );
    });
  }

  async me(userId: string): Promise<Me> {
    return withScope(this.#pool, { userId }, async (db) => {
      const user = await db.query<{ id: string; email: string; display_name: string }>(
        "SELECT id, email, display_name FROM users WHERE id = $1",
        [userId],
      );
      const establishments = await db.query<{ id: string; name: string }>(
        `SELECT e.id, e.name FROM establishments e JOIN memberships m ON m.establishment_id = e.id
         WHERE m.user_id = $1 AND e.archived_at IS NULL
           AND (now() AT TIME ZONE e.timezone)::date BETWEEN m.starts_on AND coalesce(m.ends_on, 'infinity')
         ORDER BY e.name`,
        [userId],
      );
      const row = user.rows[0];
      if (!row) throw new Error("The session points to a missing account");
      return {
        id: row.id,
        email: row.email,
        displayName: row.display_name,
        establishments: establishments.rows,
      };
    });
  }
}
