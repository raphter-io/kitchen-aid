-- Up Migration

-- How an item is made. It bears the name of the item.
CREATE TABLE recipes (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  establishment_id uuid NOT NULL,
  item_id uuid NOT NULL,
  -- False for a dish that is served at once: making it only takes its ingredients out.
  is_stocked boolean NOT NULL DEFAULT true,
  revision integer NOT NULL DEFAULT 1, -- the one in use
  archived_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (establishment_id, id),
  FOREIGN KEY (establishment_id, item_id) REFERENCES items (establishment_id, id)
);
CREATE UNIQUE INDEX recipes_item_key ON recipes (item_id) WHERE archived_at IS NULL;

-- What the recipe said at a given time. Changing it adds a revision: what was made before
-- keeps the one it was made with.
CREATE TABLE recipe_revisions (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  establishment_id uuid NOT NULL,
  recipe_id uuid NOT NULL,
  number integer NOT NULL,
  yield_quantity numeric(14, 3) NOT NULL CHECK (yield_quantity > 0), -- in the item's base unit
  method text,
  actor_id uuid NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('user', 'agent')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (recipe_id, number),
  UNIQUE (establishment_id, id),
  FOREIGN KEY (establishment_id, recipe_id) REFERENCES recipes (establishment_id, id)
);
ALTER TABLE recipes ADD CONSTRAINT recipes_revision_fkey
  FOREIGN KEY (id, revision) REFERENCES recipe_revisions (recipe_id, number)
  DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE recipe_lines (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  establishment_id uuid NOT NULL,
  revision_id uuid NOT NULL,
  position smallint NOT NULL,
  item_id uuid NOT NULL,
  -- As it was said, in a packaging or in a unit...
  entered_quantity numeric(14, 3) NOT NULL CHECK (entered_quantity > 0),
  packaging_id uuid,
  entered_unit_code text REFERENCES units,
  loss_percent numeric(5, 2) NOT NULL DEFAULT 0 CHECK (loss_percent >= 0 AND loss_percent < 100),
  -- ...and in the base unit of the item: what goes into the dish, and what leaves the stock.
  net_quantity numeric(14, 3) NOT NULL CHECK (net_quantity > 0),
  gross_quantity numeric(14, 3) NOT NULL CHECK (gross_quantity >= net_quantity),
  UNIQUE (revision_id, position),
  FOREIGN KEY (establishment_id, revision_id) REFERENCES recipe_revisions (establishment_id, id),
  FOREIGN KEY (establishment_id, item_id) REFERENCES items (establishment_id, id),
  FOREIGN KEY (establishment_id, item_id, packaging_id)
    REFERENCES item_packagings (establishment_id, item_id, id),
  CHECK ((packaging_id IS NULL) <> (entered_unit_code IS NULL))
);
CREATE INDEX recipe_lines_item_idx ON recipe_lines (item_id);

CREATE TRIGGER touch_row BEFORE UPDATE ON recipes FOR EACH ROW EXECUTE FUNCTION touch_row();

ALTER TABLE recipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE recipe_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE recipe_lines ENABLE ROW LEVEL SECURITY;
CREATE POLICY same_establishment ON recipes
  USING (establishment_id = current_establishment_id());
CREATE POLICY same_establishment ON recipe_revisions
  USING (establishment_id = current_establishment_id());
CREATE POLICY same_establishment ON recipe_lines
  USING (establishment_id = current_establishment_id());

GRANT SELECT, INSERT, UPDATE ON recipes TO catalog_app;
-- What a recipe said is never rewritten.
GRANT SELECT, INSERT ON recipe_revisions, recipe_lines TO catalog_app;

-- Down Migration
ALTER TABLE recipes DROP CONSTRAINT recipes_revision_fkey;
DROP TABLE recipe_lines, recipe_revisions, recipes;
