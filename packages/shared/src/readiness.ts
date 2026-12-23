import type { Pool } from "pg";
import type { Connection } from "rabbitmq-client";

/** Tells whether the service can work right now, without saying why to the outside. */
export function createReadinessCheck(pool: Pool, broker: Connection, timeoutMs = 2000) {
  return async (): Promise<boolean> => {
    const timeout = new Promise<boolean>((resolve) => {
      setTimeout(resolve, timeoutMs, false).unref();
    });
    const database = pool.query("SELECT 1").then(
      () => broker.ready,
      () => false,
    );
    return Promise.race([database, timeout]);
  };
}
