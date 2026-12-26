# 0024: Cost of a recipe

**Status**: accepted, 2026-12-26

## Context

The chef wants to know what a portion costs and what it leaves, and to see at once when a supplier's price eats the margin.

## Decision

- **The cost of a recipe is computed, never stored**: each ingredient at today's price, down to what is bought. A price that rises shows on every dish that uses it, even through a sauce.
- **A price is the one that values the stock**: what was last paid, otherwise what the supplier asks.
- **It is not the cost of what was made.** A production keeps the cost of its own day ([0023](0023-productions.md)), and what is in the fridge is worth that.
- **What leaves the stock is what costs**: losses are included.
- **When one price is unknown, there is no cost**, and the app names what lacks a price. A partial sum would look like a good margin.
- **The selling price is on the recipe**, VAT included, for one portion or one piece, with the VAT rate of the sale. Changing it adds no revision: it does not change how the dish is made. The margin is worked out before VAT.
- **Costs are only for those who see the suppliers' prices** (`supplier.view`). The selling price is on the menu: everyone sees it.

## Consequences

- A dish that is made but was never recorded as made is worth its recipe in the stock.
- The past selling prices are not kept. They will come with the sales.
- The rate is 10 % unless told otherwise, the one of a meal eaten on the spot. Provisional, until the chef decides.
- Labor and energy are not counted: this is the cost of the ingredients.

## Ruled out

- Storing the cost on the recipe, and updating it at each delivery: one more thing that can be wrong, for a sum that takes a few milliseconds.
- Using the cost of the last production: it would hide a price that rose since.
