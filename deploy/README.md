# Deployment

Local stack: Traefik, PostgreSQL, RabbitMQ, both services and the site.

```sh
cp deploy/.env.example deploy/.env
docker compose -f deploy/compose.yaml up --build --wait
deploy/verify.sh
```

To open the site, create a restaurant and its chef. The password is read from the keyboard, then Ctrl+D:

```sh
docker compose -f deploy/compose.yaml exec -T identity \
  node dist/create-owner.js chef@example.com "Camille" "Le Bistrot"
```

| Part             | Address                | Purpose                                                                      |
| ---------------- | ---------------------- | ---------------------------------------------------------------------------- |
| Traefik          | http://localhost:8080  | The site, and the only way into the app                                      |
| PostgreSQL       | `localhost:5432`       | `identity` and `catalog` databases, with an owner and a service account each |
| RabbitMQ         | `localhost:5672`       | Events between services                                                      |
| RabbitMQ console | http://localhost:15672 | Watch events go through                                                      |

The services answer under http://localhost:8080/api/identity/ and http://localhost:8080/api/catalog/. A route missing from [`traefik/routes.yaml`](traefik/routes.yaml) cannot be reached from outside.

Ports are only open on your machine. If one is already taken, change it in `deploy/.env`.

Databases and accounts are only created on first start: start over after a change in `postgres/` or in the passwords. To do so, **deleting local data**:

```sh
docker compose -f deploy/compose.yaml down --volumes
```

Production infrastructure lives in a private repo.
