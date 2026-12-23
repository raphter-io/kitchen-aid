# 0008: Sign-in and sessions

**Status**: accepted, 2026-12-23

## Context

The app is open to the Internet, so signing in is its only door. It also has to stay quick during service, on a shared kitchen phone or tablet.

## Decision

- **Passwords** are hashed with Argon2id, using the version built into Node.js. They need at least 12 characters, with no rule about symbols.
- **Sessions are stored in the database**, for 30 days, as the hash of a random token. The browser keeps the token in a cookie that scripts cannot read and other sites cannot send.
- **After 5 failures in a row** an account is blocked for 1 minute, then 2, 4, 8 and at most 15. The attempt is counted before the password is checked, so attempts sent in parallel do not get through.
- **The gateway limits each address** to 10 sign-ins at once, then one every 6 seconds.
- **The answer is the same** for an unknown address, a wrong password and a blocked account.
- **Every route needs a session by default.** A public route has to say so.

## Consequences

- Signing out, or disabling an account, takes effect on the next request.
- Someone who knows an email address can block its owner for up to 15 minutes at a time. Sessions already open keep working, so a chef in the middle of service is not affected.
- Behind a tunnel or another proxy, the gateway sees a single address for everyone. It must be told which proxy to trust before going live, or the limit would apply to all customers together.

## Ruled out

- Signed tokens (JWT) as browser sessions: they cannot be cancelled before they expire. They will be used between services, with a short life.
- A permanent block after too many failures: it would let anyone lock a chef out for good.
