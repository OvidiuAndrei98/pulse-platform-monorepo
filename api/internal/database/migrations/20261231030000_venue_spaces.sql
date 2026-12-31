-- +goose Up
ALTER TABLE venue_designs ADD CONSTRAINT venue_spaces_location CHECK (
    spec->>'schemaVersion' IS DISTINCT FROM '3' OR (
      spec#>>'{anchor,locationRevision}' IS NOT DISTINCT FROM location_revision::text
      AND spec @> '{"anchor":{"axes":"ENU","units":"m"}}'::jsonb
      AND jsonb_typeof(spec->'zones') IS NOT DISTINCT FROM 'array'
      AND jsonb_typeof(spec#>'{appearance,objects}') IS NOT DISTINCT FROM 'array'
      AND (NOT published OR (
        spec @> '{"confirmed":true}'::jsonb AND jsonb_array_length(spec->'zones') > 0
      ))
    )
);

-- +goose Down
ALTER TABLE venue_designs DROP CONSTRAINT venue_spaces_location;
