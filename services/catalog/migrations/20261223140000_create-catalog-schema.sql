-- Up Migration

-- Same rules as in the identity database: the service runs as catalog_app, which only
-- sees the rows of the establishment set for its transaction.
CREATE FUNCTION current_establishment_id() RETURNS uuid LANGUAGE sql STABLE
  RETURN nullif(current_setting('app.establishment_id', true), '')::uuid;

CREATE FUNCTION touch_row() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  NEW.version := OLD.version + 1;
  RETURN NEW;
END $$;

CREATE TABLE processed_events (
  event_id uuid PRIMARY KEY,
  event_type text NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now()
);

-- Reference data, the same for everyone. Labels are shown to users.

-- factor: how many grams or milliliters one unit is worth. Empty for counted units:
-- a piece and a portion do not convert into each other.
CREATE TABLE units (
  code text PRIMARY KEY,
  label text NOT NULL,
  dimension text NOT NULL CHECK (dimension IN ('mass', 'volume', 'count')),
  factor numeric(12, 3) CHECK (factor > 0),
  position smallint NOT NULL,
  CHECK ((dimension = 'count') = (factor IS NULL))
);
INSERT INTO units (code, label, dimension, factor, position) VALUES
  ('g', 'gramme', 'mass', 1, 1),
  ('kg', 'kilogramme', 'mass', 1000, 2),
  ('ml', 'millilitre', 'volume', 1, 3),
  ('cl', 'centilitre', 'volume', 10, 4),
  ('l', 'litre', 'volume', 1000, 5),
  ('pc', 'pièce', 'count', NULL, 6),
  ('portion', 'portion', 'count', NULL, 7);

CREATE TABLE vat_rates (
  code text PRIMARY KEY,
  country char(2) NOT NULL,
  percentage numeric(5, 2) NOT NULL CHECK (percentage >= 0)
);
INSERT INTO vat_rates (code, country, percentage) VALUES
  ('fr-5.5', 'FR', 5.5),
  ('fr-10', 'FR', 10),
  ('fr-20', 'FR', 20);

-- Copied into each new establishment, which then changes its own list freely.
CREATE TABLE starter_categories (
  name text PRIMARY KEY,
  position smallint NOT NULL
);
INSERT INTO starter_categories (position, name) VALUES
  (1, 'Fruits et légumes'),
  (2, 'Viandes et volailles'),
  (3, 'Poissons et fruits de mer'),
  (4, 'Crémerie et œufs'),
  (5, 'Épicerie'),
  (6, 'Surgelés'),
  (7, 'Pains et pâtisseries'),
  (8, 'Boissons'),
  (9, 'Préparations maison'),
  (10, 'Emballages et entretien');

-- Copies of what identity owns, received as events. The other tables do not require them
-- to exist: a copy can arrive after the first action in a new establishment.

CREATE TABLE establishment_replicas (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  timezone text NOT NULL,
  service_day_cutoff time NOT NULL,
  version integer NOT NULL
);

CREATE TABLE user_replicas (
  establishment_id uuid NOT NULL,
  user_id uuid NOT NULL,
  display_name text NOT NULL,
  version integer NOT NULL,
  PRIMARY KEY (establishment_id, user_id)
);

-- What the establishment owns. UNIQUE (establishment_id, id) lets other tables require a
-- row of the same establishment.

CREATE TABLE categories (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  establishment_id uuid NOT NULL,
  name text NOT NULL,
  position smallint NOT NULL DEFAULT 0,
  archived_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (establishment_id, id)
);
CREATE UNIQUE INDEX categories_name_key ON categories (establishment_id, lower(name))
  WHERE archived_at IS NULL;

-- Everything is an item, bought or made. Its stock is computed, never stored here.
CREATE TABLE items (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  establishment_id uuid NOT NULL,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('purchased', 'produced')),
  category_id uuid,
  base_unit_code text NOT NULL REFERENCES units, -- every quantity of the item is kept in it
  vat_rate_code text REFERENCES vat_rates,
  min_stock numeric(14, 3) CHECK (min_stock >= 0),   -- below it, an alert
  par_level numeric(14, 3) CHECK (par_level >= 0),   -- what a new order aims for
  shelf_life_days integer CHECK (shelf_life_days >= 0),
  density numeric(8, 4) CHECK (density > 0),         -- kilograms per liter
  piece_weight numeric(12, 3) CHECK (piece_weight > 0), -- grams, on average
  archived_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (establishment_id, id),
  FOREIGN KEY (establishment_id, category_id) REFERENCES categories (establishment_id, id)
);
CREATE UNIQUE INDEX items_name_key ON items (establishment_id, lower(name))
  WHERE archived_at IS NULL;
CREATE INDEX items_category_idx ON items (establishment_id, category_id);

-- How the kitchen handles an item: 1 "plaquette" of butter = 250 g.
CREATE TABLE item_packagings (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  establishment_id uuid NOT NULL,
  item_id uuid NOT NULL,
  label text NOT NULL,
  base_quantity numeric(14, 3) NOT NULL CHECK (base_quantity > 0), -- in the item's base unit
  is_count_default boolean NOT NULL DEFAULT false, -- offered first when counting
  archived_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (establishment_id, item_id) REFERENCES items (establishment_id, id)
);
CREATE UNIQUE INDEX item_packagings_label_key ON item_packagings (item_id, lower(label))
  WHERE archived_at IS NULL;
CREATE UNIQUE INDEX item_packagings_count_default_key ON item_packagings (item_id)
  WHERE is_count_default AND archived_at IS NULL;

-- Other names of an item, for voice, invoices and agents.
CREATE TABLE item_aliases (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  establishment_id uuid NOT NULL,
  item_id uuid NOT NULL,
  alias text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (establishment_id, item_id) REFERENCES items (establishment_id, id)
);
CREATE UNIQUE INDEX item_aliases_alias_key ON item_aliases (establishment_id, lower(alias));
CREATE INDEX item_aliases_item_idx ON item_aliases (item_id);

CREATE TABLE storage_zones (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  establishment_id uuid NOT NULL,
  name text NOT NULL,
  zone_type text NOT NULL CHECK (zone_type IN ('chilled', 'frozen', 'dry')),
  parent_zone_id uuid CHECK (parent_zone_id <> id), -- "freezer 2, top basket"
  archived_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (establishment_id, id),
  FOREIGN KEY (establishment_id, parent_zone_id) REFERENCES storage_zones (establishment_id, id)
);
CREATE UNIQUE INDEX storage_zones_name_key
  ON storage_zones (establishment_id, parent_zone_id, lower(name)) NULLS NOT DISTINCT
  WHERE archived_at IS NULL;

CREATE TABLE item_storage_zones (
  establishment_id uuid NOT NULL,
  item_id uuid NOT NULL,
  zone_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (item_id, zone_id),
  FOREIGN KEY (establishment_id, item_id) REFERENCES items (establishment_id, id),
  FOREIGN KEY (establishment_id, zone_id) REFERENCES storage_zones (establishment_id, id)
);
CREATE INDEX item_storage_zones_zone_idx ON item_storage_zones (zone_id);

CREATE TRIGGER touch_row BEFORE UPDATE ON categories FOR EACH ROW EXECUTE FUNCTION touch_row();
CREATE TRIGGER touch_row BEFORE UPDATE ON items FOR EACH ROW EXECUTE FUNCTION touch_row();
CREATE TRIGGER touch_row BEFORE UPDATE ON item_packagings FOR EACH ROW EXECUTE FUNCTION touch_row();
CREATE TRIGGER touch_row BEFORE UPDATE ON storage_zones FOR EACH ROW EXECUTE FUNCTION touch_row();

ALTER TABLE establishment_replicas ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_replicas ENABLE ROW LEVEL SECURITY;
ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE items ENABLE ROW LEVEL SECURITY;
ALTER TABLE item_packagings ENABLE ROW LEVEL SECURITY;
ALTER TABLE item_aliases ENABLE ROW LEVEL SECURITY;
ALTER TABLE storage_zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE item_storage_zones ENABLE ROW LEVEL SECURITY;

CREATE POLICY same_establishment ON establishment_replicas USING (id = current_establishment_id());
CREATE POLICY same_establishment ON user_replicas USING (establishment_id = current_establishment_id());
CREATE POLICY same_establishment ON categories USING (establishment_id = current_establishment_id());
CREATE POLICY same_establishment ON items USING (establishment_id = current_establishment_id());
CREATE POLICY same_establishment ON item_packagings USING (establishment_id = current_establishment_id());
CREATE POLICY same_establishment ON item_aliases USING (establishment_id = current_establishment_id());
CREATE POLICY same_establishment ON storage_zones USING (establishment_id = current_establishment_id());
CREATE POLICY same_establishment ON item_storage_zones USING (establishment_id = current_establishment_id());

-- No DELETE except for names and links: the rest is archived, since history points to it.
GRANT SELECT ON units, vat_rates, starter_categories TO catalog_app;
GRANT SELECT, INSERT ON processed_events TO catalog_app;
GRANT SELECT, INSERT, UPDATE ON
  establishment_replicas, user_replicas, categories, items, item_packagings, storage_zones
  TO catalog_app;
GRANT SELECT, INSERT, DELETE ON item_aliases, item_storage_zones TO catalog_app;

-- Down Migration
DROP TABLE item_storage_zones, storage_zones, item_aliases, item_packagings, items, categories,
  user_replicas, establishment_replicas, starter_categories, vat_rates, units, processed_events;
DROP FUNCTION touch_row(), current_establishment_id();
