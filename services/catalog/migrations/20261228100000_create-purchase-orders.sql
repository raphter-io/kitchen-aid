-- Up Migration

-- An order to one supplier. The app prepares it, a person sends it.
CREATE TABLE purchase_orders (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  establishment_id uuid NOT NULL,
  supplier_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'cancelled')),
  expected_on date, -- the delivery that is hoped for
  note text,        -- for the supplier
  sent_at timestamptz,
  sent_by uuid,
  sent_through text CHECK (sent_through IN ('website', 'email', 'phone')),
  -- Who prepared it.
  actor_id uuid NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('user', 'agent')),
  version integer NOT NULL DEFAULT 1,
  -- To the millisecond, like the cursors of the lists.
  created_at timestamptz NOT NULL DEFAULT date_trunc('milliseconds', now()),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (establishment_id, id),
  FOREIGN KEY (establishment_id, supplier_id) REFERENCES suppliers (establishment_id, id),
  CHECK ((sent_at IS NULL) = (sent_by IS NULL) AND (sent_at IS NULL) = (sent_through IS NULL)),
  CHECK (CASE status WHEN 'draft' THEN sent_at IS NULL WHEN 'sent' THEN sent_at IS NOT NULL
         ELSE true END)
);
CREATE INDEX purchase_orders_created_at_idx ON purchase_orders (establishment_id, created_at);
CREATE INDEX purchase_orders_supplier_idx ON purchase_orders (supplier_id);

CREATE TABLE purchase_order_lines (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  establishment_id uuid NOT NULL,
  order_id uuid NOT NULL,
  position smallint NOT NULL,
  packaging_id uuid NOT NULL,
  quantity numeric(14, 3) NOT NULL CHECK (quantity > 0), -- of that packaging
  -- What was ordered, kept when the order is sent. A draft follows the supplier's sheet.
  packaging_label text,
  base_quantity numeric(14, 3), -- held by one packaging
  price numeric(14, 4),         -- of one packaging, empty when it was unknown
  UNIQUE (order_id, packaging_id),
  FOREIGN KEY (establishment_id, order_id) REFERENCES purchase_orders (establishment_id, id),
  FOREIGN KEY (establishment_id, packaging_id)
    REFERENCES supplier_product_packagings (establishment_id, id),
  CHECK ((packaging_label IS NULL) = (base_quantity IS NULL))
);
CREATE INDEX purchase_order_lines_packaging_idx ON purchase_order_lines (packaging_id);

CREATE TRIGGER touch_row BEFORE UPDATE ON purchase_orders
  FOR EACH ROW EXECUTE FUNCTION touch_row();

ALTER TABLE purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_order_lines ENABLE ROW LEVEL SECURITY;
CREATE POLICY same_establishment ON purchase_orders
  USING (establishment_id = current_establishment_id());
CREATE POLICY same_establishment ON purchase_order_lines
  USING (establishment_id = current_establishment_id());

GRANT SELECT, INSERT, UPDATE ON purchase_orders TO catalog_app;
-- The lines of a draft are replaced as a whole.
GRANT SELECT, INSERT, UPDATE, DELETE ON purchase_order_lines TO catalog_app;

-- Down Migration
DROP TABLE purchase_order_lines, purchase_orders;
