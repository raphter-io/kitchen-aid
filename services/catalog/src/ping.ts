// Records a test event, which must reach the identity service. Prints its id.
import { catalogPing } from "@app/contracts";
import { appendEvent, requireEnv } from "@app/shared";
import pg from "pg";

const { DATABASE_URL } = requireEnv(["DATABASE_URL"]);
const pool = new pg.Pool({ connectionString: DATABASE_URL });
const client = await pool.connect();
await client.query("BEGIN");
const id = await appendEvent(client, { type: catalogPing.shape.type.value, data: {} });
await client.query("COMMIT");
client.release();
await pool.end();
console.log(id);
