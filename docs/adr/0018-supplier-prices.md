# 0018: Supplier products and prices

**Status**: accepted, 2026-12-26

## Context

Two suppliers sell the same soy sauce in bottles of 75 cl and of 1 L, one orders by the box and invoices by the bottle. The chef wants to know who is cheaper, and what went up.

## Decision

- **The kitchen's item and the supplier's product are two things.** Recipes, stock and counts only know the item. A supplier product points to one item, and each of its packagings says how much of the item's base unit it holds.
- **Suppliers are compared by the price of one base unit**, computed by the database. The packaging on the invoice tells the price of a product, since that is what gets paid. Without one, the packaging priced last does.
- **A price has a start date and is never changed.** The next one takes over on its day, so a price list for next month can be entered today. For the same day, the last one entered wins, which is how a mistake is fixed.
- **A price keeps what the packaging held.** A box that shrinks at the same price shows as a rise, and past prices do not move.
- **The same price again is not stored.** Otherwise each invoice would hide the last rise.
- **Prices are in euros, before VAT.**
- **Prices are seen with `supplier.view`.** A cook who only sees the stock does not see them.

## Consequences

- Changing what a packaging holds ends its current price: a new one has to be entered.
- A price does not raise the version of its product. An agent that records prices does not get in the way of someone editing the sheet.
- Prices of one base unit keep 8 decimals: a gram of flour costs a fraction of a cent.

## Ruled out

- One price on the product: no history, and no way to tell a rise.
- An end date on each price: two dates that can contradict each other, for something the next price already says.
- Comparing the cheapest packaging: the kitchen may never order by the pallet.
