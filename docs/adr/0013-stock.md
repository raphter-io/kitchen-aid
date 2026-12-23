# 0013: How the stock is computed

**Status**: accepted, 2026-12-23

## Context

The stock comes from people and agents who count part of the kitchen, forget things and record them late. The figure has to stay explainable, and one partial count must not break the rest.

## Decision

- **The stock is never written.** A database function, `stock_at`, computes it at any time: last count, plus movements since.
- **What matters is when it happened**, not when it was recorded. A receipt from 9 a.m. recorded after the 10 a.m. count changes nothing: it was already on the shelf.
- **The stock is computed per item and zone**, then added up. What nobody located has an empty zone.
- **A count of a zone also settles its sub-zones and the empty zone.** A count without a zone settles the whole kitchen. The sub-zones are kept with the count, so moving a zone later does not rewrite the past.
- **Counts and movements are never changed or deleted**: the service has no right to. A mistake is fixed by a new count, or by a movement that cancels the first at the same time.
- **A count will also write its differences as `adjustment` movements**, dated at the time of the count. They explain the gap but do not enter the computation, since only what comes after a count does.
- **The service day is set by the database**, from the time zone and the changeover time of the restaurant.

## Consequences

- If an item is kept in two zones and only one is counted, the other keeps its computed stock. The app will have to point it out.
- The stock can be negative, when something is used before its receipt is recorded. This is shown, not refused.
- An adjustment written before a late movement is recorded no longer matches the gap exactly. The stock itself stays right.
- Everything is read again at each computation. After two busy years (300 items, 110,000 count lines, 90,000 movements), one item takes 10 ms and the whole kitchen 1.2 s. Before that is felt, older history can be summed up in a table without changing the rule.

## Ruled out

- Adding up all movements, adjustments included: simpler, but wrong as soon as something is recorded late.
- A stock column kept up to date: fast, but nothing says why it is wrong when it is.
- One stock per item without zones: counting the second freezer would erase the first.
