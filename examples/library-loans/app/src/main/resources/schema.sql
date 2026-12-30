CREATE TABLE IF NOT EXISTS members (
    id      UUID PRIMARY KEY,
    name    VARCHAR(200) NOT NULL,
    type    VARCHAR(10)  NOT NULL CHECK (type IN ('child', 'adult', 'staff')),
    blocked BOOLEAN      NOT NULL
);

CREATE TABLE IF NOT EXISTS loans (
    id          UUID PRIMARY KEY,
    member_id   UUID NOT NULL REFERENCES members (id),
    book_id     UUID NOT NULL, -- a book of Catalog, so no foreign key
    borrowed_on DATE NOT NULL,
    due_on      DATE NOT NULL,
    returned_on DATE
);
CREATE INDEX IF NOT EXISTS loans_member ON loans (member_id);
CREATE INDEX IF NOT EXISTS loans_book ON loans (book_id);

CREATE TABLE IF NOT EXISTS fines (
    id        UUID PRIMARY KEY,
    member_id UUID           NOT NULL REFERENCES members (id),
    amount    NUMERIC(10, 2) NOT NULL,
    paid      BOOLEAN        NOT NULL
);
CREATE INDEX IF NOT EXISTS fines_member ON fines (member_id);

-- One row per book, locked while a loan of it is saved.
CREATE TABLE IF NOT EXISTS book_locks (
    book_id UUID PRIMARY KEY
);
