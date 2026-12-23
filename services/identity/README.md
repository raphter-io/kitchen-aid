# Identity service

Accounts, sign-in, two-factor authentication, roles, permissions, invitations and tokens. It signs the tokens that the other services verify.

No other service reads its PostgreSQL database.

| Route         | Answers                                                            |
| ------------- | ------------------------------------------------------------------ |
| `GET /health` | 200 while the process runs, whatever the state of its dependencies |
| `GET /ready`  | 200 when PostgreSQL and RabbitMQ answer, 503 otherwise             |

Settings: `DATABASE_URL`, `RABBITMQ_URL`, `TOKEN_SIGNING_SECRET` and `TWO_FACTOR_SECRET` (32 characters or more each), and `PORT` (3000 by default). `node dist/migrate.js` applies the migrations in `migrations/`; the service never does it on its own.

## Reading and writing data

The service only sees rows inside a scope. Use `withScope(pool, { establishmentId, userId }, ...)` from `@app/shared`; outside it, tables look empty. See [ADR 0007](../../docs/adr/0007-tenant-isolation.md).

## First account

There is no public sign-up. With the local stack running, this creates an account and its first establishment. It asks for the password, which needs at least 12 characters:

```sh
docker compose -f deploy/compose.yaml exec identity \
  node dist/create-owner.js chef@example.com "Chef" "My restaurant"
```

The API is described in [`identity.yaml`](../../packages/contracts/openapi/identity.yaml). Every route needs a session unless it is marked `@Public()`.

## Calling another service

People and agents exchange what they have for an access token, then send it as `Authorization: Bearer`. It lasts 5 minutes and names one establishment.

| Who    | Exchanges     | At                                           |
| ------ | ------------- | -------------------------------------------- |
| Person | Their session | `POST /v1/establishments/{id}/access-tokens` |
| Agent  | Its own token | `POST /v1/agent/access-tokens`               |

See [ADR 0009](../../docs/adr/0009-two-factor-and-tokens.md).
