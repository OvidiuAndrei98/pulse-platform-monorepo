package common

import (
	"context"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

// LockAdmissionAccounts serializes ticket offers, reservations and fulfillment
// per event and user. Callers hold the event lock first. Lock every party in
// one stable order, independent of the order selected in a purchase sheet.
func LockAdmissionAccounts(ctx context.Context, tx pgx.Tx, event pgtype.UUID, users []string) error {
	if len(users) == 0 {
		return nil
	}
	_, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('outing-admission:' || $1::text || ':' || account,0))
 FROM (SELECT DISTINCT account COLLATE "C" AS account FROM unnest($2::text[]) ids(account) ORDER BY 1) ordered`, UUIDToString(event), users)
	return err
}
