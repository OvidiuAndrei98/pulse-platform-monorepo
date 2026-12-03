-- name: CreateUser :one
INSERT INTO users (username, email, password_hash, avatar_url, role, bio, is_active, google_id)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
RETURNING *;

-- name: GetUserByID :one
SELECT * FROM users WHERE id = $1 LIMIT 1;

-- name: GetUserByEmail :one
SELECT * FROM users WHERE email = $1 LIMIT 1;

-- name: GetUserByGoogleID :one
SELECT * FROM users WHERE google_id = $1 LIMIT 1;

-- name: LinkGoogleIdentity :one
UPDATE users
SET google_id = $2,
    avatar_url = COALESCE(NULLIF(avatar_url, ''), NULLIF(sqlc.arg(avatar_url)::TEXT, ''))
WHERE id = $1 AND is_active IS TRUE
  AND (google_id IS NULL OR google_id = $2)
RETURNING *;

-- name: PromoteUserToOrganizer :one
UPDATE users
SET role = 'organizer'
WHERE id = $1 AND role = 'user'
RETURNING *;

-- name: UpdateUserActivation :exec
UPDATE users SET is_active = $1 WHERE id = $2;

-- name: UpdateUserPassword :exec
UPDATE users SET password_hash = $1 WHERE id = $2;

-- name: UpdateUserProfile :one
UPDATE users
SET
    username   = COALESCE(NULLIF($2, ''), username),
    email      = COALESCE(NULLIF($3, ''), email),
    role       = COALESCE(NULLIF($4, ''), role),
    avatar_url = COALESCE(NULLIF($5, ''), avatar_url),
    bio        = COALESCE($6, bio),
    preferred_language = COALESCE(NULLIF(sqlc.arg(preferred_language)::TEXT, ''), preferred_language),
    show_attendance_publicly = COALESCE(sqlc.narg(show_attendance_publicly)::BOOLEAN, show_attendance_publicly)
WHERE id = $1
RETURNING id, username, email, role, avatar_url, bio, preferred_language, show_attendance_publicly, password_hash, created_at;

-- name: UpdateUserAvatar :one
UPDATE users
SET avatar_url = $2
WHERE id = $1
RETURNING *;

-- name: UpdateUserActivated :exec
UPDATE users
SET is_active = true
WHERE id = $1;
-- name: ListHiddenEventCategories :many
SELECT category FROM user_hidden_event_categories WHERE user_id = $1 ORDER BY category;

-- name: HideEventCategory :exec
INSERT INTO user_hidden_event_categories (user_id, category) VALUES ($1, UPPER($2)) ON CONFLICT DO NOTHING;

-- name: ShowEventCategory :exec
DELETE FROM user_hidden_event_categories WHERE user_id = $1 AND category = UPPER($2);

-- name: GetHomeGenres :one
SELECT genres, large_genre_id, customized FROM user_home_genres WHERE user_id = $1;

-- name: SaveHomeGenres :one
INSERT INTO user_home_genres (user_id, genres, large_genre_id, customized)
VALUES (sqlc.arg(user_id), sqlc.arg(genres),
        COALESCE(sqlc.narg(large_genre_id)::text,
                 CASE WHEN cardinality(sqlc.arg(genres)::text[]) = 3 THEN (sqlc.arg(genres)::text[])[2] END),
        sqlc.arg(customized))
ON CONFLICT (user_id) DO UPDATE SET
    genres = EXCLUDED.genres,
    large_genre_id = CASE
        WHEN NOT EXCLUDED.customized AND user_home_genres.large_genre_id = ANY(EXCLUDED.genres)
        THEN user_home_genres.large_genre_id ELSE EXCLUDED.large_genre_id END,
    customized = user_home_genres.customized OR EXCLUDED.customized
RETURNING genres, large_genre_id, customized;

-- name: GetUserBillingDetails :one
SELECT user_id, billing_type, name, tax_id, registration_number, address, city, county, sector, country, updated_at
FROM user_billing_details
WHERE user_id = $1;

-- name: UpsertUserBillingDetails :one
INSERT INTO user_billing_details (
    user_id, billing_type, name, tax_id, registration_number, address, city, county, sector, country
) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
ON CONFLICT (user_id) DO UPDATE SET
    billing_type = EXCLUDED.billing_type,
    name = EXCLUDED.name,
    tax_id = EXCLUDED.tax_id,
    registration_number = EXCLUDED.registration_number,
    address = EXCLUDED.address,
    city = EXCLUDED.city,
    county = EXCLUDED.county,
    sector = EXCLUDED.sector,
    country = EXCLUDED.country,
    updated_at = CURRENT_TIMESTAMP
RETURNING user_id, billing_type, name, tax_id, registration_number, address, city, county, sector, country, updated_at;

-- name: DeleteUserBillingDetails :exec
DELETE FROM user_billing_details WHERE user_id = $1;
