-- Up Migration

-- These lookups happen before knowing who is asking, so they run with the owner's
-- rights. Each returns only what its caller needs.

-- Counts the attempt before the password is checked: attempts sent in parallel
-- cannot slip past the limit. From the 5th failure in a row, the account is blocked
-- for 1 minute, then 2, 4, 8 and at most 15.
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

CREATE FUNCTION find_session(p_token_hash bytea)
RETURNS TABLE (session_id uuid, user_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT s.id, s.user_id FROM sessions s JOIN users u ON u.id = s.user_id
  WHERE s.token_hash = p_token_hash AND s.revoked_at IS NULL AND s.expires_at > now()
    AND u.status = 'active';
$$;

REVOKE ALL ON FUNCTION begin_sign_in(text), find_session(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION begin_sign_in(text), find_session(bytea) TO identity_app;

-- Down Migration
DROP FUNCTION begin_sign_in(text), find_session(bytea);
