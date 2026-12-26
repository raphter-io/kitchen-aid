-- Up Migration
INSERT INTO permissions (code, label) VALUES
  ('order.prepare', 'Préparer les commandes'),
  ('order.send', 'Valider et envoyer les commandes');
-- Whoever looks after the suppliers also orders from them.
INSERT INTO role_permissions (establishment_id, role_id, permission_code)
  SELECT r.establishment_id, r.role_id, p.code
  FROM role_permissions r CROSS JOIN permissions p
  WHERE r.permission_code = 'supplier.manage' AND p.code IN ('order.prepare', 'order.send');

-- Down Migration
DELETE FROM role_permissions WHERE permission_code IN ('order.prepare', 'order.send');
DELETE FROM agent_token_permissions WHERE permission_code IN ('order.prepare', 'order.send');
DELETE FROM permissions WHERE code IN ('order.prepare', 'order.send');
