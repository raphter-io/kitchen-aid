# 0023: Productions

**Status**: accepted, 2026-12-26

## Context

"I am making a bolognese for 20": the ingredients must leave the stock on their own, and the dish must enter it. The cook does not always follow the recipe, and sometimes makes a mistake when recording it.

## Decision

- **A production only creates movements**: one `production_out` per ingredient, and one `production_in` for the dish unless it is served at once. The stock stays computed.
- **It keeps the revision of the recipe that was used**, the quantity, who and when. It is never rewritten.
- **The cook only says what differed**: 0 for what was left out, another quantity, or an item that the recipe does not name. The rest follows the recipe.
- **Something missing is announced, never refused.** `needs` tells it beforehand. The stock can go below zero until the delivery is recorded.
- **A production is cancelled as a whole**, by opposite movements. Whether it is cancelled is read from them, not stored. One of its movements cannot be cancelled alone.
- **What is made here costs what its ingredients cost that day.** That cost counts like the price of a delivery, so a sauce used in a lasagna carries its own. When the cost of one ingredient is unknown, so is that of the dish: a partial sum would look like a good margin.
- **No new permission**: whoever can record a use can record a production.

## Consequences

- A sauce that is missing is not made on its own: its own production is recorded first, otherwise its stock goes below zero.
- Correcting a production is cancelling it, then recording it again.
- An ingredient kept in several zones is taken from no zone in particular, like any other use. The next count puts things right.

## Ruled out

- Taking out the ingredients of the ingredients when a sauce is missing: the stock would be right only if the cook really made it now, and the app cannot know.
- Refusing when there is not enough: the cook would stop recording, and the stock would be wrong for good.
