# 0004: Code checks

**Status**: accepted, 2026-12-23

## Context

Every PR must be checked the same way on a workstation and in CI, with as few tools to configure as possible.

## Decision

- **Biome** for linting and formatting: one tool, one configuration file.
- **TypeScript 6**, in strict mode. NestJS 12 uses this version; moving to TypeScript 7 waits until it supports it.
- **Vitest** for tests.
- **gitleaks** over the whole history: in a public repo, a secret removed in a later commit can still be read.
- GitHub actions are pinned by commit hash, not by version tag, which a third party could move.

## Consequences

- `pnpm check` runs the same code checks locally as CI.
- Tool upgrades go through a PR.

## Ruled out

ESLint with Prettier: more rules available, but two tools to keep in line. Worth reconsidering if a rule is really missing.
