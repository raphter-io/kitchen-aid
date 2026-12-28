# Architecture decision records (ADR)

One record per choice that is costly to undo: the context, the decision and its consequences. An accepted record is not rewritten; a new one replaces it.

| No.                                     | Decision                                         | Status   |
| --------------------------------------- | ------------------------------------------------ | -------- |
| [0001](0001-monorepo.md)                | One repo for all services                        | Accepted |
| [0002](0002-microservices.md)           | Two services, each with its own database         | Accepted |
| [0003](0003-node-and-pnpm.md)           | Node.js 26 and pnpm                              | Accepted |
| [0004](0004-code-checks.md)             | Biome, TypeScript 6, Vitest and gitleaks         | Accepted |
| [0005](0005-local-stack.md)             | Local stack: PostgreSQL 18, Traefik and RabbitMQ | Accepted |
| [0006](0006-events.md)                  | Reliable events with an outbox                   | Accepted |
| [0007](0007-tenant-isolation.md)        | Establishments isolated by the database          | Accepted |
| [0008](0008-sign-in.md)                 | Sign-in and sessions                             | Accepted |
| [0009](0009-two-factor-and-tokens.md)   | Two-factor authentication and access tokens      | Accepted |
| [0010](0010-catalog-data.md)            | Items, units and categories                      | Accepted |
| [0011](0011-writing-through-the-api.md) | Writing through the API                          | Accepted |
| [0012](0012-web-site.md)                | The site                                         | Accepted |
| [0013](0013-stock.md)                   | How the stock is computed                        | Accepted |
| [0014](0014-stock-counts.md)            | Submitting a count                               | Accepted |
| [0015](0015-stock-movements.md)         | Recording and cancelling movements               | Accepted |
| [0016](0016-online-test-environment.md) | Online test environment                          | Accepted |
| [0017](0017-suppliers.md)               | Suppliers and the ways to order                  | Accepted |
| [0018](0018-supplier-prices.md)         | Supplier products and prices                     | Accepted |
| [0019](0019-cost-of-the-stock.md)       | Cost of the stock                                | Accepted |
| [0020](0020-orders.md)                  | Orders                                           | Accepted |
| [0021](0021-deliveries.md)              | Deliveries                                       | Accepted |
| [0022](0022-recipes.md)                 | Recipes                                          | Accepted |
| [0023](0023-productions.md)             | Productions                                      | Accepted |
| [0024](0024-recipe-costs.md)            | Cost of a recipe                                 | Accepted |
| [0025](0025-counting-without-a-zone.md) | Counting without saying where                    | Accepted |
| [0026](0026-journal.md)                 | Journal of who did what                          | Accepted |
