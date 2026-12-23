import type { Pool, PoolClient } from "pg";

/** Where a request comes from. */
export interface Origin {
  ip: string;
  device: string | undefined;
}

interface SecurityEvent {
  type: string;
  origin: Origin;
  userId?: string;
  establishmentId?: string;
  details?: Record<string, unknown>;
}

/** Never put a secret, a code or an address someone typed in `details`. */
export async function logSecurityEvent(db: Pool | PoolClient, event: SecurityEvent): Promise<void> {
  await db.query(
    `INSERT INTO security_events
       (establishment_id, actor_type, actor_id, event_type, ip_address, details)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      event.establishmentId,
      event.userId ? "user" : "anonymous",
      event.userId,
      event.type,
      event.origin.ip,
      event.details ?? {},
    ],
  );
}
