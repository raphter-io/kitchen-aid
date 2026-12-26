# Sprint 4: recipes

**Status**: built, 2026-12-26. The first real recipe, by the owner, is still to come.

**Goal**: the chef writes a recipe once, then says "bolognese, 20 portions": the ingredients leave the stock on their own, and the app knows what a portion costs.

| Step | Contents                                                                                       | Done when                                                              |
| ---- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| 4.1  | Recipes API: ingredients in the kitchen's own words, losses, recipes within recipes, revisions | A changed recipe still shows what it said before                       |
| 4.2  | Recipe screens: list, sheet, writing                                                           | The chef writes the bolognese on a phone                               |
| 4.3  | Production API: what is needed and missing, then ingredients out and dish in, and undoing it   | 20 portions take the right quantities out, and undoing puts them back  |
| 4.4  | Production screen: choose, see what is missing, correct what was really used, confirm          | The chef goes from "I am making a bolognese" to the right stock        |
| 4.5  | Cost and margin: cost of a portion from the prices paid, margin from the selling price         | A price that rises shows on the dishes, without changing what was made |
| 4.6  | Agent guide for recipes, demo and report                                                       | An agent told "I made 20 bolognese" records it                         |

Not in this sprint: allergens, use-by dates and lots, the chef's library shared between restaurants, sales.

## What works

The chef writes a recipe by picking items, then says how many are made. The ingredients leave the stock and the dish enters it, or goes straight to the table. What is missing is announced and never blocks. What was done otherwise is corrected on the spot, and a mistake is undone as a whole, even days later. A sauce is a dish like any other: it is counted, used in other recipes, and carries its own cost.

Every recipe shows what a portion costs at today's prices. With a selling price, it shows the margin too. A missing price is named instead of giving a sum that is too low.

An agent does the same through the API when the chef allows it. The guide at `/agent-guide.md` tells it how, and the browser test has an agent record a production.

## What is missing

- **Never tried in a real kitchen**, nor on a real phone, and the migrations were not rehearsed on a copy of the online data.
- **A recipe or a production being typed is lost** if the page closes before it is saved, unlike a count.
- **A missing sauce is not made on its own**: its own recipe is recorded first.
- **An ingredient kept in several zones** is taken from none in particular, until the next count.
- **An agent that already has an access** keeps its rights: a new access is needed to let it use recipes.
- **Selling prices have no history**, and no sale is recorded: the margin is the one of a dish, not of a service.

## Rules to keep

- A production only creates movements. The stock stays computed.
- Something missing is announced, never refused: goods can be used before their delivery is recorded.
- Changing a recipe or a price does not change the past.

## Questions for the owner

1. Is the food eaten on the spot, at 10 % VAT? That is the rate until told otherwise.
2. Can everyone in the kitchen make a recipe, and only the chefs write them? That is how it is until told otherwise.
