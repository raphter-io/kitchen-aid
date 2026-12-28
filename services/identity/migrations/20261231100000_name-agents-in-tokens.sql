-- Up Migration

-- Same as before, and also returns the name: it goes into the access token.
DROP FUNCTION use_agent_token(bytea);
CREATE FUNCTION use_agent_token(p_token_hash bytea)
RETURNS TABLE (id uuid, establishment_id uuid, agent_name text, permissions text[])
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE agent_tokens t SET last_used_at = now() FROM establishments e
  WHERE t.token_hash = p_token_hash AND t.revoked_at IS NULL
    AND e.id = t.establishment_id AND e.archived_at IS NULL
  RETURNING t.id, t.establishment_id, t.agent_name, ARRAY(
    SELECT p.permission_code FROM agent_token_permissions p WHERE p.agent_token_id = t.id ORDER BY 1
  );
$$;
REVOKE ALL ON FUNCTION use_agent_token(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION use_agent_token(bytea) TO identity_app;

-- Down Migration
DROP FUNCTION use_agent_token(bytea);
CREATE FUNCTION use_agent_token(p_token_hash bytea)
RETURNS TABLE (id uuid, establishment_id uuid, permissions text[])
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE agent_tokens t SET last_used_at = now() FROM establishments e
  WHERE t.token_hash = p_token_hash AND t.revoked_at IS NULL
    AND e.id = t.establishment_id AND e.archived_at IS NULL
  RETURNING t.id, t.establishment_id, ARRAY(
    SELECT p.permission_code FROM agent_token_permissions p WHERE p.agent_token_id = t.id ORDER BY 1
  );
$$;
REVOKE ALL ON FUNCTION use_agent_token(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION use_agent_token(bytea) TO identity_app;
