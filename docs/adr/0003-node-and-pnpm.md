# 0003: Node.js 26 and pnpm

**Status**: accepted, 2026-12-23

## Context

The services and the site are written in TypeScript. We need a Node.js version with long support and a tool that handles several packages in one repo.

## Decision

- **Node.js 26**, the active LTS release, supported until April 2029.
- **pnpm** with workspaces. Its version is pinned in `package.json`.

## Consequences

- A package can only use the dependencies it declares, which avoids failures when building its image.
- Internal packages reference each other with `workspace:*`, without publishing.

## Ruled out

- npm: its workspaces let undeclared dependencies through.
- Nx and Turborepo: useful once CI gets slow, premature with four or five packages.
