-- Up Migration
-- The service runs as catalog_app, which cannot change the schema.
GRANT SELECT, INSERT, UPDATE ON outbox TO catalog_app;

-- Down Migration
REVOKE ALL ON outbox FROM catalog_app;
