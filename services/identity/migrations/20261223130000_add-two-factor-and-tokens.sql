-- Up Migration

ALTER TABLE users
  ADD COLUMN totp_pending_encrypted bytea,
  -- A code is refused once a code of the same or a later period was used.
  ADD COLUMN totp_last_step bigint NOT NULL DEFAULT 0;

CREATE TABLE recovery_codes (
  user_id uuid NOT NULL REFERENCES users,
  code_hash bytea NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, code_hash)
);
ALTER TABLE recovery_codes ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_recovery_codes ON recovery_codes USING (user_id = current_user_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON recovery_codes TO identity_app;

-- Same as before, and also returns the number of the attempt: a right password sent
-- without its second factor is not a failure, so it has to be taken back.
DROP FUNCTION begin_sign_in(text);
CREATE FUNCTION begin_sign_in(p_email text)
RETURNS TABLE (user_id uuid, password_hash text, blocked boolean, attempt integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  account users;
BEGIN
  SELECT * INTO account FROM users u
    WHERE lower(u.email) = lower(p_email) AND u.status = 'active' FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;

  IF account.locked_until > now() THEN
    RETURN QUERY SELECT account.id, account.password_hash, true, account.failed_login_count;
    RETURN;
  END IF;

  UPDATE users u SET
    failed_login_count = account.failed_login_count + 1,
    locked_until = CASE WHEN account.failed_login_count >= 4 THEN
      now() + least(15, power(2, least(account.failed_login_count - 4, 4))) * interval '1 minute'
    END
    WHERE u.id = account.id;
  RETURN QUERY SELECT account.id, account.password_hash, false, account.failed_login_count + 1;
END $$;

-- The two lookups below start from a secret, before knowing the establishment.

CREATE FUNCTION find_invitation(p_token_hash bytea)
RETURNS TABLE (id uuid, establishment_id uuid, establishment_name text, email text, role_id uuid,
  account_exists boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT i.id, i.establishment_id, e.name, i.email, i.role_id,
    EXISTS (SELECT FROM users u WHERE lower(u.email) = lower(i.email))
  FROM invitations i
  JOIN establishments e ON e.id = i.establishment_id AND e.archived_at IS NULL
  JOIN roles r ON r.id = i.role_id AND r.archived_at IS NULL
  WHERE i.token_hash = p_token_hash
    AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now();
$$;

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

REVOKE ALL ON FUNCTION begin_sign_in(text), find_invitation(bytea), use_agent_token(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION begin_sign_in(text), find_invitation(bytea), use_agent_token(bytea)
  TO identity_app;

-- Down Migration
DROP FUNCTION find_invitation(bytea), use_agent_token(bytea), begin_sign_in(text);
CREATE FUNCTION begin_sign_in(p_email text)
RETURNS TABLE (user_id uuid, password_hash text, blocked boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  account users;
BEGIN
  SELECT * INTO account FROM users u
    WHERE lower(u.email) = lower(p_email) AND u.status = 'active' FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;

  IF account.locked_until > now() THEN
    RETURN QUERY SELECT account.id, account.password_hash, true;
    RETURN;
  END IF;

  UPDATE users u SET
    failed_login_count = account.failed_login_count + 1,
    locked_until = CASE WHEN account.failed_login_count >= 4 THEN
      now() + least(15, power(2, least(account.failed_login_count - 4, 4))) * interval '1 minute'
    END
    WHERE u.id = account.id;
  RETURN QUERY SELECT account.id, account.password_hash, false;
END $$;
REVOKE ALL ON FUNCTION begin_sign_in(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION begin_sign_in(text) TO identity_app;
DROP TABLE recovery_codes;
ALTER TABLE users DROP COLUMN totp_pending_encrypted, DROP COLUMN totp_last_step;
