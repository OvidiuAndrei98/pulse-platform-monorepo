-- +goose Up
-- Existing V1 payloads and authors remain untouched. This constraint also
-- protects against writing a V2 snapshot against the wrong address revision.
ALTER TABLE venue_designs ADD CONSTRAINT venue_geometry_location CHECK (
    spec->>'schemaVersion' IS DISTINCT FROM '2' OR (
      spec#>>'{anchor,locationRevision}' IS NOT DISTINCT FROM location_revision::text
      AND spec @> '{"anchor":{"axes":"ENU","units":"m"}}'::jsonb
      AND jsonb_typeof(spec->'zones') IS NOT DISTINCT FROM 'array'
      AND (NOT published OR (
        spec @> '{"confirmed":true}'::jsonb AND jsonb_array_length(spec->'zones') > 0
      ))
    )
);

CREATE INDEX venue_published_history ON venue_designs (venue_id, location_revision, version DESC)
    WHERE published;

-- +goose Down
-- A rollback disables the additional checks without deleting any designs.
DROP INDEX venue_published_history;
ALTER TABLE venue_designs DROP CONSTRAINT venue_geometry_location;
