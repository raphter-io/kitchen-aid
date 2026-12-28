-- Up Migration

-- Where an item was put by a count of the whole kitchen: the only zone it is kept in, as it was
-- that day. Empty when it is kept in several, in none, or when the count says its zone.
ALTER TABLE stock_count_lines ADD COLUMN usual_zone_id uuid,
  ADD FOREIGN KEY (establishment_id, usual_zone_id)
    REFERENCES storage_zones (establishment_id, id);

-- Same rule as before. Only the place that receives the quantity of such a count changes.
CREATE OR REPLACE FUNCTION stock_at(moment timestamptz, only_items uuid[] DEFAULT NULL)
RETURNS TABLE (item_id uuid, zone_id uuid, quantity numeric, counted_at timestamptz)
LANGUAGE sql STABLE AS $$
  WITH counted AS (
    SELECT l.item_id, c.id, c.zone_id, coalesce(c.zone_id, l.usual_zone_id) AS put_in,
      c.covered_zone_ids, c.counted_at,
      sum(l.counted_quantity) AS quantity
    FROM stock_counts c JOIN stock_count_lines l ON l.count_id = c.id
    WHERE c.counted_at <= moment AND (only_items IS NULL OR l.item_id = ANY (only_items))
    GROUP BY l.item_id, c.id, l.usual_zone_id
  ), moved AS (
    SELECT m.item_id, m.zone_id, m.quantity, m.occurred_at
    FROM stock_movements m
    WHERE m.occurred_at <= moment AND (only_items IS NULL OR m.item_id = ANY (only_items))
  ), places AS (
    SELECT counted.item_id, counted.put_in AS zone_id FROM counted
    UNION SELECT moved.item_id, moved.zone_id FROM moved
  ), settled AS (
    SELECT DISTINCT ON (p.item_id, p.zone_id) p.item_id, p.zone_id, c.counted_at,
      CASE WHEN c.put_in IS NOT DISTINCT FROM p.zone_id THEN c.quantity END AS quantity
    FROM places p LEFT JOIN counted c ON c.item_id = p.item_id
      AND (p.zone_id IS NULL OR c.zone_id IS NULL OR p.zone_id = ANY (c.covered_zone_ids))
    ORDER BY p.item_id, p.zone_id, c.counted_at DESC NULLS LAST, c.id DESC
  )
  SELECT s.item_id, s.zone_id,
    coalesce(s.quantity, 0) + coalesce(sum(m.quantity), 0), s.counted_at
  FROM settled s LEFT JOIN moved m ON m.item_id = s.item_id
    AND m.zone_id IS NOT DISTINCT FROM s.zone_id
    AND (s.counted_at IS NULL OR m.occurred_at > s.counted_at)
  GROUP BY s.item_id, s.zone_id, s.quantity, s.counted_at
$$;

-- Down Migration
CREATE OR REPLACE FUNCTION stock_at(moment timestamptz, only_items uuid[] DEFAULT NULL)
RETURNS TABLE (item_id uuid, zone_id uuid, quantity numeric, counted_at timestamptz)
LANGUAGE sql STABLE AS $$
  WITH counted AS (
    SELECT l.item_id, c.id, c.zone_id, c.covered_zone_ids, c.counted_at,
      sum(l.counted_quantity) AS quantity
    FROM stock_counts c JOIN stock_count_lines l ON l.count_id = c.id
    WHERE c.counted_at <= moment AND (only_items IS NULL OR l.item_id = ANY (only_items))
    GROUP BY l.item_id, c.id
  ), moved AS (
    SELECT m.item_id, m.zone_id, m.quantity, m.occurred_at
    FROM stock_movements m
    WHERE m.occurred_at <= moment AND (only_items IS NULL OR m.item_id = ANY (only_items))
  ), places AS (
    SELECT counted.item_id, counted.zone_id FROM counted
    UNION SELECT moved.item_id, moved.zone_id FROM moved
  ), settled AS (
    SELECT DISTINCT ON (p.item_id, p.zone_id) p.item_id, p.zone_id, c.counted_at,
      CASE WHEN c.zone_id IS NOT DISTINCT FROM p.zone_id THEN c.quantity END AS quantity
    FROM places p LEFT JOIN counted c ON c.item_id = p.item_id
      AND (p.zone_id IS NULL OR c.zone_id IS NULL OR p.zone_id = ANY (c.covered_zone_ids))
    ORDER BY p.item_id, p.zone_id, c.counted_at DESC NULLS LAST, c.id DESC
  )
  SELECT s.item_id, s.zone_id,
    coalesce(s.quantity, 0) + coalesce(sum(m.quantity), 0), s.counted_at
  FROM settled s LEFT JOIN moved m ON m.item_id = s.item_id
    AND m.zone_id IS NOT DISTINCT FROM s.zone_id
    AND (s.counted_at IS NULL OR m.occurred_at > s.counted_at)
  GROUP BY s.item_id, s.zone_id, s.quantity, s.counted_at
$$;
ALTER TABLE stock_count_lines DROP COLUMN usual_zone_id;
