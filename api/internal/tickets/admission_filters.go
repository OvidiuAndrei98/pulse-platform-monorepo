package tickets

import (
	"net/url"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
)

type admissionFilters struct {
	TicketTypeID string `json:"ticketTypeId"`
	Kind         string `json:"kind"`
	Source       string `json:"source"`
}

func (f admissionFilters) parse() (pgtype.UUID, bool) {
	var tier pgtype.UUID
	if f.TicketTypeID != "" && (tier.Scan(f.TicketTypeID) != nil || !tier.Valid) {
		return tier, false
	}
	return tier, (f.Kind == "" || f.Kind == "ticket" || f.Kind == "invitation") &&
		(f.Source == "" || f.Source == "online" || f.Source == "offline")
}

type historyFilters struct {
	tier           pgtype.UUID
	kind, source   string
	from, until    pgtype.Timestamptz
	gate, midnight string
}

func normalizeGate(value string) (string, bool) {
	if value == "" || value == "unassigned" {
		return value, true
	}
	var id pgtype.UUID
	if id.Scan(value) != nil || !id.Valid {
		return "", false
	}
	return id.String(), true
}

func parseHistoryFilters(q url.Values) (historyFilters, bool) {
	filters := admissionFilters{TicketTypeID: q.Get("ticketTypeId"), Kind: q.Get("kind"), Source: q.Get("source")}
	tier, ok := filters.parse()
	f := historyFilters{tier: tier, kind: filters.Kind, source: filters.Source}
	gate, validGate := normalizeGate(q.Get("gateId"))
	f.gate, f.midnight = gate, q.Get("midnight")
	if f.midnight != "" && f.midnight != "before" && f.midnight != "after" {
		return f, false
	}
	if !ok || !validGate {
		return f, false
	}
	for key, dst := range map[string]*pgtype.Timestamptz{"from": &f.from, "until": &f.until} {
		if q.Has(key) {
			at, err := time.Parse(time.RFC3339Nano, q.Get(key))
			if err != nil {
				return f, false
			}
			*dst = pgtype.Timestamptz{Time: at, Valid: true}
		}
	}
	return f, !f.from.Valid || !f.until.Valid || f.from.Time.Before(f.until.Time)
}

// Only the winning offline reconciliation marks a credential as offline.
// Conflicts cannot relabel a confirmed online admission. Legacy invitations
// without an actor or a journal record keep an unknown source.
const acceptedOfflineSQL = `offline AS (
    SELECT DISTINCT validation_hash FROM offline_ticket_validations
    WHERE event_id=$1 AND result='accepted'
  )`

const ticketSourceSQL = `CASE WHEN t.validated_at IS NULL THEN ''
    WHEN ovr.validation_hash IS NOT NULL THEN 'offline'
    WHEN t.validated_by_user_id IS NOT NULL OR t.validated_by_scanner_access_id IS NOT NULL THEN 'online'
    ELSE '' END`

const invitationSourceSQL = `CASE WHEN i.validated_at IS NULL THEN ''
    WHEN ovr.validation_hash IS NOT NULL THEN 'offline'
    WHEN i.validated_by_user_id IS NOT NULL OR i.validated_by_scanner_access_id IS NOT NULL THEN 'online'
    ELSE '' END`
