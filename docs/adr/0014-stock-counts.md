# 0014: Submitting a count

**Status**: accepted, 2026-12-23

## Context

A count comes from a phone in a cold room, or from an agent that listened to the chef: "four plaquettes of butter and 300 grams, no more cream". It is often partial.

## Decision

- **One call holds the whole count**, and it is all or nothing: a single line that cannot be understood refuses the rest, so that nobody has to guess what went through.
- **Each line keeps what was said**, in a packaging or in a unit, next to its conversion. Weights, volumes and pieces convert into each other only if the item says its density or the weight of a piece. Otherwise the line is refused rather than guessed.
- **The answer tells the gap** with the stock computed just before, and the other zones where the item is kept. It informs and never blocks.
- **A gain that follows a similar loss within two days is flagged as probably misplaced**: 20% apart at most, and a loss explains one gain only. The flag is on the gain, since the loss is already recorded and history does not change.
- **Someone who counts without the right to see the stock is not told what was expected.**
- **A count cannot be in the future.** A clock up to five minutes ahead is taken as now.

## Consequences

- An agent has to find the right items first, by searching names and aliases. The API does not guess from a name.
- The two days and the 20% are first guesses, in the code. They will be adjusted with real counts.
- The gap is the one known when the count was recorded. If something older is recorded later, it stays as it was.

## Ruled out

- Saving a count line by line: a lost connection would leave a half count that looks complete.
- Recording the lines that are right and returning the others: an agent could take it for a success.
