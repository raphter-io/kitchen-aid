#!/bin/sh
# Une base et un compte par service. Ne s'exécute qu'à la création du volume.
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
