-- Up Migration
INSERT INTO permissions (code, label) VALUES
  ('recipe.view', 'Voir les recettes'),
  ('recipe.manage', 'Gérer les recettes');
-- Whoever records what goes in and out reads the recipes, whoever describes the items writes them.
INSERT INTO role_permissions (establishment_id, role_id, permission_code)
  SELECT DISTINCT r.establishment_id, r.role_id, p.code
  FROM role_permissions r JOIN permissions p
    ON p.code = 'recipe.view' AND r.permission_code IN ('stock_movement.create', 'item.update')
    OR p.code = 'recipe.manage' AND r.permission_code = 'item.update';

-- Down Migration
DELETE FROM role_permissions WHERE permission_code IN ('recipe.view', 'recipe.manage');
DELETE FROM agent_token_permissions WHERE permission_code IN ('recipe.view', 'recipe.manage');
DELETE FROM permissions WHERE code IN ('recipe.view', 'recipe.manage');
