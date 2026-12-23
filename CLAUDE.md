# Consignes pour les agents

Lis [README.md](README.md) pour l'organisation et suis [CONTRIBUTING.md](CONTRIBUTING.md). Ce fichier n'ajoute que ce qu'un agent risque de manquer.

## Limites

- Ne fusionne jamais dans `main` : seul le propriétaire du repo le fait.
- Travaille sous le compte GitHub de l'agent, jamais sous celui d'une personne. Vérifie avec `gh api user` avant le premier commit.
- Le repo est public : n'écris ni secret, ni nom de serveur, ni information personnelle, y compris dans les PR et les commits.

## Règles métier à respecter partout

- Le stock ne s'écrit jamais : il se calcule (dernier comptage + mouvements depuis).
- Un article absent d'un comptage n'est pas modifié. Pour dire qu'il n'y en a plus, on le compte à zéro.
- Les droits se vérifient côté serveur à chaque action. Masquer un bouton ne suffit pas.
- Un service ne lit jamais la base d'un autre : il passe par l'API ou par un événement.

## Méthode

- Le contrat (`packages/contracts`) change avant le code qui l'utilise.
- Lance les tests concernés avant d'ouvrir une PR, et dis dans la PR ce qui a été vérifié et ce qui ne l'a pas été.
- Explique les choix d'architecture dans la PR, et dans une fiche ADR s'ils sont coûteux à défaire.
