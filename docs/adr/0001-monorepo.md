# 0001: One repo for all services

**Status**: accepted, 2026-12-23

## Context

The app has two services, a site and the contracts they share. A contract change often touches several of them at once.

## Decision

Everything lives in one repo. Each service keeps its own folder, dependencies and Docker image. Production infrastructure stays in a separate private repo.

## Consequences

- A contract and its users change in the same PR and are tested together.
- One CI and one set of conventions.
- Nothing technically stops a service from importing another's code. It is forbidden, and review has to catch it until an automatic check does.

## Ruled out

One repo per service: every contract change would need several PRs kept in sync, too heavy for a small team.
