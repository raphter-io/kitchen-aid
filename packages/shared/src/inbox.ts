import { setTimeout } from "node:timers/promises";
import { type EventEnvelope, eventEnvelope } from "@app/contracts";
import type { Pool, PoolClient } from "pg";
import { type Connection, type Consumer, ConsumerStatus } from "rabbitmq-client";
import { EVENTS_EXCHANGE } from "./broker.ts";

/** Applies an event, using the transaction that also marks it as processed. */
export type EventHandler = (client: PoolClient, event: EventEnvelope) => Promise<void>;

interface ConsumerOptions {
  pool: Pool;
  broker: Connection;
  queue: string;
  handlers: Readonly<Record<string, EventHandler>>;
  onError: (error: unknown) => void;
}

const RETRY_DELAY_MS = 1000;

/**
 * Processes each event once, even when it is delivered several times. An event
 * that cannot be read, or that keeps failing, ends up in the `<queue>.dead` queue.
 */
export async function startEventConsumer(options: ConsumerOptions): Promise<Consumer> {
  const { pool, broker, queue, handlers, onError } = options;
  const deadQueue = `${queue}.dead`;

  // Must exist before the first message is read, or a rejected one would be lost.
  await broker.queueDeclare({
    queue: deadQueue,
    durable: true,
    arguments: { "x-queue-type": "quorum" },
  });

  const consumer = broker.createConsumer(
    {
      queue,
      queueOptions: {
        durable: true,
        arguments: {
          "x-queue-type": "quorum",
          "x-delivery-limit": 5,
          "x-dead-letter-exchange": "",
          "x-dead-letter-routing-key": deadQueue,
        },
      },
      exchanges: [{ exchange: EVENTS_EXCHANGE, type: "topic", durable: true }],
      queueBindings: Object.keys(handlers).map((routingKey) => ({
        exchange: EVENTS_EXCHANGE,
        routingKey,
      })),
      qos: { prefetchCount: 10 },
    },
    async (message) => {
      const parsed = eventEnvelope.safeParse(message.body);
      const handler = parsed.success ? handlers[parsed.data.type] : undefined;
      if (!parsed.success || !handler) {
        onError(new Error(`Unreadable event ${message.messageId ?? "without id"}, set aside`));
        return ConsumerStatus.DROP;
      }

      let client: PoolClient;
      try {
        client = await pool.connect();
      } catch (error) {
        // The database is down: not the event's fault, so this attempt does not count.
        onError(error);
        await setTimeout(RETRY_DELAY_MS);
        return ConsumerStatus.NACK;
      }
      try {
        await processOnce(client, parsed.data, handler);
        return ConsumerStatus.ACK;
      } catch (error) {
        onError(error);
        await setTimeout(RETRY_DELAY_MS);
        return ConsumerStatus.REQUEUE;
      }
    },
  );
  consumer.on("error", onError);
  return consumer;
}

async function processOnce(client: PoolClient, event: EventEnvelope, handler: EventHandler) {
  try {
    await client.query("BEGIN");
    const { rowCount } = await client.query(
      `INSERT INTO processed_events (event_id, event_type) VALUES ($1, $2)
       ON CONFLICT (event_id) DO NOTHING`,
      [event.id, event.type],
    );
    if (rowCount === 1) await handler(client, event);
    await client.query("COMMIT");
    client.release();
  } catch (error) {
    client.release(true); // closing the connection also undoes the transaction
    throw error;
  }
}
