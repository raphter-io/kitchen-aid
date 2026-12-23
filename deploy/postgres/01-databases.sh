#!/bin/sh
# One database and two accounts per service: the owner applies migrations, and the
# service runs as <name>_app, which row-level security always limits.
# Only runs when the volume is created.
set -eu

create_service_database() {
  psql -v ON_ERROR_STOP=1 -v name="$1" -v password="$2" -v app="$1_app" -v app_password="$3" --username postgres <<'SQL'
CREATE ROLE :"name" LOGIN PASSWORD :'password';
CREATE DATABASE :"name" OWNER :"name";
REVOKE ALL ON DATABASE :"name" FROM PUBLIC;
CREATE ROLE :"app" LOGIN PASSWORD :'app_password';
GRANT CONNECT ON DATABASE :"name" TO :"app";
SQL
}

create_service_database identity "$IDENTITY_DB_PASSWORD" "$IDENTITY_APP_DB_PASSWORD"
create_service_database catalog "$CATALOG_DB_PASSWORD" "$CATALOG_APP_DB_PASSWORD"
