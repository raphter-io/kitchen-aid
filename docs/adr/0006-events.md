# 0006: Reliable events with an outbox

**Status**: accepted, 2026-12-23

## Context

A service saves a change in its database, then tells the others through RabbitMQ. If it stops between the two, the event is lost and the services disagree without anyone noticing.

## Decision

- **Outbox when sending**: the event is written to an `outbox` table in the same transaction as the change. A background task then sends it and waits for RabbitMQ to confirm.
- **Each event counts once when receiving**: the consumer records the event id in `processed_events`, in the same transaction as its work, and ignores repeats.
- **Nothing blocks the queue**: an event that cannot be read, or that fails too many times, goes to the `<queue>.dead` queue. A database outage does not count as a failure.
- Events are described with Zod in `packages/contracts` and checked on arrival.

## Consequences

- A RabbitMQ outage delays events but does not lose them.
- An event can arrive half a second late, and is not guaranteed to arrive in order.
- A consumer only receives events sent after its queue was first created.
- Someone has to watch the `.dead` queues. No alert exists yet.
- Sent events stay in the `outbox` table. They will have to be purged once volumes grow.

## Ruled out

- Sending straight to RabbitMQ after saving: simpler, but loses events silently.
- Reading the PostgreSQL log (Debezium): sturdier at scale, but one more heavy system to run.
