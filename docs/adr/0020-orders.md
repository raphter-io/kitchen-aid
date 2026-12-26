# 0020: Orders

**Status**: accepted, 2026-12-26

## Context

The chef orders from several suppliers, each with its own packagings, minimums and ways to order. The app and its agents should prepare that work without ever buying on their own.

## Decision

- **What to order is computed, not stored.** For every item under its alert level, `order-needs` gives the line that brings it back to its target. An order is only created once someone keeps those lines.
- **What is in a draft or on its way counts as stock.** Asking again never orders twice.
- **The supplier is the one of the preferred product, otherwise the cheapest by base unit.** Asking for one supplier gives everything that runs low and that they sell.
- **The packaging is the first of the product's sheet that can be ordered**, so the chef decides by sorting the list. The quantity is rounded up to the supplier's multiples and minimum.
- **A draft follows the supplier's sheet, a sent order is frozen**: labels, quantities and prices stay those of the day it was sent.
- **Only a person can send an order, or cancel one that was sent.** An agent is refused whatever its permissions. This is checked by the server on the kind of access, not on a setting someone could change by mistake.
- **The app does not send anything.** It keeps that a person did, when, and how: website, e-mail or phone.
- **Two permissions**: `order.prepare` and `order.send`. Prices in orders still need `supplier.view`.

## Consequences

- An order that never arrives has to be cancelled, or its items are never suggested again.
- A quantity that does not respect the supplier's multiples is accepted when typed by hand: suppliers make exceptions.
- An item without an alert level is never suggested.

## Ruled out

- Creating the drafts automatically each night: orders nobody asked for would hide real needs.
- Always the packaging with the least surplus: it would always choose the smallest and most expensive one.
- Sending e-mails from the app: it needs the chef's approval each time and a mailbox, for a message that one tap already prepares.
