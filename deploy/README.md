# Déploiement

Pile locale : Traefik, PostgreSQL et RabbitMQ.

```sh
cp deploy/.env.example deploy/.env
docker compose -f deploy/compose.yaml up --wait
deploy/verifier.sh
```

| Pièce            | Adresse                | Rôle                                              |
| ---------------- | ---------------------- | ------------------------------------------------- |
| Traefik          | http://localhost:8080  | Seule porte d'entrée de l'appli                   |
| PostgreSQL       | `localhost:5432`       | Bases `identity` et `catalog`, un compte par base |
| RabbitMQ         | `localhost:5672`       | Événements entre services                         |
| Console RabbitMQ | http://localhost:15672 | Voir passer les événements                        |

Les ports ne sont ouverts que sur ta machine. S'ils sont déjà pris, change-les dans `deploy/.env`.

Les bases ne sont créées qu'au premier démarrage. Pour repartir de zéro, **en effaçant les données locales** :

```sh
docker compose -f deploy/compose.yaml down --volumes
```

L'infrastructure de production vit dans un repo privé.
