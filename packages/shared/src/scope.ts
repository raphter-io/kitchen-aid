import type { Pool, PoolClient } from "pg";

/** On whose behalf a query runs. The database hides every row outside this scope. */
export interface Scope {
  establishmentId?: string;
  userId?: string;
}

/** Runs `work` in a transaction limited to `scope`, undone if it fails. */
export async function withScope<Result>(
  pool: Pool,
  scope: Scope,
  work: (client: PoolClient) => Promise<Result>,
): Promise<Result> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // `true` limits the values to this transaction: the next user of the connection starts blank.
    await client.query(
      "SELECT set_config('app.establishment_id', $1, true), set_config('app.user_id', $2, true)",
      [scope.establishmentId ?? "", scope.userId ?? ""],
    );
    const result = await work(client);
    await client.query("COMMIT");
    client.release();
    return result;
  } catch (error) {
    client.release(true); // closing the connection also undoes the transaction
    throw error;
  }
}
