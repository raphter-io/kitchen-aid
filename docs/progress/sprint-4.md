# Sprint 4: recipes

**Status**: in progress, started 2026-12-26.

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

## Rules to keep

- A production only creates movements. The stock stays computed.
- Something missing is announced, never refused: goods can be used before their delivery is recorded.
- Changing a recipe or a price does not change the past.
