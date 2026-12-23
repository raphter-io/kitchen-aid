-- Up Migration
INSERT INTO permissions (code, label) VALUES ('zone.manage', 'Gérer les zones et les catégories');
-- Whoever manages roles could give it to themselves anyway.
INSERT INTO role_permissions (establishment_id, role_id, permission_code)
  SELECT establishment_id, role_id, 'zone.manage' FROM role_permissions
  WHERE permission_code = 'role.manage';

-- Down Migration
DELETE FROM role_permissions WHERE permission_code = 'zone.manage';
DELETE FROM agent_token_permissions WHERE permission_code = 'zone.manage';
DELETE FROM permissions WHERE code = 'zone.manage';
