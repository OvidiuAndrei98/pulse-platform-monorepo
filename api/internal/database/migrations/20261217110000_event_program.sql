-- +goose Up
-- NULL distinguishes a legacy interval from an organizer-confirmed single party.
ALTER TABLE events ADD COLUMN program jsonb
    CHECK (program IS NULL OR (jsonb_typeof(program) = 'object'
        AND program->>'mode' IN ('single','continuous','daily')
        AND jsonb_typeof(program->'sessions') = 'array'
        AND jsonb_array_length(program->'sessions') <= 128) IS TRUE);
ALTER TABLE ticket_types ADD COLUMN session_ids uuid[]
    CHECK (session_ids IS NULL OR (cardinality(session_ids) BETWEEN 1 AND 128
        AND array_position(session_ids,NULL) IS NULL));

-- One row per confirmed window. Retain expired windows for historical reads.
-- Status, permissions, the clock and ticket ownership are checked by the caller.
-- +goose StatementBegin
CREATE FUNCTION event_night_sessions(e events, d date DEFAULT NULL)
RETURNS TABLE(session_id uuid, night_date date, start_time timestamptz,
              end_time timestamptz, last_entry_at timestamptz)
LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT NULL::uuid, n.day, e.start_time, COALESCE(e.end_time,
           ((n.day + 1) + time '06:00') AT TIME ZONE 'Europe/Bucharest'), NULL::timestamptz
    FROM (SELECT ((e.start_time AT TIME ZONE 'Europe/Bucharest') - interval '6 hours')::date AS day) n
    WHERE (e.program IS NULL OR e.program->>'mode' = 'single')
      AND (d IS NULL OR n.day = d) AND (e.end_time IS NULL OR e.end_time > e.start_time)
    UNION ALL
    SELECT s.id, s.date, s."startTime", s."endTime", s."lastEntryAt"
    FROM jsonb_to_recordset(e.program->'sessions') AS s(
        id uuid, date date, "startTime" timestamptz, "endTime" timestamptz,
        "lastEntryAt" timestamptz, cancelled boolean)
    WHERE e.program->>'mode' IN ('continuous','daily') AND s.cancelled IS NOT TRUE
      AND s.id IS NOT NULL AND s.date IS NOT NULL AND (d IS NULL OR s.date = d)
      AND s."startTime" >= e.start_time AND s."endTime" <= e.end_time
      AND s."endTime" > s."startTime"
      AND (s."lastEntryAt" IS NULL OR (s."lastEntryAt" > s."startTime" AND s."lastEntryAt" <= s."endTime"))
      AND s.date IN (((s."startTime" AT TIME ZONE 'Europe/Bucharest') - interval '6 hours')::date,
                     (s."startTime" AT TIME ZONE 'Europe/Bucharest')::date)
$$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DO $$
BEGIN
    IF EXISTS (SELECT FROM events WHERE program IS NOT NULL)
       OR EXISTS (SELECT FROM ticket_types WHERE session_ids IS NOT NULL) THEN
        RAISE EXCEPTION 'Cannot remove saved event programs or ticket access rights';
    END IF;
END $$;
-- +goose StatementEnd
DROP FUNCTION event_night_sessions(events,date);
ALTER TABLE ticket_types DROP COLUMN session_ids;
ALTER TABLE events DROP COLUMN program;
