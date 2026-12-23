# Deployment

Local stack: Traefik, PostgreSQL and RabbitMQ.

```sh
cp deploy/.env.example deploy/.env
docker compose -f deploy/compose.yaml up --wait
deploy/verify.sh
```

| Part             | Address                | Purpose                                              |
| ---------------- | ---------------------- | ---------------------------------------------------- |
| Traefik          | http://localhost:8080  | The only way into the app                            |
| PostgreSQL       | `localhost:5432`       | `identity` and `catalog` databases, one account each |
| RabbitMQ         | `localhost:5672`       | Events between services                              |
| RabbitMQ console | http://localhost:15672 | Watch events go through                              |

Ports are only open on your machine. If one is already taken, change it in `deploy/.env`.

Databases are only created on first start. To start over, **deleting local data**:

```sh
docker compose -f deploy/compose.yaml down --volumes
```

Production infrastructure lives in a private repo.
