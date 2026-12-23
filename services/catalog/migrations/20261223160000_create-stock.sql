-- Up Migration

-- The day a moment belongs to: a service that ends at 1 a.m. belongs to the day before.
CREATE FUNCTION service_day(moment timestamptz) RETURNS date LANGUAGE sql STABLE
  RETURN coalesce(
    (SELECT (moment AT TIME ZONE timezone - service_day_cutoff)::date
     FROM establishment_replicas WHERE id = current_establishment_id()),
    -- The establishment has just been created and its copy has not arrived yet.
    (moment AT TIME ZONE 'Europe/Paris' - interval '4 hours')::date
  );

CREATE FUNCTION set_service_date() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.service_date := service_day(CASE TG_TABLE_NAME
    WHEN 'stock_counts' THEN (to_jsonb(NEW) ->> 'counted_at')::timestamptz
    ELSE (to_jsonb(NEW) ->> 'occurred_at')::timestamptz
  END);
  RETURN NEW;
END $$;

ALTER TABLE item_packagings ADD UNIQUE (establishment_id, item_id, id);

-- What someone saw at a given time. Only the items it names are affected.
CREATE TABLE stock_counts (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  establishment_id uuid NOT NULL,
  zone_id uuid, -- empty: the whole kitchen
  -- The zone and its sub-zones, as they were that day: moving a zone later changes nothing.
  covered_zone_ids uuid[] NOT NULL DEFAULT '{}',
  counted_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  service_date date NOT NULL,
  actor_id uuid NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('user', 'agent')),
  UNIQUE (establishment_id, id),
  FOREIGN KEY (establishment_id, zone_id) REFERENCES storage_zones (establishment_id, id),
  CHECK (CASE WHEN zone_id IS NULL THEN covered_zone_ids = '{}'
              ELSE zone_id = ANY (covered_zone_ids) END)
);
CREATE INDEX stock_counts_counted_at_idx ON stock_counts (establishment_id, counted_at);

-- Several lines for one item add up: "2 bottles of 1 L and 3 of 75 cl".
CREATE TABLE stock_count_lines (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  establishment_id uuid NOT NULL,
  count_id uuid NOT NULL,
  item_id uuid NOT NULL,
  -- As it was said, in a packaging or in a unit...
  entered_quantity numeric(14, 3) NOT NULL CHECK (entered_quantity >= 0),
  packaging_id uuid,
  entered_unit_code text REFERENCES units,
  -- ...and converted into the base unit of the item.
  counted_quantity numeric(14, 3) NOT NULL CHECK (counted_quantity >= 0),
  adjustment_reason text CHECK (adjustment_reason IN ('misplaced')),
  FOREIGN KEY (establishment_id, count_id) REFERENCES stock_counts (establishment_id, id),
  FOREIGN KEY (establishment_id, item_id) REFERENCES items (establishment_id, id),
  FOREIGN KEY (establishment_id, item_id, packaging_id)
    REFERENCES item_packagings (establishment_id, item_id, id),
  CHECK ((packaging_id IS NULL) <> (entered_unit_code IS NULL))
);
CREATE INDEX stock_count_lines_count_idx ON stock_count_lines (count_id);
CREATE INDEX stock_count_lines_item_idx ON stock_count_lines (item_id);

-- What goes in and out, in the base unit of the item.
CREATE TABLE stock_movements (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  establishment_id uuid NOT NULL,
  item_id uuid NOT NULL,
  zone_id uuid, -- empty when nobody said where
  quantity numeric(14, 3) NOT NULL CHECK (quantity <> 0),
  movement_type text NOT NULL CHECK (movement_type IN
    ('receipt', 'issue', 'waste', 'production_in', 'production_out', 'adjustment', 'transfer')),
  unit_cost numeric(14, 4) CHECK (unit_cost >= 0), -- of one base unit, at that time
  transfer_group_id uuid, -- links what leaves a zone to what enters another
  reverses_id uuid UNIQUE, -- the movement that this one cancels
  source_type text CHECK (source_type IN ('stock_count')),
  source_id uuid,
  occurred_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  service_date date NOT NULL,
  actor_id uuid NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('user', 'agent')),
  UNIQUE (establishment_id, id, item_id, occurred_at),
  FOREIGN KEY (establishment_id, item_id) REFERENCES items (establishment_id, id),
  FOREIGN KEY (establishment_id, zone_id) REFERENCES storage_zones (establishment_id, id),
  -- Same item and same time, so that both fall on the same side of any count.
  FOREIGN KEY (establishment_id, reverses_id, item_id, occurred_at)
    REFERENCES stock_movements (establishment_id, id, item_id, occurred_at),
  CHECK ((movement_type = 'transfer') = (transfer_group_id IS NOT NULL)),
  CHECK ((source_type IS NULL) = (source_id IS NULL)),
  -- A receipt adds, a loss removes. Cancelling one does the opposite.
  CHECK (movement_type IN ('adjustment', 'transfer') OR
    (quantity > 0) = ((movement_type IN ('receipt', 'production_in')) = (reverses_id IS NULL)))
);
CREATE INDEX stock_movements_item_idx ON stock_movements (item_id, occurred_at);
CREATE INDEX stock_movements_occurred_at_idx ON stock_movements (establishment_id, occurred_at);

CREATE TRIGGER set_service_date BEFORE INSERT ON stock_counts
  FOR EACH ROW EXECUTE FUNCTION set_service_date();
CREATE TRIGGER set_service_date BEFORE INSERT ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION set_service_date();

-- The stock at a given time, per item and place: last count of the place, plus movements
-- since. The empty place holds what nobody located. Add the places up for the whole stock.
--
-- A count of a zone also settles its sub-zones and the empty place: what is not where it
-- was counted is no longer there. A count without a zone settles every place.
--
-- A quantity can be negative: something was used before its receipt was recorded.
CREATE FUNCTION stock_at(moment timestamptz, only_items uuid[] DEFAULT NULL)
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

ALTER TABLE stock_counts ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_count_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;
CREATE POLICY same_establishment ON stock_counts USING (establishment_id = current_establishment_id());
CREATE POLICY same_establishment ON stock_count_lines USING (establishment_id = current_establishment_id());
CREATE POLICY same_establishment ON stock_movements USING (establishment_id = current_establishment_id());

-- History is never changed or deleted: a mistake is fixed by a new count or a reversal.
GRANT SELECT, INSERT ON stock_counts, stock_count_lines, stock_movements TO catalog_app;

-- Down Migration
DROP FUNCTION stock_at(timestamptz, uuid[]);
DROP TABLE stock_movements, stock_count_lines, stock_counts;
ALTER TABLE item_packagings DROP CONSTRAINT item_packagings_establishment_id_item_id_id_key;
DROP FUNCTION set_service_date(), service_day(timestamptz);
