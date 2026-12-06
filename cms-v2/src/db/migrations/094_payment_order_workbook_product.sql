-- Workbook purchases enrol the paper's notes course. These columns keep the
-- interactive-workbook name and page so student emails do not fall back to notes.
ALTER TABLE payment_orders
  ADD COLUMN IF NOT EXISTS product_kind TEXT;

ALTER TABLE payment_orders
  ADD COLUMN IF NOT EXISTS product_path TEXT;
