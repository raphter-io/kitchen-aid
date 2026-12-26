# 0022: Recipes

**Status**: accepted, 2026-12-26

## Context

The chef writes a recipe once, then says "I am making a bolognese for 20" and expects the stock to follow. Recipes change over time, and yesterday's production must still be explained by yesterday's recipe.

## Decision

- **A recipe makes an item.** The bolognese is an item like the beef: it is counted, stored and used in other recipes. The recipe bears its name, and there is only one recipe in use per item.
- **What a recipe says is never rewritten.** Changing the yield, the method or the ingredients adds a revision, with its author and date.
- **Each ingredient is kept as it was said and in the base unit of its item**, like a line of a count: "2 cans" and 8.2 kg.
- **The quantity is what goes into the dish.** A loss in percent gives what leaves the stock: 1 kg of onions in the pan that lose 20 % take 1.25 kg.
- **A recipe can use what another one makes**, and never itself, even through others. The service refuses such a loop when a recipe is saved or restored.
- **A recipe says whether its dish is stocked.** A sauce goes to the fridge, a dish made to order goes to the table.
- **Reading and writing recipes have their own permissions**: `recipe.view` and `recipe.manage`.

## Consequences

- Renaming a recipe is renaming its item. Archiving the item hides the recipe.
- Changing how much a can holds does not change the recipes that use it: they are saved again.
- "A pinch of salt" has no quantity: it goes in the method, and does not leave the stock.
- The chef's own library, shared between restaurants, will copy recipes into each one. Nothing here prevents it.

## Ruled out

- Recipes with their own name, apart from the items: the dish in stock and its recipe would drift apart.
- Overwriting a recipe: simpler, but nobody could tell why ten portions used 2 kg last month and 1.5 kg today.
- Several recipes for one item: making it would always start with a question. A variant is another item.
