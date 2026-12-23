# Instructions for agents

Read [README.md](README.md) for the layout and follow [CONTRIBUTING.md](CONTRIBUTING.md). This file only adds what an agent might miss.

## Limits

- Never merge into `main`: only the repo owner does.
- Write everything in English, even when the conversation is in another language. Only text shown to the app's users is in French.
- Work under the agent's own GitHub account, never a person's. Check with `gh api user` before the first commit.
- The repo is public: never write a secret, a server name or personal information, including in PRs and commits.

## Business rules that apply everywhere

- Stock is never written: it is computed (last count + movements since).
- An item missing from a count is left unchanged. To say there is none left, count it as zero.
- Permissions are checked on the server for every action. Hiding a button is not enough.
- A service never reads another service's database: it goes through the API or an event.

## Method

- The contract (`packages/contracts`) changes before the code that uses it.
- Run the relevant tests before opening a PR, and state in the PR what was checked and what was not.
- Explain architecture choices in the PR, and in an ADR when they are costly to undo.
