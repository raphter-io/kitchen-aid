-- Up Migration

-- What a supplier really sells for an item of the kitchen: "Sysco, 75 cl bottle" for soy sauce.
CREATE TABLE supplier_products (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  establishment_id uuid NOT NULL,
  supplier_id uuid NOT NULL,
  item_id uuid NOT NULL,
  label text NOT NULL, -- what the supplier calls it
  brand text,
  reference text,      -- the supplier's own code
  ean text CHECK (ean ~ '^\d{8,14}$'),
  is_preferred boolean NOT NULL DEFAULT false, -- the one ordered for this item
  archived_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (establishment_id, id),
  FOREIGN KEY (establishment_id, supplier_id) REFERENCES suppliers (establishment_id, id),
  FOREIGN KEY (establishment_id, item_id) REFERENCES items (establishment_id, id)
);
CREATE INDEX supplier_products_item_idx ON supplier_products (item_id);
CREATE INDEX supplier_products_supplier_idx ON supplier_products (supplier_id);
CREATE UNIQUE INDEX supplier_products_reference_key ON supplier_products
  (supplier_id, lower(reference)) WHERE archived_at IS NULL;
CREATE UNIQUE INDEX supplier_products_preferred_key ON supplier_products (item_id)
  WHERE is_preferred;

-- How the supplier sells and invoices it: ordered by the box of 6, invoiced by the bottle.
-- The list is always saved whole, which is what keeps labels distinct.
CREATE TABLE supplier_product_packagings (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  establishment_id uuid NOT NULL,
  product_id uuid NOT NULL,
  position smallint NOT NULL,
  label text NOT NULL,
  base_quantity numeric(14, 3) NOT NULL CHECK (base_quantity > 0), -- in the item's base unit
  is_ordered boolean NOT NULL DEFAULT true,
  order_multiple numeric(14, 3) NOT NULL DEFAULT 1 CHECK (order_multiple > 0),
  min_order numeric(14, 3) CHECK (min_order > 0),
  is_invoice_unit boolean NOT NULL DEFAULT false,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (establishment_id, id),
  FOREIGN KEY (establishment_id, product_id) REFERENCES supplier_products (establishment_id, id)
);
CREATE INDEX supplier_product_packagings_product_idx ON supplier_product_packagings (product_id);

-- Before VAT. Never changed: a new price is a new row, and for the same day the last one wins.
CREATE TABLE supplier_prices (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  establishment_id uuid NOT NULL,
  packaging_id uuid NOT NULL,
  price numeric(14, 4) NOT NULL CHECK (price > 0),
  -- What the packaging held at that price: a box that shrinks does not rewrite the past.
  base_quantity numeric(14, 3) NOT NULL CHECK (base_quantity > 0),
  -- Of one base unit. Many decimals: a gram of flour costs a fraction of a cent.
  unit_price numeric(18, 8) NOT NULL GENERATED ALWAYS AS (price / base_quantity) STORED,
  valid_from date NOT NULL,
  source text NOT NULL CHECK (source IN ('entered', 'price_list', 'invoice')),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  actor_id uuid NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('user', 'agent')),
  FOREIGN KEY (establishment_id, packaging_id)
    REFERENCES supplier_product_packagings (establishment_id, id)
);
CREATE INDEX supplier_prices_packaging_idx ON supplier_prices (packaging_id, valid_from, id);

CREATE TRIGGER touch_row BEFORE UPDATE ON supplier_products
  FOR EACH ROW EXECUTE FUNCTION touch_row();

ALTER TABLE supplier_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE supplier_product_packagings ENABLE ROW LEVEL SECURITY;
ALTER TABLE supplier_prices ENABLE ROW LEVEL SECURITY;
CREATE POLICY same_establishment ON supplier_products
  USING (establishment_id = current_establishment_id());
CREATE POLICY same_establishment ON supplier_product_packagings
  USING (establishment_id = current_establishment_id());
CREATE POLICY same_establishment ON supplier_prices
  USING (establishment_id = current_establishment_id());

-- Today's price of each packaging, and the one before. A price stops applying when its
-- packaging no longer holds the same quantity.
--
-- is_reference: the packaging that tells the price of the product. The one on the invoice,
-- since that is what gets paid, otherwise the one priced last.
--
-- security_invoker: the rows stay those of the establishment that is asking.
CREATE VIEW current_supplier_prices WITH (security_invoker) AS
  SELECT p.establishment_id, p.product_id, p.id AS packaging_id,
    today.price, today.unit_price, today.valid_from, earlier.unit_price AS previous_unit_price,
    row_number() OVER (PARTITION BY p.product_id
      ORDER BY p.is_invoice_unit DESC, today.valid_from DESC, today.id DESC) = 1 AS is_reference
  FROM supplier_product_packagings p
  JOIN LATERAL (
    SELECT * FROM supplier_prices x
    WHERE x.packaging_id = p.id AND x.base_quantity = p.base_quantity
      AND x.valid_from <= service_day(now())
    ORDER BY x.valid_from DESC, x.id DESC LIMIT 1
  ) today ON true
  LEFT JOIN LATERAL (
    SELECT * FROM supplier_prices x
    WHERE x.packaging_id = p.id AND x.valid_from < today.valid_from
    ORDER BY x.valid_from DESC, x.id DESC LIMIT 1
  ) earlier ON true
  WHERE p.archived_at IS NULL;

GRANT SELECT, INSERT, UPDATE ON supplier_products, supplier_product_packagings TO catalog_app;
GRANT SELECT, INSERT ON supplier_prices TO catalog_app;
GRANT SELECT ON current_supplier_prices TO catalog_app;

-- Down Migration
DROP VIEW current_supplier_prices;
DROP TABLE supplier_prices, supplier_product_packagings, supplier_products;
