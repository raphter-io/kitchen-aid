-- Up Migration

-- Including VAT, for one base unit of the dish: a portion. The rate is the one of a meal eaten on
-- the spot in France, unless told otherwise.
ALTER TABLE recipes
  ADD COLUMN selling_price numeric(10, 2) CHECK (selling_price > 0),
  ADD COLUMN vat_rate_code text NOT NULL DEFAULT 'fr-10',
  ADD CONSTRAINT recipes_vat_rate_code_fkey FOREIGN KEY (vat_rate_code) REFERENCES vat_rates;

-- What was really paid or asked, apart from what recipes tell.
ALTER FUNCTION item_costs(timestamptz, uuid[]) RENAME TO known_costs;

-- What one base unit of each item costs by its recipe, before VAT: down to what is bought, at the
-- prices of that moment, whatever its last production cost. Nothing when one price is unknown:
-- `unpriced` names the items that lack one. Items without a recipe are left out.
CREATE FUNCTION recipe_costs(moment timestamptz, only_items uuid[])
RETURNS TABLE (item_id uuid, unit_cost numeric, unpriced uuid[])
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE recipe AS (
    SELECT r.item_id AS made, l.item_id AS used, l.gross_quantity / v.yield_quantity AS share
    FROM recipes r
    JOIN recipe_revisions v ON v.recipe_id = r.id AND v.number = r.revision
    JOIN recipe_lines l ON l.revision_id = v.id
    WHERE r.archived_at IS NULL
  ), used AS (
    SELECT made AS root, used AS item_id, share FROM recipe WHERE made = ANY (only_items)
    UNION ALL
    SELECT u.root, r.used, u.share * r.share FROM used u JOIN recipe r ON r.made = u.item_id
  ), bought AS (
    SELECT u.root, u.item_id, sum(u.share) AS share FROM used u
    WHERE NOT EXISTS (SELECT FROM recipes r WHERE r.item_id = u.item_id AND r.archived_at IS NULL)
    GROUP BY u.root, u.item_id
  ), priced AS (
    SELECT c.item_id, coalesce(c.last_paid, c.supplier_price) AS unit_cost
    FROM known_costs(moment, ARRAY(SELECT DISTINCT b.item_id FROM bought b)) c
  )
  SELECT b.root,
    CASE WHEN bool_and(p.unit_cost IS NOT NULL) THEN sum(b.share * p.unit_cost) END,
    coalesce(array_agg(b.item_id) FILTER (WHERE p.unit_cost IS NULL), '{}')
  FROM bought b LEFT JOIN priced p ON p.item_id = b.item_id
  GROUP BY b.root
$$;

-- Same as before, and `supplier_price` falls back on the recipe: a sauce that was counted but
-- never recorded as made is worth something too.
CREATE FUNCTION item_costs(moment timestamptz, only_items uuid[])
RETURNS TABLE (item_id uuid, last_paid numeric, supplier_price numeric)
LANGUAGE sql STABLE AS $$
  WITH known AS MATERIALIZED (SELECT * FROM known_costs(moment, only_items))
  SELECT k.item_id, k.last_paid, coalesce(k.supplier_price, r.unit_cost)
  FROM known k
  LEFT JOIN recipe_costs(moment, ARRAY(
    SELECT u.item_id FROM known u WHERE coalesce(u.last_paid, u.supplier_price) IS NULL
  )) r ON r.item_id = k.item_id
$$;

-- Down Migration
DROP FUNCTION item_costs(timestamptz, uuid[]);
DROP FUNCTION recipe_costs(timestamptz, uuid[]);
ALTER FUNCTION known_costs(timestamptz, uuid[]) RENAME TO item_costs;
ALTER TABLE recipes DROP COLUMN selling_price, DROP COLUMN vat_rate_code;
