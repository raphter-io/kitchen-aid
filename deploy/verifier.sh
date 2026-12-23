#!/bin/sh
# Vérifie que la pile démarrée respecte ses règles. S'arrête à la première erreur.
set -eu
cd "$(dirname "$0")"
. ./.env

db() { # db <compte> <mot de passe> <base> <requête>
  docker compose exec -T -e PGPASSWORD="$2" postgres \
    psql -h 127.0.0.1 -U "$1" -d "$3" -v ON_ERROR_STOP=1 -tAc "$4"
}
fail() { echo "ÉCHEC : $1" >&2; exit 1; }

[ "$(db identity "$IDENTITY_DB_PASSWORD" identity 'select current_database()')" = identity ] ||
  fail "identity n'accède pas à sa base"
[ "$(db catalog "$CATALOG_DB_PASSWORD" catalog 'select current_database()')" = catalog ] ||
  fail "catalog n'accède pas à sa base"
echo "ok : chaque service accède à sa base"

refused() { # refused <compte> <mot de passe> <base de l'autre>
  if out=$(db "$1" "$2" "$3" 'select 1' 2>&1); then fail "$1 peut lire la base $3"; fi
  case $out in *"permission denied for database"*) ;; *) fail "refus inattendu : $out" ;; esac
}
refused identity "$IDENTITY_DB_PASSWORD" catalog
refused catalog "$CATALOG_DB_PASSWORD" identity
echo "ok : aucun service n'accède à la base de l'autre"

code=$(curl -s -o /dev/null -w '%{http_code}' -u "$RABBITMQ_USER:$RABBITMQ_PASSWORD" \
  "http://127.0.0.1:${RABBITMQ_CONSOLE_PORT:-15672}/api/overview")
[ "$code" = 200 ] || fail "console RabbitMQ : $code"
echo "ok : la console RabbitMQ répond"

code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${GATEWAY_PORT:-8080}/")
[ "$code" = 404 ] || fail "passerelle : $code au lieu de 404"
echo "ok : la passerelle répond et n'expose aucune route"
