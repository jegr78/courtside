CREATE TABLE mail_relay_pace (
    id           smallint PRIMARY KEY CHECK (id = 1),
    next_slot_at timestamptz
);

INSERT INTO mail_relay_pace (id) VALUES (1);
