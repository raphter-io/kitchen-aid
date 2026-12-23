-- Up Migration
-- What the computed stock was just before the count, where it was counted, as known when
-- the count was recorded. Empty when nothing was known about the item there.
ALTER TABLE stock_count_lines ADD COLUMN expected_quantity numeric(14, 3);
CREATE INDEX stock_movements_source_idx ON stock_movements (source_id) WHERE source_id IS NOT NULL;

-- Down Migration
DROP INDEX stock_movements_source_idx;
ALTER TABLE stock_count_lines DROP COLUMN expected_quantity;
