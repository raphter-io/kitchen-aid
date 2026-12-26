# 0015: Recording and cancelling movements

**Status**: accepted, 2026-12-23

## Context

Between two counts, the stock follows deliveries, what is used and what is lost. People rarely say where something was taken from, and sometimes get it wrong.

## Decision

- **Quantities are always positive**: the type of the movement says whether they come in or go out. An agent cannot turn a loss into a delivery with a wrong sign.
- **The zone is optional.** An item kept in a single zone goes in or out of it. Otherwise the place stays unknown, and the next count of the item settles it.
- **A transfer is two movements with a shared id**, so the total cannot change. Opening a product is a transfer to the zone of opened products.
- **A mistake is cancelled by the opposite movement, dated like the first.** If a count came in between, neither has any effect on today's stock, which is right: the count saw what was really there.
- **The gap of a count cannot be cancelled**: the kitchen is counted again. Nor can a cancellation: the movement is recorded again.

## Consequences

- The stock can go below zero, and nothing refuses a transfer of more than what is there: goods can be used before their delivery is recorded.
- Each movement keeps the cost of its goods, see [0019](0019-cost-of-the-stock.md).
- What is made in the kitchen enters the stock through a count until recipes exist.

## Ruled out

- Asking for the zone each time: people would pick any zone to be done with it, and a wrong place is worse than an unknown one.
- Changing or deleting a movement: nobody could explain yesterday's figure any more.
