# 0004 — Outils de contrôle du code

**Statut** : acceptée · 2026-12-23

## Contexte

Chaque PR doit être vérifiée de la même façon sur un poste et en CI, avec le moins d'outils possible à régler.

## Décision

- **Biome** pour le lint et le format : un seul outil, un seul fichier de réglages.
- **TypeScript 6**, en mode strict. NestJS 12 utilise cette version ; passer à TypeScript 7 attendra qu'il la prenne en charge.
- **Vitest** pour les tests.
- **gitleaks** sur tout l'historique : dans un repo public, un secret effacé dans un commit suivant reste lisible.
- Les actions GitHub sont fixées par empreinte de commit, pas par numéro de version, qu'un tiers pourrait déplacer.

## Conséquences

- `pnpm check` lance en local les mêmes contrôles de code que la CI.
- Les mises à jour d'outils passent par une PR.

## Écarté

ESLint avec Prettier : plus de règles disponibles, mais deux outils à accorder. À reconsidérer si une règle manque vraiment.
