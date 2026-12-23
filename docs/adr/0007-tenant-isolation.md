# 0007: Establishments isolated by the database

**Status**: accepted, 2026-12-23

## Context

Several restaurants share the same tables. One forgotten filter in a query would show a restaurant's data to another.

## Decision

- Every table that belongs to an establishment has an `establishment_id`, and PostgreSQL filters its rows itself (row-level security).
- The service states on whose behalf it acts at the start of each transaction, with `withScope`. Without that, it sees nothing.
- **Two accounts per service**: the owner applies migrations; the running service uses `<service>_app`, which cannot change tables or turn the filtering off.
- Links between tables include the establishment, so a member cannot be given another restaurant's role.
- The security log can be added to but not changed or erased by the service.

## Consequences

- A bug in the code shows too little rather than too much.
- Every new table needs its policy. A test lists the tables with an `establishment_id` and fails if one is not covered.
- Lookups made before knowing who is asking, such as sign-in, will go through dedicated database functions.
- The database superuser bypasses the filtering and must never be used by a service.

## Ruled out

- Filtering in the code only: a single oversight is enough for a leak.
- One database per restaurant: stronger isolation, but every migration and backup would be multiplied by the number of customers.
