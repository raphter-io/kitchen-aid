-- Up Migration

-- The service runs as identity_app, which owns nothing: row-level security
-- always applies to it, and it cannot change the schema.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Who is asking, set for one transaction. Empty means nobody: no row is visible.
CREATE FUNCTION current_establishment_id() RETURNS uuid LANGUAGE sql STABLE
  RETURN nullif(current_setting('app.establishment_id', true), '')::uuid;
CREATE FUNCTION current_user_id() RETURNS uuid LANGUAGE sql STABLE
  RETURN nullif(current_setting('app.user_id', true), '')::uuid;

CREATE FUNCTION touch_row() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  NEW.version := OLD.version + 1;
  RETURN NEW;
END $$;

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  email text NOT NULL,
  display_name text NOT NULL,
  password_hash text,
  totp_secret_encrypted bytea,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled', 'anonymized')),
  failed_login_count integer NOT NULL DEFAULT 0 CHECK (failed_login_count >= 0),
  locked_until timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_key ON users (lower(email));

CREATE TABLE establishments (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  name text NOT NULL,
  address text,
  timezone text NOT NULL DEFAULT 'Europe/Paris',
  service_day_cutoff time NOT NULL DEFAULT '04:00',
  owner_user_id uuid NOT NULL REFERENCES users,
  archived_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX establishments_owner_idx ON establishments (owner_user_id);

CREATE TABLE permissions (
  code text PRIMARY KEY CHECK (code ~ '^[a-z_]+\.[a-z_]+$'),
  label text NOT NULL -- shown to users
);

CREATE TABLE roles (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  establishment_id uuid NOT NULL REFERENCES establishments,
  name text NOT NULL,
  archived_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (establishment_id, id) -- lets other tables require a role of the same establishment
);
CREATE UNIQUE INDEX roles_name_key ON roles (establishment_id, lower(name)) WHERE archived_at IS NULL;

CREATE TABLE role_permissions (
  establishment_id uuid NOT NULL,
  role_id uuid NOT NULL,
  permission_code text NOT NULL REFERENCES permissions,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (role_id, permission_code),
  FOREIGN KEY (establishment_id, role_id) REFERENCES roles (establishment_id, id)
);

CREATE TABLE memberships (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  establishment_id uuid NOT NULL REFERENCES establishments,
  user_id uuid NOT NULL REFERENCES users,
  role_id uuid NOT NULL,
  starts_on date NOT NULL DEFAULT current_date,
  ends_on date,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on >= starts_on),
  FOREIGN KEY (establishment_id, role_id) REFERENCES roles (establishment_id, id),
  CONSTRAINT memberships_one_at_a_time EXCLUDE USING gist (
    establishment_id WITH =, user_id WITH =, daterange(starts_on, ends_on, '[]') WITH &&
  )
);
CREATE INDEX memberships_user_idx ON memberships (user_id);

CREATE TABLE invitations (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  establishment_id uuid NOT NULL REFERENCES establishments,
  email text NOT NULL,
  role_id uuid NOT NULL,
  token_hash bytea NOT NULL UNIQUE,
  invited_by uuid NOT NULL REFERENCES users,
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (establishment_id, role_id) REFERENCES roles (establishment_id, id)
);

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id uuid NOT NULL REFERENCES users,
  token_hash bytea NOT NULL UNIQUE,
  device text,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

CREATE TABLE agent_tokens (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  establishment_id uuid NOT NULL REFERENCES establishments,
  agent_name text NOT NULL,
  token_hash bytea NOT NULL UNIQUE,
  created_by uuid NOT NULL REFERENCES users,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (establishment_id, id)
);

CREATE TABLE agent_token_permissions (
  establishment_id uuid NOT NULL,
  agent_token_id uuid NOT NULL,
  permission_code text NOT NULL REFERENCES permissions,
  PRIMARY KEY (agent_token_id, permission_code),
  FOREIGN KEY (establishment_id, agent_token_id) REFERENCES agent_tokens (establishment_id, id)
);

-- establishment_id is empty for what happens before one is known, such as a failed sign-in.
CREATE TABLE security_events (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  establishment_id uuid REFERENCES establishments,
  actor_type text NOT NULL CHECK (actor_type IN ('user', 'agent', 'anonymous')),
  actor_id uuid,
  event_type text NOT NULL,
  ip_address inet,
  details jsonb NOT NULL DEFAULT '{}',
  occurred_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((actor_type = 'anonymous') = (actor_id IS NULL))
);
CREATE INDEX security_events_establishment_idx ON security_events (establishment_id, occurred_at);

CREATE TABLE outbox (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  event_type text NOT NULL,
  payload jsonb NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);
CREATE INDEX outbox_pending_idx ON outbox (id) WHERE published_at IS NULL;

CREATE TRIGGER touch_row BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION touch_row();
CREATE TRIGGER touch_row BEFORE UPDATE ON establishments FOR EACH ROW EXECUTE FUNCTION touch_row();
CREATE TRIGGER touch_row BEFORE UPDATE ON roles FOR EACH ROW EXECUTE FUNCTION touch_row();
CREATE TRIGGER touch_row BEFORE UPDATE ON memberships FOR EACH ROW EXECUTE FUNCTION touch_row();

INSERT INTO permissions (code, label) VALUES
  ('stock.view', 'Voir le stock par zone'),
  ('stock_count.submit', 'Saisir un inventaire'),
  ('stock_movement.create', 'Enregistrer une entrée ou une sortie de stock'),
  ('stock_movement.view', 'Voir l''historique des mouvements'),
  ('item.create', 'Créer un article'),
  ('item.update', 'Modifier un article'),
  ('item.archive', 'Archiver un article'),
  ('threshold.update', 'Changer les seuils d''alerte'),
  ('member.manage', 'Gérer les comptes'),
  ('role.manage', 'Gérer les rôles et les droits');

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE establishments ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_token_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE security_events ENABLE ROW LEVEL SECURITY;

-- Rows that belong to one establishment.
CREATE POLICY same_establishment ON roles USING (establishment_id = current_establishment_id());
CREATE POLICY same_establishment ON role_permissions USING (establishment_id = current_establishment_id());
CREATE POLICY same_establishment ON memberships USING (establishment_id = current_establishment_id());
CREATE POLICY same_establishment ON invitations USING (establishment_id = current_establishment_id());
CREATE POLICY same_establishment ON agent_tokens USING (establishment_id = current_establishment_id());
CREATE POLICY same_establishment ON agent_token_permissions USING (establishment_id = current_establishment_id());

-- A person sees where they work, before choosing an establishment.
CREATE POLICY own_memberships ON memberships FOR SELECT USING (user_id = current_user_id());
CREATE POLICY own_establishments ON establishments FOR SELECT USING (
  owner_user_id = current_user_id()
  OR id IN (SELECT establishment_id FROM memberships WHERE user_id = current_user_id())
);
CREATE POLICY same_establishment ON establishments FOR SELECT USING (id = current_establishment_id());
CREATE POLICY update_establishment ON establishments FOR UPDATE USING (id = current_establishment_id());
CREATE POLICY create_own_establishment ON establishments FOR INSERT
  WITH CHECK (owner_user_id = current_user_id());

-- People see themselves and the people they work with, and only change themselves.
CREATE POLICY own_account ON users USING (id = current_user_id());
CREATE POLICY colleagues ON users FOR SELECT USING (
  id IN (SELECT user_id FROM memberships WHERE establishment_id = current_establishment_id())
);
CREATE POLICY own_sessions ON sessions USING (user_id = current_user_id());

CREATE POLICY read_security_events ON security_events FOR SELECT
  USING (establishment_id = current_establishment_id());
CREATE POLICY record_security_events ON security_events FOR INSERT
  WITH CHECK (establishment_id IS NULL OR establishment_id = current_establishment_id());

-- No DELETE except where a row only links two others: the rest is archived or revoked.
GRANT SELECT ON permissions TO identity_app;
GRANT SELECT, INSERT, UPDATE ON
  users, establishments, roles, memberships, invitations, sessions, agent_tokens, outbox
  TO identity_app;
GRANT SELECT, INSERT, DELETE ON role_permissions, agent_token_permissions TO identity_app;
GRANT SELECT, INSERT ON security_events, processed_events TO identity_app;

-- Down Migration
DROP TABLE security_events, agent_token_permissions, agent_tokens, sessions, invitations,
  memberships, role_permissions, roles, permissions, establishments, users, outbox;
DROP FUNCTION touch_row(), current_establishment_id(), current_user_id();
REVOKE ALL ON processed_events FROM identity_app;
DROP EXTENSION btree_gist;
