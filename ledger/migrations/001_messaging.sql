-- Up Migration

-- Events that this service announces. See shared/src/outbox.ts.
CREATE TABLE outbox (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id uuid NOT NULL UNIQUE,
  topic text NOT NULL,
  key text NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);
CREATE INDEX outbox_waiting ON outbox (id) WHERE published_at IS NULL;

-- Events that this service has handled. See shared/src/inbox.ts.
CREATE TABLE inbox (
  event_id uuid PRIMARY KEY,
  handled_at timestamptz NOT NULL DEFAULT now(),
  duplicates integer NOT NULL DEFAULT 0
);

-- Messages that do not follow the contract.
CREATE TABLE dead_letters (
  topic text NOT NULL,
  partition integer NOT NULL,
  "offset" bigint NOT NULL,
  value text NOT NULL,
  error text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (topic, partition, "offset")
);
