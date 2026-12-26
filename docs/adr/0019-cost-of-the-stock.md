# 0019: Cost of the stock

**Status**: accepted, 2026-12-26. Which price values the stock is provisional, until the owner decides.

## Context

The chef wants to know what the stock is worth, and what was lost. Prices change, and yesterday's losses must not.

## Decision

- **Each movement keeps the cost of one base unit at that time.** Like the rest of a movement, it never changes.
- **A delivery is taken at the price paid when it is said, otherwise at the supplier's price of that day.** The price paid is that of the whole line, as on an invoice: nobody has to divide.
- **The supplier's price is that of the preferred product**, otherwise of the one priced last.
- **The stock is worth the last price paid.** Before any delivery with a cost, it is worth the supplier's price. A new price only counts once something was bought at it.
- **What goes out, and the gap of a count, cost the last price paid.**
- **The value is computed, like the stock.** One database function gives the costs, so that every figure follows the same rule.
- **Costs are only given with `supplier.view`**, like prices. Everyone who records a delivery can say what was paid.

## Consequences

- An item without any price has no cost. It is left out of the total, and the app says how many are.
- Movements recorded before this have no cost.
- A delivery recorded before its price was entered keeps an empty cost.
- After a rise, the whole stock takes the new price at the next delivery, even what was bought cheaper.
- Changing the rule later, to an average for example, takes one function: the prices paid are all there.

## Ruled out

- The average price: closer for goods that keep, but a chef cannot check it at a glance, and one wrong delivery weighs on it for long.
- First in, first out: nobody records which box was opened.
- Working out past costs from today's prices: last month's losses would change every week.
