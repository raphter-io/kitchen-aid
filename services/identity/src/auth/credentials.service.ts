import { randomBytes } from "node:crypto";
import { ApiError, withScope } from "@app/shared";
import { Inject, Injectable } from "@nestjs/common";
import pg from "pg";
import { hashToken, SecretBox } from "../secrets.ts";
import { logSecurityEvent, type Origin } from "../security-log.ts";
import { hashPassword, verifyPassword } from "./passwords.ts";
import { matchTotp, normalizeCode } from "./totp.ts";

interface Attempt {
  user_id: string;
  password_hash: string | null;
  blocked: boolean;
  attempt: number;
}

export interface Credentials {
  email: string;
  password: string;
  code?: string | undefined;
}

@Injectable()
export class CredentialsService {
  readonly #pool: pg.Pool;
  readonly #box: SecretBox;
  /** Checked when there is no account, so that the answer takes the same time. */
  readonly #decoy = hashPassword(randomBytes(16).toString("hex"));

  constructor(@Inject(pg.Pool) pool: pg.Pool, @Inject(SecretBox) box: SecretBox) {
    this.#pool = pool;
    this.#box = box;
  }

  /** Checks the password, and the second factor if it is on. Returns whose they are. */
  async verify({ email, password, code }: Credentials, origin: Origin): Promise<string> {
    const { rows } = await this.#pool.query<Attempt>("SELECT * FROM begin_sign_in($1)", [email]);
    const attempt = rows[0];
    const matches = await verifyPassword(attempt?.password_hash ?? (await this.#decoy), password);
    if (!attempt || attempt.blocked || !matches) {
      const reason = !attempt ? "unknown_account" : attempt.blocked ? "blocked" : "wrong_password";
      await this.#logFailure(origin, reason, attempt?.user_id);
      throw new ApiError(401, "invalid_credentials", "Wrong credentials or blocked account");
    }

    const userId = attempt.user_id;
    const outcome = await withScope(this.#pool, { userId }, async (db) => {
      const user = await db.query<{ totp_secret_encrypted: Buffer | null }>(
        "SELECT totp_secret_encrypted FROM users WHERE id = $1",
        [userId],
      );
      const secret = user.rows[0]?.totp_secret_encrypted;
      if (secret && !code) {
        // Only takes back this attempt. Clearing the count here would let someone who
        // has the password guess codes without limit.
        await db.query(
          `UPDATE users SET failed_login_count = greatest(failed_login_count - 1, 0),
             locked_until = CASE WHEN failed_login_count = $2 THEN NULL ELSE locked_until END
           WHERE id = $1`,
          [userId, attempt.attempt],
        );
        return "code_missing";
      }
      if (secret && code && !(await this.#useCode(db, userId, secret, code, origin))) {
        return "wrong_code";
      }
      await db.query("UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE id = $1", [
        userId,
      ]);
      return "verified";
    });

    if (outcome === "code_missing") {
      throw new ApiError(401, "two_factor_required", "Send the request again with a code");
    }
    if (outcome === "wrong_code") {
      await this.#logFailure(origin, "wrong_code", userId);
      throw new ApiError(401, "invalid_code", "Wrong or already used code");
    }
    return userId;
  }

  /** Accepts each code once, even when it is sent twice at the same time. */
  async #useCode(
    db: pg.PoolClient,
    userId: string,
    sealed: Buffer,
    code: string,
    origin: Origin,
  ): Promise<boolean> {
    const typed = normalizeCode(code);
    const step = matchTotp(this.#box.open(sealed, userId), typed);
    if (step !== undefined) {
      const { rowCount } = await db.query(
        "UPDATE users SET totp_last_step = $2 WHERE id = $1 AND totp_last_step < $2",
        [userId, step],
      );
      return rowCount === 1;
    }
    const { rowCount } = await db.query(
      `UPDATE recovery_codes SET used_at = now()
       WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL`,
      [userId, hashToken(typed)],
    );
    if (rowCount !== 1) return false;
    await logSecurityEvent(db, { type: "recovery_code.used", origin, userId });
    return true;
  }

  // The address typed is left out: people sometimes type their password there.
  #logFailure(origin: Origin, reason: string, userId: string | undefined): Promise<void> {
    return logSecurityEvent(this.#pool, {
      type: "sign_in.failed",
      origin,
      details: { reason, userId },
    });
  }
}
