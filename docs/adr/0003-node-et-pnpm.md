# 0003 — Node.js 26 et pnpm

**Statut** : acceptée · 2026-12-23

## Contexte

Les services et le site sont en TypeScript. Il faut une version de Node.js maintenue longtemps et un outil qui gère plusieurs paquets dans un même repo.

## Décision

- **Node.js 26**, version LTS active, maintenue jusqu'en avril 2029.
- **pnpm** avec ses espaces de travail (_workspaces_). Sa version est fixée dans `package.json`.

## Conséquences

- Un paquet ne peut utiliser que les dépendances qu'il déclare, ce qui évite les pannes au moment de construire son image.
- Les paquets internes se référencent par `workspace:*`, sans publication.

## Écarté

- npm : ses espaces de travail laissent passer les dépendances non déclarées.
- Nx et Turborepo : utiles quand la CI devient lente, prématurés avec quatre ou cinq paquets.
