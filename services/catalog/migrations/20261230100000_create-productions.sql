-- Up Migration

-- "I made 20 bolognese". What it took and what it gave are movements; this says why, and with
-- which revision of the recipe.
CREATE TABLE productions (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  establishment_id uuid NOT NULL,
  recipe_id uuid NOT NULL,
  revision integer NOT NULL,
  quantity numeric(14, 3) NOT NULL CHECK (quantity > 0), -- in the item's base unit
  is_stocked boolean NOT NULL, -- false when it was served at once
  occurred_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  service_date date NOT NULL,
  actor_id uuid NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('user', 'agent')),
  FOREIGN KEY (establishment_id, recipe_id) REFERENCES recipes (establishment_id, id),
  FOREIGN KEY (recipe_id, revision) REFERENCES recipe_revisions (recipe_id, number)
);
CREATE INDEX productions_time_idx ON productions (establishment_id, occurred_at, id);

CREATE TRIGGER set_service_date BEFORE INSERT ON productions
  FOR EACH ROW EXECUTE FUNCTION set_service_date();

ALTER TABLE productions ENABLE ROW LEVEL SECURITY;
CREATE POLICY same_establishment ON productions
  USING (establishment_id = current_establishment_id());
-- Never rewritten: cancelling one cancels its movements.
GRANT SELECT, INSERT ON productions TO catalog_app;

ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_source_type_check;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_source_type_check
  CHECK (source_type IN ('stock_count', 'purchase_order_line', 'production'));
CREATE INDEX stock_movements_production_idx ON stock_movements (source_id)
  WHERE source_type = 'production';

-- What is made here costs what its ingredients cost: last_paid takes it like a delivery.
CREATE OR REPLACE FUNCTION item_costs(moment timestamptz, only_items uuid[])
RETURNS TABLE (item_id uuid, last_paid numeric, supplier_price numeric)
LANGUAGE sql STABLE AS $$
  SELECT i.id, paid.unit_cost, offer.unit_price
  FROM items i
  LEFT JOIN LATERAL (
    SELECT m.unit_cost FROM stock_movements m
    WHERE m.item_id = i.id AND m.movement_type IN ('receipt', 'production_in') AND m.reverses_id IS NULL
      AND m.unit_cost IS NOT NULL AND m.occurred_at <= moment
      AND NOT EXISTS (SELECT FROM stock_movements r WHERE r.reverses_id = m.id)
    ORDER BY m.occurred_at DESC, m.id DESC LIMIT 1
  ) paid ON true
  LEFT JOIN LATERAL (
    SELECT reference.unit_price
    FROM supplier_products p
    JOIN suppliers s ON s.id = p.supplier_id AND s.archived_at IS NULL
    JOIN LATERAL (
      SELECT x.unit_price, x.valid_from, x.id
      FROM supplier_product_packagings k
      JOIN LATERAL (
        SELECT * FROM supplier_prices y
        WHERE y.packaging_id = k.id AND y.base_quantity = k.base_quantity
          AND y.valid_from <= (SELECT service_day(moment))
        ORDER BY y.valid_from DESC, y.id DESC LIMIT 1
      ) x ON true
      WHERE k.product_id = p.id AND k.archived_at IS NULL
      ORDER BY k.is_invoice_unit DESC, x.valid_from DESC, x.id DESC LIMIT 1
    ) reference ON true
    WHERE p.item_id = i.id AND p.archived_at IS NULL
    ORDER BY p.is_preferred DESC, reference.valid_from DESC, reference.id DESC LIMIT 1
  ) offer ON true
  WHERE i.id = ANY (only_items)
$$;

-- Down Migration
CREATE OR REPLACE FUNCTION item_costs(moment timestamptz, only_items uuid[])
RETURNS TABLE (item_id uuid, last_paid numeric, supplier_price numeric)
LANGUAGE sql STABLE AS $$
  SELECT i.id, paid.unit_cost, offer.unit_price
  FROM items i
  LEFT JOIN LATERAL (
    SELECT m.unit_cost FROM stock_movements m
    WHERE m.item_id = i.id AND m.movement_type = 'receipt' AND m.reverses_id IS NULL
      AND m.unit_cost IS NOT NULL AND m.occurred_at <= moment
      AND NOT EXISTS (SELECT FROM stock_movements r WHERE r.reverses_id = m.id)
    ORDER BY m.occurred_at DESC, m.id DESC LIMIT 1
  ) paid ON true
  LEFT JOIN LATERAL (
    SELECT reference.unit_price
    FROM supplier_products p
    JOIN suppliers s ON s.id = p.supplier_id AND s.archived_at IS NULL
    JOIN LATERAL (
      SELECT x.unit_price, x.valid_from, x.id
      FROM supplier_product_packagings k
      JOIN LATERAL (
        SELECT * FROM supplier_prices y
        WHERE y.packaging_id = k.id AND y.base_quantity = k.base_quantity
          AND y.valid_from <= (SELECT service_day(moment))
        ORDER BY y.valid_from DESC, y.id DESC LIMIT 1
      ) x ON true
      WHERE k.product_id = p.id AND k.archived_at IS NULL
      ORDER BY k.is_invoice_unit DESC, x.valid_from DESC, x.id DESC LIMIT 1
    ) reference ON true
    WHERE p.item_id = i.id AND p.archived_at IS NULL
    ORDER BY p.is_preferred DESC, reference.valid_from DESC, reference.id DESC LIMIT 1
  ) offer ON true
  WHERE i.id = ANY (only_items)
$$;
DROP INDEX stock_movements_production_idx;
UPDATE stock_movements SET source_type = NULL, source_id = NULL WHERE source_type = 'production';
ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_source_type_check;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_source_type_check
  CHECK (source_type IN ('stock_count', 'purchase_order_line'));
DROP TABLE productions;
