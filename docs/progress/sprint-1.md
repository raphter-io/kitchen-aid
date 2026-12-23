# Sprint 1: foundations, sign-in and catalog

| PR    | Contents                                                            | Status      |
| ----- | ------------------------------------------------------------------- | ----------- |
| PR-01 | Repo and conventions                                                | Merged      |
| PR-02 | CI and branch protection                                            | Merged      |
| PR-03 | Local Docker Compose stack                                          | Merged      |
| PR-04 | Walking skeleton: two services behind Traefik, one end-to-end event | Merged      |
| PR-05 | Identity: schema                                                    | Merged      |
| PR-06 | Identity: sign-in                                                   | Merged      |
| PR-07 | Identity: two-factor authentication and tokens                      | Merged      |
| PR-08 | Catalog: schema                                                     | Merged      |
| PR-09 | Catalog: items and zones API                                        | Merged      |
| PR-10 | Site: foundations                                                   | Merged      |
| PR-11 | Demo and progress report                                            | In progress |

## What works

A chef signs in on a phone with two-factor authentication, describes storage zones and items, and finds an item by any of its names. The API does the same for an agent, limited to the permissions it was given. Every action goes through the same checks.

The CI goes through all of it on the real stack: 65 unit tests, 143 integration tests, one browser test and the checks in `deploy/verify.sh`.

## What is missing

- **No online environment yet.** The app only runs on a machine with Docker, until the server is ready.
- **Only one role, "Chef".** The API cannot create others yet.
- **No screen** to invite people, give agents access, or manage categories.
- **Never tried** on a real phone, in Safari, or with a real authenticator app.
- **Before going online**: the gateway must be told which proxy it can trust, or everyone shares the same sign-in limit. Used idempotency keys and sent events must be purged.
- **Provisional**: the list of units and the starting categories, until the owner confirms them.
