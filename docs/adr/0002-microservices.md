# 0002 — Deux services, chacun avec sa base

**Statut** : acceptée · 2026-12-23

## Contexte

L'appli est publique : les comptes et les droits demandent une protection plus stricte que le catalogue. Elle doit aussi pouvoir tourner dans un cluster Kubernetes.

## Décision

- `identity` gère les comptes, les droits et signe les jetons.
- `catalog` gère les articles, les zones et le stock.
- Chaque service a sa propre base PostgreSQL. Ils échangent des événements par RabbitMQ.
- Traefik est la seule porte d'entrée.

## Conséquences

- Une faille du catalogue ne donne pas accès aux mots de passe.
- Le catalogue vérifie seul les jetons et continue si l'identité est arrêtée.
- Les données copiées d'un service à l'autre arrivent avec un léger retard.
- Il y a plus de pièces à faire tourner et à tester qu'avec une appli unique.

## Écarté

Une appli unique avec une seule base : plus simple au départ, mais sans cette séparation entre les comptes et le reste.
