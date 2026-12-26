-- Up Migration

-- Nothing was recorded there yet. A gram costs a fraction of a cent: same decimals as prices.
ALTER TABLE stock_movements ALTER COLUMN unit_cost TYPE numeric(18, 8);

-- What one base unit of each item costs at a given time, before VAT:
-- last_paid: by the last delivery that kept a cost, unless it was cancelled.
-- supplier_price: at the supplier it is ordered from, otherwise where it was priced last. In a
-- product, the packaging on the invoice tells the price, as in current_supplier_prices.
CREATE FUNCTION item_costs(moment timestamptz, only_items uuid[])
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

-- Down Migration
DROP FUNCTION item_costs(timestamptz, uuid[]);
ALTER TABLE stock_movements ALTER COLUMN unit_cost TYPE numeric(14, 4);
