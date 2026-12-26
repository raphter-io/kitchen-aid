# 0021: Deliveries

**Status**: accepted, 2026-12-26

## Context

What arrives is not always what was ordered: a box is missing, comes two days later, or costs more. The person who checks it is often not the one who ordered.

## Decision

- **A delivery is a set of stock movements linked to the lines of the order.** There is no separate table, so the stock and the order cannot disagree.
- **What arrived of a line is computed from its movements**, cancellations included. Cancelling a wrong movement also corrects the order.
- **What is missing has to be said.** Completing an order takes a quantity for every line, 0 included. A line that was forgotten is refused, not taken as missing.
- **An order is complete when a person says so**, not when the quantities match. The rest can be left on its way, or given up, and what was given up is needed again at once.
- **The stock takes the price of the order, or that of the invoice when it is given.** That price becomes the supplier's from that day. If the product is invoiced in another packaging, its price follows in proportion.
- **Receiving takes `stock_movement.create` only.** A cook can check a delivery without seeing prices. Giving a price takes `supplier.manage`.

## Consequences

- Something that was not ordered is recorded as a plain receipt, on the item.
- An order that partly arrived can no longer be cancelled, only completed.
- The order keeps the price that was agreed. The difference with the invoice shows in the history of prices.

## Ruled out

- A table of deliveries: it would hold the same quantities as the movements, and one of the two would end up wrong.
- Guessing that whatever was not mentioned arrived, or did not: both guesses put a wrong figure in the stock.
