-- +goose Up
-- events.city is the venue's product city in Romania. Older rows can contain
-- the place provider's spelling or a Bucharest sector.
-- +goose StatementBegin
CREATE FUNCTION home_venue_city_key(venue_city text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
    WITH normalized AS (
        SELECT regexp_replace(
            btrim(regexp_replace(
                lower(translate(normalize(venue_city, NFC), 'ăâîșşțţĂÂÎȘŞȚŢ', 'aaissttaaisstt')),
                '[[:space:],-]+', ' ', 'g')),
            '^municipiul ', '') AS name
    )
    SELECT CASE
        WHEN name IN ('bucharest', 'bucuresti')
          OR name ~ '^(bucuresti |bucharest )?sector(ul)? ?[1-6]$'
          OR name ~ '^sector(ul)? ?[1-6] (bucuresti|bucharest)$' THEN 'bucuresti'
        WHEN name IN ('cluj', 'cluj napoca') THEN 'cluj-napoca'
        ELSE name
    END FROM normalized
$$;
-- +goose StatementEnd

CREATE TABLE user_home_genres (
    user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    genres text[] NOT NULL CHECK (
        coalesce(array_ndims(genres), 1) = 1 AND cardinality(genres) <= 4
        AND array_position(genres, NULL) IS NULL
    )
);

-- +goose Down
-- Clients can return to the previous Home while this additive schema stays in place.
LOCK TABLE user_home_genres IN ACCESS EXCLUSIVE MODE;
-- +goose StatementBegin
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM user_home_genres) THEN
        RAISE EXCEPTION 'HOME_GENRES_ROLLBACK_REQUIRES_ARCHIVE';
    END IF;
END $$;
-- +goose StatementEnd
DROP TABLE user_home_genres;
DROP FUNCTION home_venue_city_key(text);
