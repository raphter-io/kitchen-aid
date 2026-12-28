import { ApiError, withScope } from "@app/shared";
import { Inject, Injectable } from "@nestjs/common";
import pg from "pg";
import { hashToken, newToken } from "../secrets.ts";
import { logSecurityEvent, type Origin } from "../security-log.ts";
import { AccessService, SENSITIVE_PERMISSIONS } from "./access.service.ts";

export interface AgentToken {
  id: string;
  agentName: string;
  permissions: string[];
  createdAt: Date;
  lastUsedAt: Date | null;
}

@Injectable()
export class AgentTokensService {
  readonly #pool: pg.Pool;
  readonly #access: AccessService;

  constructor(@Inject(pg.Pool) pool: pg.Pool, @Inject(AccessService) access: AccessService) {
    this.#pool = pool;
    this.#access = access;
  }

  async list(userId: string, establishmentId: string): Promise<AgentToken[]> {
    await this.#access.require(userId, establishmentId, "member.manage");
    const { rows } = await withScope(this.#pool, { userId, establishmentId }, (db) =>
      db.query<AgentToken>(
        `SELECT t.id, t.agent_name AS "agentName", t.created_at AS "createdAt",
           t.last_used_at AS "lastUsedAt", ARRAY(
             SELECT p.permission_code FROM agent_token_permissions p
             WHERE p.agent_token_id = t.id ORDER BY 1
           ) AS permissions
         FROM agent_tokens t WHERE t.revoked_at IS NULL ORDER BY t.id`,
      ),
    );
    return rows;
  }

  async create(
    userId: string,
    establishmentId: string,
    request: { agentName: string; permissions: string[] },
    origin: Origin,
  ): Promise<AgentToken & { token: string }> {
    const own = await this.#access.require(userId, establishmentId, "member.manage");
    const permissions = [...new Set(request.permissions)].sort();
    const refused = permissions.filter(
      (permission) => !own.includes(permission) || SENSITIVE_PERMISSIONS.includes(permission),
    );
    if (refused.length > 0) {
      throw new ApiError(403, "permission_not_grantable", "Asks for more than an agent can get");
    }

    // The prefix makes a leaked token easy to recognize, for people and for scanners.
    const token = `agt_${newToken()}`;
    return withScope(this.#pool, { userId, establishmentId }, async (db) => {
      const { rows } = await db.query<Omit<AgentToken, "permissions">>(
        `INSERT INTO agent_tokens (establishment_id, agent_name, token_hash, created_by)
         VALUES ($1, $2, $3, $4)
         RETURNING id, agent_name AS "agentName", created_at AS "createdAt",
           last_used_at AS "lastUsedAt"`,
        [establishmentId, request.agentName, hashToken(token), userId],
      );
      const row = rows[0];
      if (!row) throw new Error("The agent token insert returned no row");
      await db.query(
        `INSERT INTO agent_token_permissions (establishment_id, agent_token_id, permission_code)
         SELECT $1, $2, unnest($3::text[])`,
        [establishmentId, row.id, permissions],
      );
      await logSecurityEvent(db, {
        type: "agent_token.created",
        origin,
        userId,
        establishmentId,
        details: { agentTokenId: row.id, permissions },
      });
      return { ...row, permissions, token };
    });
  }

  async revoke(userId: string, establishmentId: string, id: string, origin: Origin): Promise<void> {
    await this.#access.require(userId, establishmentId, "member.manage");
    await withScope(this.#pool, { userId, establishmentId }, async (db) => {
      const { rowCount } = await db.query(
        "UPDATE agent_tokens SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL",
        [id],
      );
      if (rowCount !== 1) throw new ApiError(404, "not_found", "No such agent token");
      await logSecurityEvent(db, {
        type: "agent_token.revoked",
        origin,
        userId,
        establishmentId,
        details: { agentTokenId: id },
      });
    });
  }

  /** Recognizes an agent by its token. */
  async identify(token: string | undefined) {
    const { rows } = await this.#pool.query<{
      id: string;
      establishment_id: string;
      agent_name: string;
      permissions: string[];
    }>("SELECT * FROM use_agent_token($1)", [hashToken(token ?? "")]);
    if (!rows[0]) throw new ApiError(401, "invalid_agent_token", "Unknown or revoked agent token");
    return rows[0];
  }
}
