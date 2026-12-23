import { randomUUID } from "node:crypto";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { RabbitMQContainer, type StartedRabbitMQContainer } from "@testcontainers/rabbitmq";
import pg from "pg";
import type { Connection, Consumer } from "rabbitmq-client";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { connectBroker, EVENTS_EXCHANGE } from "./broker.ts";
import { type EventHandler, startEventConsumer } from "./inbox.ts";
import { appendEvent, OutboxRelay } from "./outbox.ts";

const TYPE = "catalog.ping.v1";

let postgres: StartedPostgreSqlContainer;
let rabbit: StartedRabbitMQContainer;
let pool: pg.Pool;
let broker: Connection;
let relay: OutboxRelay;
let consumer: Consumer | undefined;
let queue: string;
const errors = vi.fn();

beforeAll(async () => {
  [postgres, rabbit] = await Promise.all([
    new PostgreSqlContainer("postgres:18.7-alpine").start(),
    new RabbitMQContainer("rabbitmq:4.4.2-management-alpine").start(),
  ]);
  pool = new pg.Pool({ connectionString: postgres.getConnectionUri() });
  const url = new URL(rabbit.getAmqpUrl());
  url.username = "guest";
  url.password = "guest";
  broker = connectBroker(url.href, errors);
  relay = new OutboxRelay(pool, broker, errors);
  await pool.query(`
    CREATE TABLE outbox (id uuid PRIMARY KEY DEFAULT uuidv7(), event_type text NOT NULL,
      payload jsonb NOT NULL, occurred_at timestamptz NOT NULL DEFAULT now(), published_at timestamptz);
    CREATE TABLE processed_events (event_id uuid PRIMARY KEY, event_type text NOT NULL,
      processed_at timestamptz NOT NULL DEFAULT now());`);
});

afterAll(async () => {
  await relay?.stop();
  await broker?.close();
  await pool?.end();
  await Promise.all([postgres?.stop(), rabbit?.stop()]);
});

beforeEach(async () => {
  queue = `test.${randomUUID()}`;
  await pool.query("TRUNCATE outbox, processed_events");
});

afterEach(async () => {
  await consumer?.close();
  consumer = undefined;
});

async function subscribe(handler: EventHandler): Promise<void> {
  consumer = await startEventConsumer({
    pool,
    broker,
    queue,
    handlers: { [TYPE]: handler },
    onError: errors,
  });
  await new Promise<void>((resolve) => consumer?.once("ready", resolve));
}

async function append(finish: "COMMIT" | "ROLLBACK"): Promise<string> {
  const client = await pool.connect();
  await client.query("BEGIN");
  const id = await appendEvent(client, { type: TYPE, data: {} });
  await client.query(finish);
  client.release();
  return id;
}

const deadMessages = async () =>
  (await broker.queueDeclare({ queue: `${queue}.dead`, passive: true })).messageCount;

test("delivers a recorded event, then does not send it again", async () => {
  const handler = vi.fn<EventHandler>(async () => {});
  await subscribe(handler);

  const id = await append("COMMIT");

  expect(await relay.flush()).toBe(1);
  await vi.waitFor(() => expect(handler).toHaveBeenCalledOnce());
  expect(handler.mock.calls[0]?.[1]).toMatchObject({ id, type: TYPE });
  expect(await relay.flush()).toBe(0);
});

test("sends nothing when the change is rolled back", async () => {
  await append("ROLLBACK");

  expect(await relay.flush()).toBe(0);
});

test("applies an event once when it is delivered twice", async () => {
  const handler = vi.fn<EventHandler>(async () => {});
  await subscribe(handler);
  const id = await append("COMMIT");
  await relay.flush();
  await vi.waitFor(() => expect(handler).toHaveBeenCalledOnce());

  await pool.query("UPDATE outbox SET published_at = NULL WHERE id = $1", [id]);
  expect(await relay.flush()).toBe(1);

  await vi.waitFor(() => expect(consumer?.stats.acknowledged).toBe(2));
  expect(handler).toHaveBeenCalledOnce();
});

test("tries again after a failure, without keeping half of the work", async () => {
  const handler = vi
    .fn<EventHandler>(async () => {})
    .mockRejectedValueOnce(new Error("temporary failure"));
  await subscribe(handler);
  const id = await append("COMMIT");
  await relay.flush();

  await vi.waitFor(() => expect(consumer?.stats.acknowledged).toBe(1), 5000);
  expect(handler).toHaveBeenCalledTimes(2);
  const { rows } = await pool.query("SELECT event_id FROM processed_events");
  expect(rows).toEqual([{ event_id: id }]);
});

test("sets aside a message it cannot read", async () => {
  await subscribe(async () => {});
  const publisher = broker.createPublisher({ confirm: true });
  await publisher.send({ exchange: EVENTS_EXCHANGE, routingKey: TYPE }, { nonsense: true });
  await publisher.close();

  await vi.waitFor(async () => expect(await deadMessages()).toBe(1), 5000);
});
