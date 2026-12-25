-- Up Migration
-- Runs the kitchen without administering the app: no account, no role, no agent.
-- New establishments get the same role from create-owner.
WITH manager AS (
  INSERT INTO roles (establishment_id, name)
    SELECT id, 'Responsable' FROM establishments e
    WHERE NOT EXISTS (
      SELECT FROM roles r
      WHERE r.establishment_id = e.id AND lower(r.name) = 'responsable' AND r.archived_at IS NULL
    )
    RETURNING establishment_id, id
)
INSERT INTO role_permissions (establishment_id, role_id, permission_code)
  SELECT manager.establishment_id, manager.id, permissions.code FROM manager, permissions
  WHERE permissions.code NOT IN ('member.manage', 'role.manage');

-- Down Migration
-- Nothing: people may already hold the role.
