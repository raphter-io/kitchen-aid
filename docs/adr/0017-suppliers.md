# 0017: Suppliers and the ways to order

**Status**: accepted, 2026-12-26

## Context

A kitchen orders from the same supplier in several ways: on its website, by e-mail to a sales representative, by phone to the office. The app, and later an agent, must know whom to reach and how.

## Decision

- **A supplier and its contacts are one sheet**, read and saved together. Changing a contact raises the version of the supplier, like a packaging does for an item.
- **The way to order is written where its address is**: a contact says whether they take orders by e-mail or by phone, and the supplier whether its website does. This replaces the separate table of channels of the first data model.
- **A way to order always has its address.** Orders by e-mail need an e-mail address, by phone a number, online a website.
- **Contacts are erased, not archived.** They are people, and no history points to them. The supplier itself is archived, since prices and orders will.
- **Two permissions**: `supplier.view` and `supplier.manage`. The roles that can change items receive both. Agents receive neither until the chef says so.
- **Website passwords are not here.** They will have their own table, encrypted, and will never be shown again.

## Consequences

- The list of contacts is sent whole: a contact that is left out is erased.
- An order will have to keep a copy of whom it was sent to.
- No event is published yet, since no other service needs suppliers.

## Ruled out

- A table of channels pointing to contacts: the same address in two places, and a channel left pointing to someone who is gone.
- A single contact on the supplier: the person who takes orders is rarely the one who handles invoices.
