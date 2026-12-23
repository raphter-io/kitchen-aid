# 0010: Items, units and categories

**Status**: accepted, 2026-12-23. Units and categories are provisional until the repo owner confirms them.

## Context

The same product is named and packed differently by the kitchen, by each supplier and by each invoice. The stock can only be computed if all of it converts to one unit.

## Decision

- **Everything is an item**, bought or made, in one table. Each item has one base unit, in which all its quantities are kept, as exact decimals.
- **Units are a fixed list** shared by everyone: g, kg, ml, cl, l, piece and portion. A box, a tray or a bunch is a packaging of an item, with its quantity in the base unit.
- **Categories belong to each restaurant.** A new one receives a starter list that it can then rename, archive or extend.
- **Nothing that history points to is deleted**: items, zones, packagings and categories are archived. Their name becomes free again.
- **The catalog keeps copies** of establishments and people's names, received as events. Each event carries a version, so one that arrives late does not bring old data back.

## Consequences

- Adding a unit or changing the starter list takes a migration. Changing the starter list does not affect existing restaurants.
- A piece and a portion do not convert into each other, or into grams, unless the item says how much a piece weighs.
- A name can take a second to reach the catalog. Tables do not require the copy to exist, so nothing is refused in the meantime.

## Ruled out

- Units chosen by each restaurant: conversions, and later recipes shared between restaurants, would stop being reliable.
- A fixed list of categories: every kitchen sorts its products in its own way.
