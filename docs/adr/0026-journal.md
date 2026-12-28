# 0026: A journal of who did what

**Status**: accepted, 2026-12-28

## Context

The owner rarely opens the app: agents change it for them. They need to check what each agent and each person did. Counts, movements, orders, prices and recipes kept their author, each on its own screen or on none. Changes to items and zones only kept the author in an event, without the previous value, and suppliers kept nothing. An agent was shown as "an agent", without its name.

## Decision

- **One table, `journal_entries`, for everything that changes in the catalog.** An entry is written in the transaction of the change, so that one never exists without the other.
- **An entry stands on its own**: names, zones and quantities are those of that day, before and after. Renaming an item later does not rewrite the past.
- **One request is one entry**: a delivery of 12 items is one entry with 12 lines. Prices on an invoice are entries of their own.
- **Nobody can rewrite it.** The service may add and read entries, not change or delete them.
- **The stock still comes from counts and movements** ([0013](0013-stock.md)). The journal is only read by people and agents.
- **Contacts are not in it.** They are people and are erased on request ([0017](0017-suppliers.md)): the journal only says that the list changed.
- **An agent's name travels in its access token.** The catalog keeps it at the agent's first change. The name shows everywhere an author does.
- **The entries of a new journal are rebuilt from what was already kept.** They have no previous values where none were known.
- **Reading it takes `stock_movement.view`**, "see the history". What concerns suppliers and recipes also takes the permission to see them.

## Consequences

- Whoever adds a kind of change has to record it: `record`, in `services/catalog/src/journal`.
- An agent that was removed before this existed has no name. An agent that got a new access is one author with several ids.
- Sign-ins and accesses stay in the security log of the identity service, which the app does not show yet.

## Ruled out

- A view over the existing tables: no previous values, no author for suppliers, and one more branch to sort for each table.
- Database triggers: they see columns, not the names people read, nor that 12 rows are one delivery.
- Announcing agents by events, like people: the names of existing agents would have to be sent again, and lost if the catalog was not listening yet.
