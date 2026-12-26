# Sprint 2: stock and stock counts

**Status**: finished on 2026-12-26. The first real count, by the owner, is still to come.

**Goal**: the chef counts a cold room on a phone, or an agent does it from what the chef said, and the app knows what is left.

| PR    | Contents                                                                                          | Done when                                                       |
| ----- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| PR-12 | Stock: movements and counts in the database, stock computed from them                             | Stock is right after any mix of counts and movements            |
| PR-13 | Counts API: one call for a whole count, in packagings or base units, zone optional                | An item left out is unchanged, a zero empties it                |
| PR-14 | Movements API: receipt, use, waste, transfer between zones                                        | A transfer changes no total, a repeated request changes nothing |
| PR-15 | Count screen on a phone, zone by zone                                                             | A count goes through in the browser test                        |
| PR-16 | Stock on screen: what is left, date of the last count, items under their alert level, waste entry | An item under its level shows up on the dashboard               |
| PR-17 | Agents: screen to give and withdraw access, and a guide for the agent that updates the stock      | An agent submits a count with its own token                     |
| PR-18 | Online test environment, redeployed after each merge into `dev`                                   | The owner opens the app on their own phone                      |
| PR-19 | Demo and progress report                                                                          | The owner tries a real count                                    |

Added at the owner's request once the app was online: inviting people from the site, the role "Responsable", a new look, shortcuts on the dashboard, − and + buttons when counting, a stock gauge, pictures by category and a badge that says how each item is stored.

## What works

The app is online. The chef or a manager counts a zone on a phone, records deliveries, uses, losses and transfers, and sees what is left and what runs low. An agent does the same through the API, with its own access that the chef gives and withdraws. Each merge into `dev` reaches the site on its own.

The CI goes through all of it on the real stack: unit tests, integration tests, one browser test and the checks in `deploy/verify.sh`.

## What is missing

- **Never tried in a real kitchen**: the owner has not counted a zone yet. Safari and screen readers were not tried either.
- **No screen** to change someone's role, remove them, or manage categories.
- **No counting offline**, and no recurring counts with reminders.
- **Backups stay on the server** they protect, and restoring one was never rehearsed.
- **Used idempotency keys and sent events** still pile up.
- **An agent's movements** do not say which agent made them.

## Rules to keep

- Stock is never written: last count plus movements since.
- An adjustment applies right away, even if the item is also kept in a zone that was not counted. The app says so without blocking.
- Each line of a count keeps the quantity as it was said, next to its conversion.
- A loss followed by a similar gain is flagged as probably misplaced, so as not to inflate waste.

## Questions for the owner

1. Are the units and the starting categories right?
2. At what time does a service day end? 4 a.m. unless told otherwise.
