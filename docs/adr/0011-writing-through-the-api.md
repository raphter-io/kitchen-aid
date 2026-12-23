# 0011: Writing through the API

**Status**: accepted, 2026-12-23

## Context

The same API serves people on a phone with a poor network and agents that retry on their own. Neither must create duplicates or silently undo someone else's work.

## Decision

- **Each request that adds something carries an `Idempotency-Key`.** Repeating it gives the first answer. The key belongs to whoever sent it, and a refused request does not use it up.
- **Each change carries the version that was read.** If the data changed in between, the request is refused and the caller reads again.
- **A name leads to one item only**, whatever the case and accents, aliases included. When an item is renamed, its previous name becomes an alias.
- **One change at a time per restaurant**, through a database lock held for the length of the change.
- **An item and its packagings are one unit**: changing a packaging raises the version of the item.
- **Zones and categories have their own permission**, `zone.manage`. Alert levels need `threshold.update` as well as the right to change items.

## Consequences

- Callers have to handle a refusal by reading again. The site will have to show it clearly.
- The base unit of an item cannot change, since quantities are kept in it. A mistake is fixed by archiving the item and creating another.
- Two people of the same restaurant wait for each other for a few milliseconds. Restaurants do not wait for each other.
- Used keys accumulate and will have to be purged.

## Ruled out

- The last change wins: simpler, but it erases work without telling anyone.
- Guessing duplicates from the name alone: two separate requests can be legitimate, only the caller knows.
