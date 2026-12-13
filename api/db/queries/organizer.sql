-- name: CreateOrganizerProfile :one
INSERT INTO organizer_profiles (
    user_id, cui, company_name, fiscal_address, is_verified, verified_at, verification_status,
    organizer_agreement_version, organizer_agreement_accepted_at, organizer_agreement_accepted_ip
)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
ON CONFLICT (user_id) DO UPDATE 
SET 
    cui = EXCLUDED.cui, 
    company_name = EXCLUDED.company_name, 
    fiscal_address = EXCLUDED.fiscal_address, 
    is_verified = EXCLUDED.is_verified, 
    verified_at = EXCLUDED.verified_at,
    verification_status = EXCLUDED.verification_status,
    organizer_agreement_version = EXCLUDED.organizer_agreement_version,
    organizer_agreement_accepted_at = EXCLUDED.organizer_agreement_accepted_at,
    organizer_agreement_accepted_ip = EXCLUDED.organizer_agreement_accepted_ip
RETURNING *;

-- name: GetOrganizerProfile :one
SELECT * FROM organizer_profiles WHERE user_id = $1 LIMIT 1;

-- name: GetOrganizerByCUI :one
SELECT * FROM organizer_profiles WHERE cui = $1 LIMIT 1;

-- name: CreatePendingOrganizerProfile :exec
INSERT INTO organizer_profiles (
    user_id, cui, company_name, fiscal_address, is_verified, verified_at, verification_status
)
VALUES ($1, $2, $3, '', FALSE, NULL, 'pending')
ON CONFLICT (user_id) DO NOTHING;

-- name: ListOrganizerVerificationRequests :many
SELECT op.user_id,
       users.username,
       users.email,
       op.cui,
       op.company_name,
       op.fiscal_address,
       op.verification_status,
       op.is_verified,
       op.created_at,
       op.updated_at,
       op.verified_at,
       op.stripe_account_id,
       op.stripe_charges_enabled,
       op.stripe_payouts_enabled,
       op.stripe_details_submitted,
       op.stripe_charge_type
FROM organizer_profiles op
JOIN users ON users.id = op.user_id
ORDER BY CASE op.verification_status
             WHEN 'pending' THEN 0
             WHEN 'rejected' THEN 1
             ELSE 2
         END,
         op.updated_at DESC;

-- name: ReviewOrganizerVerification :one
UPDATE organizer_profiles
SET verification_status = sqlc.arg(verification_status),
    is_verified = sqlc.arg(is_verified),
    verified_at = CASE
        WHEN sqlc.arg(is_verified)::BOOLEAN THEN NOW()
        ELSE NULL
    END,
    updated_at = NOW()
WHERE user_id = sqlc.arg(user_id)
RETURNING *;

-- name: AcceptOrganizerAgreement :one
UPDATE organizer_profiles
SET organizer_agreement_version = $2,
    organizer_agreement_accepted_at = $3,
    organizer_agreement_accepted_ip = $4,
    updated_at = NOW()
WHERE user_id = $1
RETURNING *;

-- name: SetOrganizerStripeAccount :one
UPDATE organizer_profiles
SET stripe_account_id = $2,
    stripe_charges_enabled = $3,
    stripe_payouts_enabled = $4,
    stripe_details_submitted = $5,
    stripe_charge_type = $6,
    updated_at = NOW()
WHERE user_id = $1 AND stripe_account_id IS NULL AND connect_generation=$7
RETURNING *;

-- name: GetOrganizerByStripeAccount :one
SELECT * FROM organizer_profiles WHERE stripe_account_id = $1;

-- name: UpdateOrganizerStripeAccountStatus :one
UPDATE organizer_profiles
SET stripe_charges_enabled = $2,
    stripe_payouts_enabled = $3,
    stripe_details_submitted = $4,
    updated_at = clock_timestamp()
WHERE stripe_account_id = $1 AND connect_generation = $5
  AND updated_at IS NOT DISTINCT FROM $6
RETURNING *;

-- name: ClearOrganizerStripeAccount :one
UPDATE organizer_profiles
SET stripe_account_id = NULL, connect_generation=gen_random_uuid(),
    stripe_charges_enabled = FALSE,
    stripe_payouts_enabled = FALSE,
    stripe_details_submitted = FALSE,
    stripe_charge_type = NULL,
    updated_at = NOW()
WHERE stripe_account_id = $1
RETURNING *;

-- name: BeginConnectCreation :one
INSERT INTO connect_creation_attempts(generation, accounts_api_version)
SELECT connect_generation, 2 FROM organizer_profiles
WHERE user_id=sqlc.arg(user_id) AND stripe_account_id IS NULL AND connect_generation=sqlc.arg(generation)
ON CONFLICT(generation) DO UPDATE SET started_at=connect_creation_attempts.started_at
WHERE connect_creation_attempts.accounts_api_version = 2
  AND connect_creation_attempts.started_at > now()-interval '23 hours'
RETURNING generation;

-- name: GetCheckoutOrganizerProfile :one
SELECT * FROM organizer_profiles WHERE user_id=$1 FOR SHARE;
