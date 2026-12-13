-- The site page the checkout started from, e.g. /courses/acca-courses-combo-pack.
-- Sales shows it as the conversion page, named from site_urls.tracking_name.
ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS checkout_page_path TEXT;

-- The price the student picked for each combo paper, keyed by Zenler course id, e.g. {"12926": 32}.
-- Fulfilment enrols each paper on that price's Zenler plan, never on the combo shell's plan.
ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS combo_paper_price_ids JSONB;
