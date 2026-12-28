-- Up Migration

CREATE TABLE accounts (
  id text PRIMARY KEY,
  name text NOT NULL,
  -- Where money enters the system. Its balance is negative: what it owes to the others.
  is_source boolean NOT NULL DEFAULT false,
  balance_cents bigint NOT NULL DEFAULT 0,
  version integer NOT NULL DEFAULT 0,
  CHECK (is_source OR balance_cents >= 0)
);

-- Double entry: each transaction takes from one account and gives to another. Never updated.
CREATE TABLE entries (
  transaction_id uuid NOT NULL,
  account_id text NOT NULL REFERENCES accounts,
  amount_cents bigint NOT NULL CHECK (amount_cents <> 0),
  booked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (transaction_id, account_id)
);

-- The database refuses a transaction that creates or destroys money, whatever the code does.
CREATE FUNCTION check_transaction_adds_up() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT sum(amount_cents) FROM entries WHERE transaction_id = NEW.transaction_id) <> 0 THEN
    RAISE EXCEPTION 'Transaction % does not add up to zero', NEW.transaction_id;
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER entries_add_up AFTER INSERT ON entries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_transaction_adds_up();

CREATE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Entries are never changed. Book a transaction that corrects them.';
END $$;

CREATE TRIGGER entries_are_final BEFORE UPDATE OR DELETE ON entries
  FOR EACH ROW EXECUTE FUNCTION refuse_change();
