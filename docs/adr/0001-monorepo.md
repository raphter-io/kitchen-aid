# 0001 — Un seul repo pour tous les services

**Statut** : acceptée · 2026-12-23

## Contexte

L'appli compte deux services, un site et des contrats qu'ils partagent. Un changement de contrat touche souvent plusieurs d'entre eux à la fois.

## Décision

Tout vit dans un seul repo. Chaque service garde son propre dossier, ses dépendances et son image Docker. L'infrastructure de production reste dans un repo privé séparé.

## Conséquences

- Un contrat et ses utilisateurs changent dans la même PR, testés ensemble.
- Une seule CI et un seul jeu de conventions.
- Rien n'empêche techniquement un service d'importer le code d'un autre : c'est interdit, et la relecture doit y veiller tant qu'aucun contrôle automatique ne le fait.

## Écarté

Un repo par service : chaque changement de contrat demanderait plusieurs PR à synchroniser, trop lourd pour une petite équipe.
