# 0009: Two-factor authentication and access tokens

**Status**: accepted, 2026-12-23

## Context

A stolen chef password would open everything, including other people's rights. The other services also need to know who is asking, without reading the identity database. Agents need access that is limited and easy to withdraw.

## Decision

- **A second factor is required from anyone who can manage accounts or roles.** Without it they can sign in, but get no access to the establishment. It uses the codes of any authenticator app. Ten recovery codes replace a lost phone.
- **The other services receive a signed access token**, valid for 5 minutes, that holds the person or agent, one establishment and the permissions. They check it with identity's public keys (Ed25519), kept in memory.
- **An agent has its own token**, stored as a hash, that it exchanges for access tokens. It never gets more than the person who created it, nor the right to manage accounts and roles.
- **Invitations are single-use links**, valid for 7 days and tied to an email address. The same rule applies: nobody can give a role that can do more than they can. The link carries its token after the `#`, which browsers never send to a server.

## Consequences

- Removing a right, a person or an agent takes up to 5 minutes to reach the other services. Signing out of identity is immediate.
- The catalog keeps answering while identity is down, for as long as the access tokens last.
- The app sends no email: the person who invites passes the link on.
- Losing both the phone and the recovery codes locks the account. Unlocking it takes someone with access to the database, on purpose.
- Changing `TOKEN_SIGNING_SECRET` only ends current access tokens. Changing `TWO_FACTOR_SECRET` makes the stored second factors unreadable.

## Ruled out

- Asking identity about every request: each service would stop with it.
- Codes by SMS: they can be intercepted, and cost money.
- One permanent token for the browser and the services: it could not be withdrawn.
