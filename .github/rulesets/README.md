# Protection des branches

Règles à importer dans **Settings → Rules → Rulesets → New ruleset → Import a ruleset**. GitHub ne lit pas ces fichiers tout seul : après une modification ici, un administrateur doit les réimporter.

| Branche | PR obligatoire | CI verte | Approbation                                 |
| ------- | -------------- | -------- | ------------------------------------------- |
| `dev`   | Oui            | Oui      | Non                                         |
| `main`  | Oui            | Oui      | Une, renouvelée après chaque nouveau commit |

Sur les deux branches, ni suppression ni réécriture de l'historique.
