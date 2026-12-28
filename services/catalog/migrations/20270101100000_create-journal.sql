-- Up Migration

-- Names of agents, read from their access token: that is where identity tells them.
CREATE TABLE agent_replicas (
  establishment_id uuid NOT NULL,
  agent_id uuid NOT NULL,
  name text NOT NULL,
  PRIMARY KEY (establishment_id, agent_id)
);

-- Who did what. Written in the transaction of the change itself, with the names of that day.
CREATE TABLE journal_entries (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  establishment_id uuid NOT NULL,
  -- To the millisecond, like the cursors of the lists.
  recorded_at timestamptz NOT NULL DEFAULT date_trunc('milliseconds', now()),
  occurred_at timestamptz, -- in the kitchen, for what happens to the stock
  actor_id uuid NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('user', 'agent')),
  action text NOT NULL CHECK (action IN
    ('added', 'changed', 'archived', 'restored', 'cancelled', 'sent', 'received')),
  subject_type text NOT NULL CHECK (subject_type IN
    ('item', 'category', 'zone', 'supplier', 'product', 'price', 'order', 'recipe', 'production',
     'count', 'receipt', 'issue', 'waste', 'transfer')),
  subject_id uuid, -- empty when one entry holds several movements
  subject_name text,
  changes jsonb NOT NULL DEFAULT '[]',
  lines jsonb NOT NULL DEFAULT '[]'
);
CREATE INDEX journal_entries_time_idx ON journal_entries (establishment_id, recorded_at, id);
CREATE INDEX journal_entries_actor_idx ON journal_entries
  (establishment_id, actor_id, recorded_at, id);

ALTER TABLE agent_replicas ENABLE ROW LEVEL SECURITY;
ALTER TABLE journal_entries ENABLE ROW LEVEL SECURITY;
CREATE POLICY same_establishment ON agent_replicas
  USING (establishment_id = current_establishment_id());
CREATE POLICY same_establishment ON journal_entries
  USING (establishment_id = current_establishment_id());
GRANT SELECT, INSERT, UPDATE ON agent_replicas TO catalog_app;
-- Not even the service can rewrite it.
GRANT SELECT, INSERT ON journal_entries TO catalog_app;

-- The lines of an entry. A transfer is told once, from where the goods arrive.
CREATE FUNCTION journal_movement_lines(movements uuid[]) RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('itemId', i.id, 'itemName', i.name,
    'baseUnit', i.base_unit_code, 'quantity', m.quantity, 'previous', NULL,
    'zone', z.name, 'fromZone', origin.name) ORDER BY m.id), '[]')
  FROM stock_movements m
  JOIN items i ON i.id = m.item_id
  LEFT JOIN storage_zones z ON z.id = m.zone_id
  LEFT JOIN stock_movements other ON other.item_id = m.item_id
    AND other.occurred_at = m.occurred_at AND other.id <> m.id
    AND other.transfer_group_id = m.transfer_group_id
  LEFT JOIN storage_zones origin ON origin.id = other.zone_id
  WHERE m.id = ANY (movements) AND (m.movement_type <> 'transfer' OR m.quantity > 0)
$$;

CREATE FUNCTION journal_count_lines(count uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('itemId', i.id, 'itemName', i.name,
    'baseUnit', i.base_unit_code, 'quantity', l.quantity, 'previous', l.expected,
    'zone', z.name, 'fromZone', NULL) ORDER BY l.first), '[]')
  FROM (
    SELECT x.item_id, sum(x.counted_quantity) AS quantity, max(x.expected_quantity) AS expected,
      min(x.id::text) AS first, max(coalesce(c.zone_id, x.usual_zone_id)::text)::uuid AS zone_id
    FROM stock_count_lines x JOIN stock_counts c ON c.id = x.count_id
    WHERE x.count_id = count GROUP BY x.item_id
  ) l
  JOIN items i ON i.id = l.item_id LEFT JOIN storage_zones z ON z.id = l.zone_id
$$;

-- What was made, then what it took.
CREATE FUNCTION journal_production_lines(production uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_array(jsonb_build_object('itemId', i.id, 'itemName', i.name,
      'baseUnit', i.base_unit_code, 'quantity', p.quantity, 'previous', NULL,
      'zone', (SELECT z.name FROM stock_movements m JOIN storage_zones z ON z.id = m.zone_id
        WHERE m.source_type = 'production' AND m.source_id = p.id
          AND m.movement_type = 'production_in' AND m.reverses_id IS NULL),
      'fromZone', NULL))
    || journal_movement_lines(ARRAY(SELECT m.id FROM stock_movements m
      WHERE m.source_type = 'production' AND m.source_id = p.id
        AND m.movement_type = 'production_out' AND m.reverses_id IS NULL))
  FROM productions p JOIN recipes r ON r.id = p.recipe_id JOIN items i ON i.id = r.item_id
  WHERE p.id = production
$$;

-- What is already known about the past, so that the journal does not start empty. What was
-- done to items, zones and suppliers was not kept.
INSERT INTO journal_entries (establishment_id, recorded_at, occurred_at, actor_id, actor_type,
  action, subject_type, subject_id, subject_name, changes, lines)
SELECT establishment_id, date_trunc('milliseconds', recorded_at), occurred_at, actor_id,
  actor_type, action, subject_type, subject_id, subject_name, changes, lines
FROM (
  SELECT c.establishment_id, c.recorded_at, c.counted_at AS occurred_at, c.actor_id, c.actor_type,
    'added' AS action, 'count' AS subject_type, c.id AS subject_id, z.name AS subject_name,
    '[]'::jsonb AS changes, journal_count_lines(c.id) AS lines
  FROM stock_counts c LEFT JOIN storage_zones z ON z.id = c.zone_id

  UNION ALL
  SELECT m.establishment_id, m.recorded_at, m.occurred_at, m.actor_id, m.actor_type,
    CASE WHEN m.reverses_id IS NULL THEN 'added' ELSE 'cancelled' END, m.movement_type,
    CASE WHEN count(*) = 1 THEN min(m.id::text)::uuid END, NULL, '[]',
    journal_movement_lines(array_agg(m.id))
  FROM stock_movements m WHERE m.source_type IS NULL AND m.movement_type <> 'adjustment'
  GROUP BY m.establishment_id, m.recorded_at, m.occurred_at, m.actor_id, m.actor_type,
    m.movement_type, m.reverses_id IS NULL

  UNION ALL
  SELECT m.establishment_id, m.recorded_at, m.occurred_at, m.actor_id, m.actor_type,
    CASE WHEN m.reverses_id IS NULL THEN 'received' ELSE 'cancelled' END,
    CASE WHEN m.reverses_id IS NULL THEN 'order' ELSE 'receipt' END,
    CASE WHEN m.reverses_id IS NULL THEN o.id END,
    CASE WHEN m.reverses_id IS NULL THEN s.name END, '[]',
    journal_movement_lines(array_agg(m.id))
  FROM stock_movements m JOIN purchase_order_lines l ON l.id = m.source_id
  JOIN purchase_orders o ON o.id = l.order_id JOIN suppliers s ON s.id = o.supplier_id
  WHERE m.source_type = 'purchase_order_line'
  GROUP BY m.establishment_id, m.recorded_at, m.occurred_at, m.actor_id, m.actor_type,
    m.reverses_id IS NULL, o.id, s.name

  UNION ALL
  SELECT p.establishment_id, p.recorded_at, p.occurred_at, p.actor_id, p.actor_type, 'added',
    'production', p.id, i.name, '[]', journal_production_lines(p.id)
  FROM productions p JOIN recipes r ON r.id = p.recipe_id JOIN items i ON i.id = r.item_id

  UNION ALL
  SELECT DISTINCT p.establishment_id, m.recorded_at, p.occurred_at, m.actor_id, m.actor_type,
    'cancelled', 'production', p.id, i.name, '[]'::jsonb, journal_production_lines(p.id)
  FROM productions p JOIN recipes r ON r.id = p.recipe_id JOIN items i ON i.id = r.item_id
  JOIN stock_movements m ON m.source_type = 'production' AND m.source_id = p.id
    AND m.reverses_id IS NOT NULL

  UNION ALL
  SELECT o.establishment_id, o.created_at, NULL, o.actor_id, o.actor_type, 'added', 'order',
    o.id, s.name, '[]', '[]'
  FROM purchase_orders o JOIN suppliers s ON s.id = o.supplier_id

  UNION ALL
  SELECT o.establishment_id, o.sent_at, NULL, o.sent_by, 'user', 'sent', 'order', o.id, s.name,
    '[]', '[]'
  FROM purchase_orders o JOIN suppliers s ON s.id = o.supplier_id WHERE o.sent_at IS NOT NULL

  UNION ALL
  SELECT v.establishment_id, v.created_at, NULL, v.actor_id, v.actor_type,
    CASE WHEN v.number = 1 THEN 'added' ELSE 'changed' END, 'recipe', r.id, i.name, '[]', '[]'
  FROM recipe_revisions v JOIN recipes r ON r.id = v.recipe_id JOIN items i ON i.id = r.item_id

  UNION ALL
  SELECT x.establishment_id, x.recorded_at, NULL, x.actor_id, x.actor_type,
    CASE WHEN x.previous IS NULL THEN 'added' ELSE 'changed' END, 'price', p.id,
    concat_ws(', ', i.name, k.label, s.name),
    jsonb_build_array(
      jsonb_build_object('field', 'price', 'from', x.previous, 'to', x.price, 'unit', 'EUR'),
      jsonb_build_object('field', 'validFrom', 'from', NULL, 'to', x.valid_from, 'unit', NULL)),
    '[]'
  FROM (SELECT *, lag(price) OVER (PARTITION BY packaging_id ORDER BY id) AS previous
    FROM supplier_prices) x
  JOIN supplier_product_packagings k ON k.id = x.packaging_id
  JOIN supplier_products p ON p.id = k.product_id JOIN suppliers s ON s.id = p.supplier_id
  JOIN items i ON i.id = p.item_id
) past
ORDER BY recorded_at;

-- Down Migration
DROP FUNCTION journal_production_lines(uuid), journal_count_lines(uuid),
  journal_movement_lines(uuid[]);
DROP TABLE journal_entries, agent_replicas;
