# Contracts

What the services promise to everyone else. A contract changes before the code that uses it.

- `openapi/`: one OpenAPI file per service.
- `src/events.ts`: one schema per event exchanged over RabbitMQ. An event is named `<service>.<event>.v<version>`; a breaking change creates a new version.
- `postman/`: a collection to try the API by hand. A test checks that its requests exist in the contracts.

## Agents

An agent reads [its guide](../../apps/web/public/agent-guide.md), which the site serves at `/agent-guide.md`. A test checks that its requests exist in the contracts. Update it when a rule changes.

## Trying the API with Postman

1. Start the [local stack](../../deploy) and create a restaurant and its chef, as explained there.
2. In Postman, import `postman/kitchen.postman_collection.json`.
3. In the variables of the collection, fill in `email` and `password`.
4. Run the requests from top to bottom. Each one keeps what the next needs, two-factor codes included.

If two-factor authentication is already on, put the secret of your authenticator app in `twoFactorSecret` and skip its two requests. These variables stay on your machine: do not export the collection with them filled in.
