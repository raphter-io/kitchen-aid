# Sprint 3: suppliers, prices and orders

**Status**: built, 2026-12-26. The first real order, by the owner, is still to come.

**Goal**: the app knows who sells what and at what price, prepares the order from what runs low, and puts the delivery in stock at the right cost.

Steps are numbered by sprint from now on: GitHub's own numbers no longer match the plan.

| Step | Contents                                                                                               | Done when                                                                      |
| ---- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| 3.1  | Suppliers API: name, website, contacts, ways to order, delivery days                                   | A supplier with two contacts can be added, changed, archived                   |
| 3.2  | Supplier screens                                                                                       | The chef adds a supplier and calls them in one tap                             |
| 3.3  | Supplier products and prices API: what each one sells, in which packagings, with the history of prices | The soy sauce example of the data model gives the right price per liter        |
| 3.4  | Prices on screen: who sells an item, compared in the same unit, and what went up                       | The cheapest supplier of an item shows at a glance                             |
| 3.5  | Cost of the stock: each delivery keeps the price paid, and the stock has a value                       | Changing a price does not change the past                                      |
| 3.6  | Orders API: a draft per supplier from what runs low, rounded to whole packagings                       | 10 L of soy sauce become 3 boxes of 6 at one supplier, 10 bottles at the other |
| 3.7  | Order screens: adjust the draft, then copy it for the website, an e-mail, a text message or a call     | The chef goes from "runs low" to an order that is ready to send                |
| 3.8  | Deliveries: check what arrived against the order, then put it in stock                                 | A missing box is noted, and only what arrived enters the stock                 |
| 3.10 | Agent guide for suppliers and orders, demo and report                                                  | An agent prepares an order that the chef approves                              |

Moved out of the sprint: 3.9, supplier passwords. Every site signs in its own way, so the app would hold passwords that nothing uses. It comes back with a first real supplier site to aim at, provisionally, until the owner decides otherwise.

Not in this sprint: reading invoices from a photo, allergens, sending orders without the chef's approval.

## What works

From what runs low, the app prepares an order for each supplier, in their packagings. The chef adjusts it, sends it on the website, by e-mail, by text message or by phone, then checks the delivery against it. Only what arrived enters the stock, at the price of the invoice. Every item shows who sells it cheapest, and the stock has a value.

An agent does the same through the API when the chef allows it, except sending: the server refuses that to every agent. The guide at `/agent-guide.md` tells it how, and the browser test goes through an order prepared by an agent and sent by the chef.

## What is missing

- **Never tried in a real kitchen**, nor on a real phone, and the migrations were not rehearsed on a copy of the online data.
- **A supplier's product that was not ordered** is recorded on the item, outside the order.
- **An order cannot go back to draft** once marked as sent: it is cancelled and prepared again.
- **Losses are not added up in euros** yet, although each movement keeps its cost.
- **An agent that already has an access** keeps its rights: a new access is needed to let it prepare orders.

## Then, sprint 4: recipes

The chef builds a recipe from the items, then says "bolognese, 20 portions". The ingredients leave the stock on their own, with a warning if some are missing, and what was made can enter the stock in turn. Costs and margins follow from the prices of this sprint.

## Rules to keep

- Everything converts to the item's base unit. Recipes and stock never depend on the supplier.
- A price belongs to a supplier's packaging and has a start date. It is never overwritten.
- The app prepares an order, the chef sends it.

## Questions for the owner

1. Which price gives the value of the stock: the last one paid, the average, or the preferred supplier's? The last one paid until told otherwise.
2. Are the units and the starting categories right?
3. At what time does a service day end? 4 a.m. unless told otherwise.
