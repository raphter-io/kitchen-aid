# 0005: Local stack

**Status**: accepted, 2026-12-23

## Context

The whole app has to run on a workstation and in CI, with the same isolation rules as in production.

## Decision

- **PostgreSQL 18**, a single server with one database and one account per service. No service account can connect to the other's database.
- **Traefik reads its routes from a file**, not from Docker.
- **Traefik and the data sit on two separate networks**: the gateway cannot reach PostgreSQL or RabbitMQ.
- Image versions are pinned.

## Consequences

- There is only one PostgreSQL server to run, but an outage affects both services. Production can use two without a code change.
- Adding a service takes an explicit route: nothing is exposed by accident.

## Ruled out

- Automatic service discovery by Traefik: it gives the gateway, which faces the Internet, access to Docker and therefore to the whole machine.
- PostgreSQL 19: first release of its series, with no patch release so far.
