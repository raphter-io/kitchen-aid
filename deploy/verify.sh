#!/bin/sh
# Checks that the running stack follows its rules. Stops at the first error.
set -eu
cd "$(dirname "$0")"
. ./.env

db() { # db <account> <password> <database> <query>
  docker compose exec -T -e PGPASSWORD="$2" postgres \
    psql -h 127.0.0.1 -U "$1" -d "$3" -v ON_ERROR_STOP=1 -tAc "$4"
}
fail() { echo "FAILED: $1" >&2; exit 1; }

[ "$(db identity "$IDENTITY_DB_PASSWORD" identity 'select current_database()')" = identity ] ||
  fail "identity cannot reach its own database"
[ "$(db catalog "$CATALOG_DB_PASSWORD" catalog 'select current_database()')" = catalog ] ||
  fail "catalog cannot reach its own database"
echo "ok: each service reaches its own database"

refused() { # refused <account> <password> <other service's database>
  if out=$(db "$1" "$2" "$3" 'select 1' 2>&1); then fail "$1 can read the $3 database"; fi
  case $out in *"permission denied for database"*) ;; *) fail "unexpected refusal: $out" ;; esac
}
refused identity "$IDENTITY_DB_PASSWORD" catalog
refused catalog "$CATALOG_DB_PASSWORD" identity
echo "ok: no service reaches the other's database"

code=$(curl -s -o /dev/null -w '%{http_code}' -u "$RABBITMQ_USER:$RABBITMQ_PASSWORD" \
  "http://127.0.0.1:${RABBITMQ_CONSOLE_PORT:-15672}/api/overview")
[ "$code" = 200 ] || fail "RabbitMQ console: $code"
echo "ok: the RabbitMQ console answers"

code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${GATEWAY_PORT:-8080}/")
[ "$code" = 404 ] || fail "gateway: $code instead of 404"
echo "ok: the gateway answers and exposes no route"
