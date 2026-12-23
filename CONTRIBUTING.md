# Contribuer

## Branches

| Branche            | Rôle                            | Qui y fusionne                       |
| ------------------ | ------------------------------- | ------------------------------------ |
| `main`             | Production                      | Le propriétaire du repo, et lui seul |
| `dev`              | Intégration                     | Par PR, quand la CI est verte        |
| `type/sujet-court` | Travail en cours, part de `dev` | Fusionnée dans `dev` par PR          |

On ne pousse jamais directement sur `dev` ni sur `main`, et on n'y réécrit jamais l'historique.

Exemples : `feat/connexion`, `fix/conversion-cl`, `chore/ci`.

## Commits

Format [Conventional Commits](https://www.conventionalcommits.org/fr/), description en français, au présent :

```
type(portée): description courte
```

- **Types** : `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `build`, `ci`, `chore`.
- **Portées** : `identity`, `catalog`, `web`, `contracts`, `shared`, `deploy`. Sans portée si le changement est général.
- Une rupture de contrat (API ou événement) se signale par `!` et un pied `BREAKING CHANGE:`.

Exemple : `feat(catalog): archive un article`

## Pull requests

- Une PR traite un seul sujet et peut être fusionnée seule.
- Le titre suit le format des commits.
- Une fonctionnalité arrive avec ses tests ; une correction arrive avec le test qui échouait avant.
- On ne désactive pas un test pour faire passer la CI.

## Langue et nommage

- Interface et documentation : français.
- Code, tables, colonnes et codes : anglais. Tables et colonnes en `snake_case`.

## Secrets

Le repo est public. Aucun mot de passe, jeton, clé, adresse de serveur ni donnée réelle n'y entre. Les secrets passent par des variables d'environnement, et seuls des fichiers `.env.example` sans valeur réelle sont versionnés.

## Décisions d'architecture

Un choix coûteux à défaire donne lieu à une fiche dans [`docs/adr`](docs/adr), dans la même PR que le changement.
