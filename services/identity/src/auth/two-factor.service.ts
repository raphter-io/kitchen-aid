import { randomBytes } from "node:crypto";
import { ApiError, withScope } from "@app/shared";
import { Inject, Injectable } from "@nestjs/common";
import pg from "pg";
import { hashToken, SecretBox } from "../secrets.ts";
import { logSecurityEvent, type Origin } from "../security-log.ts";
import { CredentialsService } from "./credentials.service.ts";
import type { Session } from "./session.guard.ts";
import { base32, matchTotp, newRecoveryCode, normalizeCode } from "./totp.ts";

const RECOVERY_CODES = 10;

/** Shown to users in their authenticator app. */
const ISSUER = "Cuisine";

@Injectable()
export class TwoFactorService {
  readonly #pool: pg.Pool;
  readonly #box: SecretBox;
  readonly #credentials: CredentialsService;

  constructor(
    @Inject(pg.Pool) pool: pg.Pool,
    @Inject(SecretBox) box: SecretBox,
    @Inject(CredentialsService) credentials: CredentialsService,
  ) {
    this.#pool = pool;
    this.#box = box;
    this.#credentials = credentials;
  }

  /** Asks for the password again: a stolen session must not lock its owner out. */
  async start(
    { userId }: Session,
    proof: { password: string; code?: string | undefined },
    origin: Origin,
  ): Promise<{ secret: string; uri: string }> {
    const email = await withScope(this.#pool, { userId }, async (db) => {
      const { rows } = await db.query<{ email: string }>("SELECT email FROM users WHERE id = $1", [
        userId,
      ]);
      return rows[0]?.email ?? "";
    });
    await this.#credentials.verify({ email, ...proof }, origin);

    const secret = randomBytes(20);
    await withScope(this.#pool, { userId }, (db) =>
      db.query("UPDATE users SET totp_pending_encrypted = $2 WHERE id = $1", [
        userId,
        this.#box.seal(secret, userId),
      ]),
    );
    const label = encodeURIComponent(`${ISSUER}:${email}`);
    const text = base32(secret);
    return { secret: text, uri: `otpauth://totp/${label}?secret=${text}&issuer=${ISSUER}` };
  }

  /** Turns it on once a code proves that the app was set up. Returns the recovery codes. */
  async confirm(session: Session, code: string, origin: Origin): Promise<string[]> {
    const { userId } = session;
    return withScope(this.#pool, { userId }, async (db) => {
      const { rows } = await db.query<{ totp_pending_encrypted: Buffer | null }>(
        "SELECT totp_pending_encrypted FROM users WHERE id = $1 FOR UPDATE",
        [userId],
      );
      const pending = rows[0]?.totp_pending_encrypted;
      if (!pending) throw new ApiError(409, "no_setup_in_progress", "Start the setup first");
      const step = matchTotp(this.#box.open(pending, userId), normalizeCode(code));
      if (step === undefined) throw new ApiError(400, "invalid_code", "Wrong code");

      await db.query(
        `UPDATE users SET totp_secret_encrypted = totp_pending_encrypted,
           totp_pending_encrypted = NULL, totp_last_step = $2 WHERE id = $1`,
        [userId, step],
      );
      const codes = Array.from({ length: RECOVERY_CODES }, newRecoveryCode);
      await db.query("DELETE FROM recovery_codes WHERE user_id = $1", [userId]);
      await db.query(
        "INSERT INTO recovery_codes (user_id, code_hash) SELECT $1, unnest($2::bytea[])",
        [userId, codes.map((recovery) => hashToken(normalizeCode(recovery)))],
      );
      await db.query(
        `UPDATE sessions SET revoked_at = now()
         WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL`,
        [userId, session.id],
      );
      await logSecurityEvent(db, { type: "two_factor.enabled", origin, userId });
      return codes;
    });
  }
}
