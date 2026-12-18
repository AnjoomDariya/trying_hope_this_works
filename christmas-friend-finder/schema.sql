-- Christmas Friend Finder Database Schema (Neon PostgreSQL)

CREATE TABLE IF NOT EXISTS Participants (
    participant_id SERIAL PRIMARY KEY,
    participant_name VARCHAR(100) NOT NULL,
    has_drawn BOOLEAN NOT NULL DEFAULT FALSE,
    is_available BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_participant_name UNIQUE (participant_name)
);

-- Enforce case-insensitive uniqueness at the database level
CREATE UNIQUE INDEX IF NOT EXISTS uq_participants_name_lower
    ON Participants (LOWER(participant_name));

CREATE INDEX IF NOT EXISTS idx_participants_pool
    ON Participants (is_available, has_drawn);

CREATE TABLE IF NOT EXISTS Friend_Assignments (
    assignment_id SERIAL PRIMARY KEY,
    giver_id INT NOT NULL,
    receiver_id INT NOT NULL,
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_giver UNIQUE (giver_id),
    CONSTRAINT uq_receiver UNIQUE (receiver_id),
    CONSTRAINT fk_assignments_giver
        FOREIGN KEY (giver_id) REFERENCES Participants(participant_id)
        ON DELETE CASCADE,
    CONSTRAINT fk_assignments_receiver
        FOREIGN KEY (receiver_id) REFERENCES Participants(participant_id)
        ON DELETE CASCADE,
    CONSTRAINT chk_no_self_assignment CHECK (giver_id <> receiver_id)
);

CREATE OR REPLACE VIEW Available_Participants AS
SELECT participant_id, participant_name
FROM Participants
WHERE is_available = TRUE;
