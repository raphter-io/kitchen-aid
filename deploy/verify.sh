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
refused identity_app "$IDENTITY_APP_DB_PASSWORD" catalog
refused catalog_app "$CATALOG_APP_DB_PASSWORD" identity
echo "ok: no service reaches the other's database"

if db identity_app "$IDENTITY_APP_DB_PASSWORD" identity 'create table intruder ()' >/dev/null 2>&1; then
  fail "a running service can change its schema"
fi
echo "ok: a running service cannot change its schema"

code=$(curl -s -o /dev/null -w '%{http_code}' -u "$RABBITMQ_USER:$RABBITMQ_PASSWORD" \
  "http://127.0.0.1:${RABBITMQ_CONSOLE_PORT:-15672}/api/overview")
[ "$code" = 200 ] || fail "RabbitMQ console: $code"
echo "ok: the RabbitMQ console answers"

gateway="http://127.0.0.1:${GATEWAY_PORT:-8080}"
status() { curl -s -o /dev/null -w '%{http_code}' "$gateway$1"; }
for service in identity catalog; do
  for route in health ready; do
    code=$(status "/api/$service/$route")
    [ "$code" = 200 ] || fail "$service/$route through the gateway: $code"
  done
done
echo "ok: both services answer through the gateway"

curl -si "$gateway/connexion" | grep -qi "^content-security-policy: .*'nonce-" ||
  fail "the site does not answer, or without its security headers"
echo "ok: the site answers with its security headers"

for path in /health /api /api/unknown/health; do
  code=$(status "$path")
  [ "$code" = 404 ] || fail "$path: $code instead of 404"
done
echo "ok: the gateway exposes nothing else"

event=$(docker compose exec -T catalog node dist/ping.js)
tries=0
until [ "$(db identity "$IDENTITY_DB_PASSWORD" identity \
  "select count(*) from processed_events where event_id = '$event'")" = 1 ]; do
  tries=$((tries + 1))
  [ "$tries" -lt 15 ] || fail "event $event never reached identity"
  sleep 1
done
echo "ok: an event went from catalog to identity"

email="verify-$(date +%s)@example.com"
password="verify $(date +%s) password"
printf '%s' "$password" | docker compose exec -T identity \
  node dist/create-owner.js "$email" "$email" "Verify" >/dev/null || fail "the first account was not created"
sign_in() { # sign_in <password>: prints the answer with its headers
  curl -si -H 'content-type: application/json' \
    -d "{\"email\":\"$email\",\"password\":\"$1\"}" "$gateway/api/identity/v1/sessions"
}
answer=$(sign_in "$password")
cookie=$(printf '%s' "$answer" | grep -io '__Host-session=[^;]*') ||
  fail "sign-in (wait a minute if you just ran this script): $(printf '%s' "$answer" | head -1)"
me() { curl -s -o /dev/null -w '%{http_code}' -H "cookie: $cookie" "$gateway/api/identity/v1/me"; }
[ "$(me)" = 200 ] || fail "the session does not work"
echo "ok: signing in works"

tries=0
until [ "$(db catalog "$CATALOG_DB_PASSWORD" catalog \
  "select count(*) from user_replicas u join categories c using (establishment_id) where u.display_name = '$email'")" = 10 ]; do
  tries=$((tries + 1))
  [ "$tries" -lt 30 ] || fail "the catalog did not receive the new establishment"
  sleep 1
done
echo "ok: the catalog knows the new establishment and its chef"

# post <path under /api/identity> [body]: sends a request with the session, prints the answer
post() {
  curl -s -X POST -H "cookie: $cookie" -H 'content-type: application/json' \
    -d "${2:-{\}}" "$gateway/api/identity$1"
}
field() { sed -n "s/.*\"$1\":\"\([^\"]*\)\".*/\1/p"; } # field <name>: reads it from JSON
# The establishment is the first of the list in the answer to the sign-in.
establishment=/v1/establishments/$(printf '%s' "$answer" | sed -n 's/.*"establishments":\[{"id":"\([^"]*\)".*/\1/p')

post "$establishment/access-tokens" | grep -q two_factor_setup_required ||
  fail "a chef can work without two-factor authentication"
secret=$(post /v1/me/two-factor "{\"password\":\"$password\"}" | field secret)
code=$(docker compose exec -T identity node --input-type=module -e '
  import { authenticatorCode } from "/app/dist/auth/totp.js";
  console.log(authenticatorCode(process.argv[1]));' "$secret")
post /v1/me/two-factor/confirmation "{\"code\":\"$code\"}" | grep -q recoveryCodes ||
  fail "two-factor authentication cannot be turned on"
echo "ok: a chef has to turn two-factor authentication on"

agent=$(post "$establishment/agent-tokens" '{"agentName":"Verify","permissions":["stock.view"]}' | field token)
access=$(curl -s -X POST -H "authorization: Bearer $agent" \
  "$gateway/api/identity/v1/agent/access-tokens" | field accessToken)
catalog() { curl -s -H "authorization: Bearer $1" "$gateway/api/catalog/v1/access"; }
catalog "$access" | grep -q '"permissions":\["stock.view"\]' || fail "the catalog refuses an agent"
catalog "$agent" | grep -q invalid_access_token || fail "the catalog accepts anything as a token"
docker compose pause identity 2>/dev/null
alone=$(catalog "$access")
docker compose unpause identity 2>/dev/null
case $alone in *'"actor":"agent"'*) ;; *) fail "the catalog needs identity to check a token" ;; esac
echo "ok: the catalog checks tokens on its own"

chef=$(post "$establishment/access-tokens" | field accessToken)
add_item() { # add_item <token> <idempotency key>
  curl -s -X POST -H "authorization: Bearer $1" -H "idempotency-key: $2" \
    -H 'content-type: application/json' -d '{"name":"Beurre doux","kind":"purchased","baseUnit":"g"}' \
    "$gateway/api/catalog/v1/items"
}
item=$(add_item "$chef" verify-item-1 | field id)
[ -n "$item" ] || fail "the chef cannot add an item"
[ "$(add_item "$chef" verify-item-1 | field id)" = "$item" ] || fail "a repeated request adds a second item"
add_item "$agent" verify-item-2 | grep -q invalid_access_token || fail "an agent token opens the catalog"
add_item "$access" verify-item-2 | grep -q forbidden || fail "an agent can do more than it was allowed"
curl -s -H "authorization: Bearer $access" "$gateway/api/catalog/v1/items?search=BEURRE" | grep -q "$item" ||
  fail "an agent cannot find the item"
echo "ok: the chef adds an item, an agent only reads it"

curl -s -X DELETE -H "cookie: $cookie" "$gateway/api/identity/v1/sessions/current"
[ "$(me)" = 401 ] || fail "the session still works after signing out"
echo "ok: signing out works"

tries=0
until sign_in "wrong" | head -1 | grep -q 429; do
  tries=$((tries + 1))
  [ "$tries" -lt 20 ] || fail "the gateway does not limit sign-in attempts"
done
echo "ok: the gateway stops a burst of sign-in attempts"
