# Appli cuisine

Appli de gestion de cuisine pensée pour le chef, qui la garde d'un restaurant à l'autre : articles, zones de stockage, stock et inventaires. Les écrans et les agents IA passent par la même API, avec les mêmes contrôles de droits.

> **État** : le repo contient sa structure et ses conventions. Aucun service ne tourne encore.

## Organisation

| Dossier                                    | Contenu                                                                  |
| ------------------------------------------ | ------------------------------------------------------------------------ |
| [`services/identity`](services/identity)   | Comptes, connexion, double authentification, rôles, droits, jetons       |
| [`services/catalog`](services/catalog)     | Articles, zones de stockage, conditionnements, puis stock et inventaires |
| [`apps/web`](apps/web)                     | Site Next.js, pensé d'abord pour le téléphone                            |
| [`packages/contracts`](packages/contracts) | Contrats partagés : API (OpenAPI) et événements                          |
| [`packages/shared`](packages/shared)       | Petits outils techniques communs, sans règle métier                      |
| [`deploy`](deploy)                         | Pile locale Docker Compose                                               |
| [`docs/adr`](docs/adr)                     | Décisions d'architecture et leurs raisons                                |
| [`docs/suivi`](docs/suivi)                 | Avancement des sprints                                                   |

## Démarrer

Il faut Node.js (version dans [`.nvmrc`](.nvmrc)) et pnpm (version dans [`package.json`](package.json)).

```sh
pnpm install
pnpm check   # lint, types et tests, comme en CI
pnpm format  # corrige le format
```

Pour lancer la pile locale (Traefik, PostgreSQL, RabbitMQ), voir [`deploy`](deploy).

## Contribuer

Les règles de branches, de commits et de PR sont dans [CONTRIBUTING.md](CONTRIBUTING.md). Les agents lisent aussi [CLAUDE.md](CLAUDE.md).

## Droits

Le code est public mais n'est pas sous licence libre : tous droits réservés.
