# 0025: Counting without saying where

**Status**: accepted, 2026-12-28

## Context

The owner tells an agent "I have 4 lasagnas left" and rarely says where. Such a count is one of the whole kitchen ([0013](0013-stock.md)). Its quantity went to the place that means "nobody knows where", while a movement of the same item went to its only zone ([0015](0015-stock-movements.md)). The total was right, but using one lasagna showed 4 somewhere and -1 in the freezer.

## Decision

- **An item kept in a single zone is counted there when nobody says where**, the same rule as for movements.
- **The zone is kept with the line**, as it was that day: moving the item later does not rewrite the past.
- **The count itself stays one of the whole kitchen**: it still settles every place.

## Consequences

- An agent does not have to ask where, unless the item is kept in several zones.
- Counts recorded before this keep their quantity without a place, until the next count.

## Ruled out

- Filling in the zone of the count: one count can hold items from several zones.
- Reading the zone of the item each time: moving it would move what was counted long ago.
