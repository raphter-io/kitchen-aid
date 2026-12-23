# Catalog service

Items, packagings and storage zones, then stock and stock counts. It verifies tokens on its own, without calling the identity service.

No other service reads its PostgreSQL database.

| Route         | Answers                                                            |
| ------------- | ------------------------------------------------------------------ |
| `GET /health` | 200 while the process runs, whatever the state of its dependencies |
| `GET /ready`  | 200 when PostgreSQL and RabbitMQ answer, 503 otherwise             |

Settings: `DATABASE_URL`, `RABBITMQ_URL`, `IDENTITY_KEYS_URL` (public keys of the identity service) and `PORT` (3000 by default). `node dist/migrate.js` applies the migrations in `migrations/`; the service never does it on its own.

`node dist/ping.js` records a test event, which must reach the identity service.

The API is described in [`catalog.yaml`](../../packages/contracts/openapi/catalog.yaml). Every route needs an access token unless it is marked `@Public()`.
