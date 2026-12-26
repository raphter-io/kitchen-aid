-- Up Migration

-- Received: nothing more of it is expected.
ALTER TABLE purchase_orders DROP CONSTRAINT purchase_orders_status_check;
ALTER TABLE purchase_orders
  ADD COLUMN received_at timestamptz,
  ADD CONSTRAINT purchase_orders_status_check
    CHECK (status IN ('draft', 'sent', 'received', 'cancelled')),
  ADD CONSTRAINT purchase_orders_received_check
    CHECK ((status = 'received') = (received_at IS NOT NULL)
      AND (status <> 'received' OR sent_at IS NOT NULL));

-- What arrived of a line is the sum of its movements, cancellations included.
ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_source_type_check;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_source_type_check
  CHECK (source_type IN ('stock_count', 'purchase_order_line'));

-- Down Migration
UPDATE stock_movements SET source_type = NULL, source_id = NULL
  WHERE source_type = 'purchase_order_line';
ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_source_type_check;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_source_type_check
  CHECK (source_type IN ('stock_count'));
ALTER TABLE purchase_orders DROP CONSTRAINT purchase_orders_received_check;
ALTER TABLE purchase_orders DROP COLUMN received_at;
UPDATE purchase_orders SET status = 'sent' WHERE status = 'received';
ALTER TABLE purchase_orders DROP CONSTRAINT purchase_orders_status_check;
ALTER TABLE purchase_orders ADD CONSTRAINT purchase_orders_status_check
  CHECK (status IN ('draft', 'sent', 'cancelled'));
