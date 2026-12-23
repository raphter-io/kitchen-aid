import type { EventEnvelope } from "@app/contracts";
import type { Pool, PoolClient } from "pg";
import type { Connection, Publisher } from "rabbitmq-client";
import { EVENTS_EXCHANGE } from "./broker.ts";

type NewEvent = Pick<EventEnvelope, "type" | "data">;

interface OutboxRow {
  id: string;
  event_type: string;
  occurred_at: Date;
  payload: EventEnvelope["data"];
}

const BATCH_SIZE = 100;

/**
 * Records an event in the caller's transaction, so that the event exists if and
 * only if the change it describes was saved.
 */
export async function appendEvent(client: PoolClient, event: NewEvent): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    "INSERT INTO outbox (event_type, payload) VALUES ($1, $2) RETURNING id",
    [event.type, event.data],
  );
  const row = rows[0];
  if (!row) throw new Error("The outbox insert returned no row");
  return row.id;
}

/**
 * Sends recorded events to RabbitMQ. An event can be sent twice if the service
 * stops between sending and saving, never lost: consumers must ignore repeats.
 */
export class OutboxRelay {
  readonly #pool: Pool;
  readonly #publisher: Publisher;
  readonly #onError: (error: unknown) => void;
  readonly #stopping = new AbortController();
  #loop: Promise<void> | undefined;

  constructor(pool: Pool, broker: Connection, onError: (error: unknown) => void) {
    this.#pool = pool;
    this.#onError = onError;
    this.#publisher = broker.createPublisher({
      confirm: true,
      exchanges: [{ exchange: EVENTS_EXCHANGE, type: "topic", durable: true }],
    });
  }

  start(intervalMs = 500): void {
    this.#loop ??= this.#run(intervalMs);
  }

  async stop(): Promise<void> {
    this.#stopping.abort();
    await this.#loop;
    await this.#publisher.close();
  }

  /** Sends one batch and returns how many events it held. */
  async flush(): Promise<number> {
    const client = await this.#pool.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query<OutboxRow>(
        `SELECT id, event_type, occurred_at, payload FROM outbox
         WHERE published_at IS NULL ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED`,
        [BATCH_SIZE],
      );
      for (const row of rows) {
        const event: EventEnvelope = {
          id: row.id,
          type: row.event_type,
          occurredAt: row.occurred_at.toISOString(),
          data: row.payload,
        };
        await this.#publisher.send(
          { exchange: EVENTS_EXCHANGE, routingKey: event.type, messageId: event.id, durable: true },
          event,
        );
      }
      if (rows.length > 0) {
        await client.query("UPDATE outbox SET published_at = now() WHERE id = ANY($1::uuid[])", [
          rows.map((row) => row.id),
        ]);
      }
      await client.query("COMMIT");
      client.release();
      return rows.length;
    } catch (error) {
      client.release(true); // closing the connection also undoes the transaction
      throw error;
    }
  }

  async #run(intervalMs: number): Promise<void> {
    while (!this.#stopping.signal.aborted) {
      const sent = await this.flush().catch((error: unknown) => {
        this.#onError(error);
        return 0;
      });
      if (sent < BATCH_SIZE) await this.#pause(intervalMs);
    }
  }

  #pause(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const { signal } = this.#stopping;
      if (signal.aborted) return resolve();
      const done = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      signal.addEventListener("abort", done);
    });
  }
}
