-- Up Migration

CREATE TABLE payments (
  id uuid PRIMARY KEY,
  idempotency_key uuid NOT NULL UNIQUE,
  from_account text NOT NULL,
  to_account text NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'completed', 'refused')),
  reason text,
  event_id uuid NOT NULL REFERENCES outbox (event_id) DEFERRABLE INITIALLY DEFERRED,
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- When the ledger decided, and when this service heard about it.
  decided_at timestamptz,
  finished_at timestamptz,
  CHECK (from_account <> to_account)
);
CREATE INDEX payments_recent ON payments (requested_at DESC);

-- Copy of the balances in the ledger, built only from its events.
CREATE TABLE accounts (
  id text PRIMARY KEY,
  name text NOT NULL,
  balance_cents bigint NOT NULL,
  version integer NOT NULL
);
