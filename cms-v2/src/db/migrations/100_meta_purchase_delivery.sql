-- No historical backfill: old events need reconciliation before replay.
ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS marketing_consent BOOLEAN;

CREATE TABLE IF NOT EXISTS meta_purchase_deliveries (
  order_id INTEGER PRIMARY KEY REFERENCES payment_orders(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL UNIQUE,
  event_time TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'retry', 'sending', 'sent', 'blocked', 'expired', 'skipped')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  claim_token TEXT,
  claimed_until TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS meta_purchase_deliveries_due_idx
  ON meta_purchase_deliveries (next_attempt_at) WHERE status IN ('pending', 'retry', 'sending');
