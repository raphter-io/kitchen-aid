# Branch protection

Rules to import under **Settings → Rules → Rulesets → New ruleset → Import a ruleset**. GitHub does not read these files on its own: after a change here, an administrator has to import them again.

| Branch | PR required | Green CI | Approval                           |
| ------ | ----------- | -------- | ---------------------------------- |
| `dev`  | Yes         | Yes      | No                                 |
| `main` | Yes         | Yes      | One, renewed after each new commit |

Neither branch can be deleted or have its history rewritten.
