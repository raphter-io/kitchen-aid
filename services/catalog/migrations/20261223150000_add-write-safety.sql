-- Up Migration
CREATE EXTENSION IF NOT EXISTS unaccent;

-- Two names with the same key are the same name for a cook: "Crème" and "creme".
CREATE FUNCTION name_key(name text) RETURNS text LANGUAGE sql STABLE
  RETURN unaccent(lower(btrim(name)));

-- Answers already given, so that a repeated request does not add anything twice.
CREATE TABLE idempotency_keys (
  establishment_id uuid NOT NULL,
  actor_id uuid NOT NULL,
  key text NOT NULL,
  request_hash bytea NOT NULL,
  response jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (establishment_id, actor_id, key)
);
ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;
CREATE POLICY same_establishment ON idempotency_keys
  USING (establishment_id = current_establishment_id());
GRANT SELECT, INSERT, UPDATE ON idempotency_keys TO catalog_app;

-- Down Migration
DROP TABLE idempotency_keys;
DROP FUNCTION name_key(text);
DROP EXTENSION unaccent;
