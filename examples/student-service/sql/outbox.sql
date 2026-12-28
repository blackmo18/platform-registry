-- The outbox: messages saved with a student and still to be sent. In the same database as students.
CREATE TABLE outbox (
  id            uuid PRIMARY KEY,
  channel       text NOT NULL CHECK (channel IN ('student-events', 'student-changed', 'registration-notice')),
  payload       jsonb NOT NULL,
  attempts      integer NOT NULL DEFAULT 0,
  next_try_at   timestamptz NOT NULL DEFAULT now(),
  claimed_until timestamptz,
  last_error    text,
  failed        boolean NOT NULL DEFAULT false
);
CREATE INDEX outbox_due ON outbox (next_try_at) WHERE NOT failed;
