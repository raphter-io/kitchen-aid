# Identity service

Accounts, sign-in, two-factor authentication, roles, permissions, invitations and tokens. It signs the tokens that the other services verify.

No other service reads its PostgreSQL database.

| Route         | Answers                                                            |
| ------------- | ------------------------------------------------------------------ |
| `GET /health` | 200 while the process runs, whatever the state of its dependencies |
| `GET /ready`  | 200 when PostgreSQL and RabbitMQ answer, 503 otherwise             |

Settings: `DATABASE_URL`, `RABBITMQ_URL` and `PORT` (3000 by default). `node dist/migrate.js` applies the migrations in `migrations/`; the service never does it on its own.
