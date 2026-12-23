# 0012: The site

**Status**: accepted, 2026-12-23

## Context

The site is used on a phone, in a kitchen, sometimes with a poor network. It must not have more rights than any other caller of the API.

## Decision

- **The browser calls the API directly**, through the gateway. The Next.js server only sends the pages: it holds no secret, no session and no data.
- **The session is a cookie that scripts cannot read.** The five-minute access token stays in memory and is renewed when needed: nothing worth stealing is stored in the browser.
- **The types come from the contracts.** They are generated and committed, and the CI fails if they no longer match.
- **The site hides what a person may not do**, from the permissions the API gives. This is for comfort: the API checks every action.
- **Only the site's own scripts can run**, through a content security policy with a value that changes on each response. Fonts are served by the site: no request goes to a third party.
- **One browser test goes through the whole site on the real stack**, in phone format. Finer cases stay in the tests of the services.
- **One style sheet, no component library.** Color belongs to storage zones: blue for chilled, lilac for frozen, yellow for dry, always with the name next to it.

## Consequences

- Pages show up empty, then load their data. Nothing works offline: that will be decided with stock counts.
- Pages are rendered for each request because of the security policy. They are light, and hold no data.
- The site can be installed on the home screen of a phone.

## Ruled out

- A server in between that calls the API for the browser: one more place where sessions and rights could go wrong, for no gain here.
- Keeping the access token in the browser's storage: any injected script could take it.
