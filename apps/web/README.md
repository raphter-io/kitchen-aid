# Web site

Next.js site, in French, designed for phones first. It calls the API through the gateway and holds no business rules. The choices are in [ADR 0012](../../docs/adr/0012-web-site.md).

| Folder            | Contents                                                                                                          |
| ----------------- | ----------------------------------------------------------------------------------------------------------------- |
| `src/app`         | Pages, and the style sheet                                                                                        |
| `src/components`  | Shared parts. `kitchen.tsx` holds who is signed in and their rights                                               |
| `src/lib`         | API calls, messages, quantities                                                                                   |
| `public/pictures` | Pictures from [Fluent Emoji](https://github.com/microsoft/fluentui-emoji), MIT license. `chilled` was turned blue |
| `e2e`             | Browser test on the whole stack                                                                                   |

With the [local stack](../../deploy) running, http://localhost:8080 serves the built site. To work on it:

```sh
pnpm --filter @app/web dev        # http://localhost:3000, with the API of the local stack
pnpm --filter @app/web test:e2e   # against http://localhost:8080
pnpm --filter @app/web api-types  # after a change in packages/contracts
```
