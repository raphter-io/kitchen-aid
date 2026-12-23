# 0002: Two services, each with its own database

**Status**: accepted, 2026-12-23

## Context

The app is public: accounts and permissions need stricter protection than the catalog. It must also be able to run in a Kubernetes cluster.

## Decision

- `identity` manages accounts and permissions, and signs tokens.
- `catalog` manages items, zones and stock.
- Each service has its own PostgreSQL database. They exchange events through RabbitMQ.
- Traefik is the only way in.

## Consequences

- A flaw in the catalog does not give access to passwords.
- The catalog verifies tokens on its own and keeps working if identity is down.
- Data copied from one service to the other arrives with a slight delay.
- There are more parts to run and test than with a single app.

## Ruled out

A single app with one database: simpler at first, but without this separation between accounts and the rest.
