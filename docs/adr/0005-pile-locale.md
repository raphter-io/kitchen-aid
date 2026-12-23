# 0005 — Pile locale

**Statut** : acceptée · 2026-12-23

## Contexte

Il faut faire tourner l'appli entière sur un poste et en CI, avec les mêmes règles d'isolation qu'en production.

## Décision

- **PostgreSQL 18**, un seul serveur avec une base et un compte par service. Aucun compte de service ne peut se connecter à la base de l'autre.
- **Traefik lit ses routes dans un fichier**, pas dans Docker.
- **Traefik et les données sont sur deux réseaux séparés** : la passerelle ne peut pas joindre PostgreSQL ni RabbitMQ.
- Les versions d'images sont fixées.

## Conséquences

- Un seul serveur PostgreSQL à faire tourner, mais une panne touche les deux services. La production pourra en utiliser deux sans changer le code.
- Ajouter un service demande une ligne de route explicite : rien n'est exposé par accident.

## Écarté

- Découverte automatique des services par Traefik : elle donne à la passerelle, exposée à Internet, l'accès à Docker, donc à toute la machine.
- PostgreSQL 19 : première version de sa série, sans correctif publié à ce jour.
