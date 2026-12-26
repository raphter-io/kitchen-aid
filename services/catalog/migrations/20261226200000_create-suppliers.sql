-- Up Migration
CREATE TABLE suppliers (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  establishment_id uuid NOT NULL,
  name text NOT NULL,
  website_url text CHECK (website_url ~ '^https?://'),
  takes_orders_online boolean NOT NULL DEFAULT false, -- on that website
  delivery_days smallint[] NOT NULL DEFAULT '{}', -- 1 is Monday, 7 is Sunday
  note text,
  archived_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (establishment_id, id),
  CHECK (delivery_days <@ '{1,2,3,4,5,6,7}'),
  CONSTRAINT suppliers_online_orders_need_website
    CHECK (website_url IS NOT NULL OR NOT takes_orders_online)
);
CREATE UNIQUE INDEX suppliers_name_key ON suppliers (establishment_id, name_key(name))
  WHERE archived_at IS NULL;

-- Whom to talk to: the sales representative, the office, the driver.
CREATE TABLE supplier_contacts (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  establishment_id uuid NOT NULL,
  supplier_id uuid NOT NULL,
  name text NOT NULL,
  role text,
  phone text,
  email text,
  takes_orders_by text[] NOT NULL DEFAULT '{}',
  note text,
  position smallint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (establishment_id, supplier_id) REFERENCES suppliers (establishment_id, id),
  CHECK (takes_orders_by <@ '{email,phone}'),
  CHECK (email IS NOT NULL OR NOT 'email' = ANY (takes_orders_by)),
  CHECK (phone IS NOT NULL OR NOT 'phone' = ANY (takes_orders_by))
);
CREATE INDEX supplier_contacts_supplier_idx ON supplier_contacts (supplier_id);

CREATE TRIGGER touch_row BEFORE UPDATE ON suppliers FOR EACH ROW EXECUTE FUNCTION touch_row();

ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE supplier_contacts ENABLE ROW LEVEL SECURITY;
CREATE POLICY same_establishment ON suppliers USING (establishment_id = current_establishment_id());
CREATE POLICY same_establishment ON supplier_contacts
  USING (establishment_id = current_establishment_id());

GRANT SELECT, INSERT, UPDATE ON suppliers TO catalog_app;
-- Contacts are people: once removed, nothing of them is kept.
GRANT SELECT, INSERT, UPDATE, DELETE ON supplier_contacts TO catalog_app;

-- Down Migration
DROP TABLE supplier_contacts, suppliers;
