-- +goose Up
ALTER TABLE user_home_genres
    ADD COLUMN large_genre_id text,
    ADD COLUMN customized boolean NOT NULL DEFAULT false,
    ADD CONSTRAINT user_home_genres_selection CHECK (
        cardinality(genres) BETWEEN 2 AND 4 AND array_lower(genres, 1) = 1
        AND genres[1] <> ALL(genres[2:4])
        AND (cardinality(genres) < 3 OR genres[2] <> ALL(genres[3:4]))
        AND (cardinality(genres) < 4 OR genres[3] <> genres[4])
    ) NOT VALID,
    ADD CONSTRAINT user_home_genres_large_selected CHECK (
        large_genre_id IS NULL OR large_genre_id = ANY(genres)
    );

-- +goose Down
ALTER TABLE user_home_genres
    DROP CONSTRAINT user_home_genres_large_selected,
    DROP CONSTRAINT user_home_genres_selection,
    DROP COLUMN customized,
    DROP COLUMN large_genre_id;
