# Kitchen app

A kitchen management app built for the chef, who keeps it from one restaurant to the next: items, storage zones, stock and stock counts. Screens and AI agents use the same API, with the same permission checks.

> **Status**: both services run behind the gateway. On the site, you can sign in with two-factor authentication and manage items and storage zones. Inviting people and giving agents access only goes through the API for now.

## Layout

| Folder                                     | Contents                                                                 |
| ------------------------------------------ | ------------------------------------------------------------------------ |
| [`services/identity`](services/identity)   | Accounts, sign-in, two-factor authentication, roles, permissions, tokens |
| [`services/catalog`](services/catalog)     | Items, storage zones, packagings, then stock and stock counts            |
| [`apps/web`](apps/web)                     | Next.js site, designed for phones first                                  |
| [`packages/contracts`](packages/contracts) | Shared contracts: API (OpenAPI) and events                               |
| [`packages/shared`](packages/shared)       | Small technical helpers, no business rules                               |
| [`deploy`](deploy)                         | Local Docker Compose stack                                               |
| [`docs/adr`](docs/adr)                     | Architecture decisions and their reasons                                 |
| [`docs/progress`](docs/progress)           | Sprint progress                                                          |

## Getting started

You need Node.js (version in [`.nvmrc`](.nvmrc)) and pnpm (version in [`package.json`](package.json)).

```sh
pnpm install
pnpm check             # lint, types and unit tests
pnpm test:integration  # with real PostgreSQL and RabbitMQ, needs Docker
pnpm format            # fix formatting
```

To run the local stack (Traefik, PostgreSQL, RabbitMQ), see [`deploy`](deploy).

## Contributing

Branch, commit and PR rules are in [CONTRIBUTING.md](CONTRIBUTING.md). Agents also read [CLAUDE.md](CLAUDE.md).

## Rights

The code is public but not open source: all rights reserved.
