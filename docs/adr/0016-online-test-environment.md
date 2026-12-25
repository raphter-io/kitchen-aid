# 0016: Online test environment

**Status**: accepted, 2026-12-25

## Context

The owner has to try the app on a phone after each change. The available server is small and shared with other things.

## Decision

- **CI publishes, the server fetches.** Each merge into `dev` that passes CI publishes one image per service, named after its commit. The server looks for it every 5 minutes. GitHub holds no key to the server, and the server opens no port for it.
- **The same Compose file as on a workstation**, plus a short file with what differs online: published images, no port for the databases, restarts, limits on memory and logs.
- **A tunnel provides HTTPS and the public address.** The gateway only listens on the machine itself.
- **The app has its own user and its own rootless Docker**: it has no right over the rest of the machine, and the rest cannot read its data.
- **A version that does not start gives way to the previous one**, and is not tried again.
- **Passwords are generated on the server** and never leave it.

## Consequences

- Whoever can merge into `dev` decides what runs there. It is a protected branch.
- Migrations only go forward: the previous version has to work with the new schema, or the database has to be restored from the nightly copy.
- The copies stay on the same machine. This is enough for tests, not for a kitchen that depends on the app.
- The client's address comes from a header of the tunnel. Reaching the gateway any other way would let people make it up, hence the port that is only open locally.

## Ruled out

- Deploying from GitHub over SSH: a key that opens the server would sit in a public repository's settings.
- Building on the server: compiling the site takes more memory than there is to spare.
- Kubernetes: planned for production, too heavy for this machine.
