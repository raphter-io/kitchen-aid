-- Up Migration
INSERT INTO permissions (code, label) VALUES
  ('supplier.view', 'Voir les fournisseurs'),
  ('supplier.manage', 'Gérer les fournisseurs');
-- Whoever already looks after the items also deals with those who sell them.
INSERT INTO role_permissions (establishment_id, role_id, permission_code)
  SELECT r.establishment_id, r.role_id, p.code
  FROM role_permissions r CROSS JOIN permissions p
  WHERE r.permission_code = 'item.update' AND p.code IN ('supplier.view', 'supplier.manage');

-- Down Migration
DELETE FROM role_permissions WHERE permission_code IN ('supplier.view', 'supplier.manage');
DELETE FROM agent_token_permissions WHERE permission_code IN ('supplier.view', 'supplier.manage');
DELETE FROM permissions WHERE code IN ('supplier.view', 'supplier.manage');
