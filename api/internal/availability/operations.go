// Package availability gates new operations only. Existing orders and custody
// changes must remain independent of admin configuration and monitor health.
package availability

import (
	"context"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"os"
	"strings"
)

func Environment() string {
	key := os.Getenv("STRIPE_SECRET_KEY")
	switch {
	case strings.HasPrefix(key, "sk_test_"), strings.HasPrefix(key, "rk_test_"):
		return "test"
	case strings.HasPrefix(key, "sk_live_"), strings.HasPrefix(key, "rk_live_"):
		return "live"
	}
	return "unknown"
}

func Pause(ctx context.Context, tx pgx.Tx, event pgtype.UUID, module string) string {
	var message string
	if err := tx.QueryRow(ctx, `select coalesce(spottr_pause($1,$2,id,organizer_id,null),'') from events where id=$3`, Environment(), module, event).Scan(&message); err != nil {
		return "Operațiune indisponibilă temporar / Temporarily unavailable"
	}
	return message
}
