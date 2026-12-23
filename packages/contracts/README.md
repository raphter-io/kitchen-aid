# Contracts

What the services promise to everyone else. A contract changes before the code that uses it.

- `openapi/`: one OpenAPI file per service.
- `src/events.ts`: one schema per event exchanged over RabbitMQ. An event is named `<service>.<event>.v<version>`; a breaking change creates a new version.
