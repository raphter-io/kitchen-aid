# Contributing

## Branches

| Branch             | Purpose                             | Who merges                      |
| ------------------ | ----------------------------------- | ------------------------------- |
| `main`             | Production                          | The repo owner, and nobody else |
| `dev`              | Integration                         | By PR, once CI is green         |
| `type/short-topic` | Work in progress, starts from `dev` | Merged into `dev` by PR         |

Never push directly to `dev` or `main`, and never rewrite their history.

Examples: `feat/sign-in`, `fix/cl-conversion`, `chore/ci`.

## Commits

[Conventional Commits](https://www.conventionalcommits.org/) format, in the imperative:

```
type(scope): short description
```

- **Types**: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `build`, `ci`, `chore`.
- **Scopes**: `identity`, `catalog`, `web`, `contracts`, `shared`, `deploy`. No scope for a repo-wide change.
- Mark a breaking contract change (API or event) with `!` and a `BREAKING CHANGE:` footer.

Example: `feat(catalog): archive an item`

## Pull requests

- A PR covers one topic and can be merged on its own.
- Its title follows the commit format.
- A feature comes with its tests; a fix comes with the test that failed before it.
- Never disable a test to get CI to pass.

## Language and naming

- Everything in the repo is in English: code, comments, documentation, commits, branches, issues and PRs.
- The one exception is text shown to the app's users, which is in French.
- Tables and columns use `snake_case`.

## Secrets

The repo is public. No password, token, key, server address or real data goes in it. Secrets are passed as environment variables, and only `.env.example` files without real values are committed.

## Architecture decisions

A choice that is costly to undo gets a record in [`docs/adr`](docs/adr), in the same PR as the change.
