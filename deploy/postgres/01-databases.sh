#!/bin/sh
# One database and one account per service. Only runs when the volume is created.
set -eu

create_service_database() {
  psql -v ON_ERROR_STOP=1 -v name="$1" -v password="$2" --username postgres <<'SQL'
CREATE ROLE :"name" LOGIN PASSWORD :'password';
CREATE DATABASE :"name" OWNER :"name";
REVOKE ALL ON DATABASE :"name" FROM PUBLIC;
SQL
}

create_service_database identity "$IDENTITY_DB_PASSWORD"
create_service_database catalog "$CATALOG_DB_PASSWORD"
