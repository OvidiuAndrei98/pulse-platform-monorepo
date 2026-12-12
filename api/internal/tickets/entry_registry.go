package tickets

import (
	"errors"
	"net/http"
	"strings"
	"unicode/utf8"

	"pulse-api/internal/auth"
	"pulse-api/internal/common"
	"pulse-api/internal/router"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

type ticketRegistryItem struct {
	TicketID    string `json:"ticketId"`
	TicketType  string `json:"ticketType"`
	Holder      string `json:"holder"`
	ValidatedAt string `json:"validatedAt,omitempty"`
}

type ticketRegistryResponse struct {
	TotalTickets int                  `json:"totalTickets"`
	TotalScanned int                  `json:"totalScanned"`
	Tickets      []ticketRegistryItem `json:"tickets"`
	NextCursor   string               `json:"nextCursor,omitempty"`
}

func normalizeEntryCode(input string) string {
	code := strings.ToUpper(strings.NewReplacer("-", "", " ", "").Replace(strings.TrimSpace(input)))
	if len(code) != 12 || strings.Trim(code, "0123456789ABCDEFGHJKMNPQRSTVWXYZ") != "" {
		return ""
	}
	return code
}

// Deliberately excludes temporary scanner links. Re-check the assignment on
// every page and every manual admission, never trust the selected event.
func (h *Handler) requireScanner(w http.ResponseWriter, r *http.Request) (user, event pgtype.UUID, ok bool) {
	w.Header().Set("Cache-Control", "no-store")
	raw, err := auth.GetUserIDFromContext(r.Context())
	if err != nil || user.Scan(raw) != nil || !user.Valid {
		router.RespondWithError(w, 401, "Utilizator neautentificat")
		return
	}
	if event.Scan(chi.URLParam(r, "id")) != nil || !event.Valid {
		router.RespondWithError(w, 400, "ID-ul evenimentului este invalid")
		return
	}
	_, allowed, err := h.canValidateEvent(r.Context(), event, user)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		router.RespondWithError(w, 404, "Evenimentul nu a fost gasit")
	case err != nil:
		router.RespondWithError(w, 503, "Permisiunile nu pot fi verificate momentan")
	case !allowed:
		router.RespondWithError(w, 403, "Nu ai permisiunea sa validezi bilete pentru acest eveniment")
	default:
		ok = true
	}
	return
}

func (h *Handler) HandleValidateManualTicket(w http.ResponseWriter, r *http.Request) {
	user, event, ok := h.requireScanner(w, r)
	if !ok {
		return
	}
	var input struct {
		Code string `json:"code"`
	}
	if !router.DecodeJSON(w, r, &input, 4096) {
		return
	}
	code := normalizeEntryCode(input.Code)
	if code == "" || len(input.Code) > 24 {
		router.RespondWithError(w, 400, "Codul biletului este invalid")
		return
	}
	var hash string
	err := h.DB.QueryRow(r.Context(), `SELECT t.validation_hash FROM ticket_entry_codes c
 JOIN tickets t ON t.id=c.ticket_id JOIN ticket_types tt ON tt.id=t.ticket_type_id
 WHERE c.code=$1 AND tt.event_id=$2`, code, event).Scan(&hash)
	if errors.Is(err, pgx.ErrNoRows) {
		router.RespondWithError(w, 404, "Biletul nu este valid pentru acest eveniment")
		return
	}
	if err != nil {
		router.RespondWithError(w, 503, "Validarea este temporar indisponibila")
		return
	}
	// QR and short code compete for the same conditional update. A transfer
	// rotates both credentials and also invalidates a previously resolved hash.
	result, status, message := h.validateTicketForEvent(r.Context(), event, hash, user, pgtype.UUID{})
	if status != http.StatusOK {
		router.RespondWithError(w, status, message)
		return
	}
	router.RespondWithJSON(w, status, result)
}

func registryHolder(name string) string {
	parts := strings.Fields(name)
	if len(parts) == 0 || strings.Contains(name, "@") {
		return ""
	}
	if len(parts) == 1 {
		return parts[0]
	}
	initial, _ := utf8.DecodeRuneInString(parts[len(parts)-1])
	return parts[0] + " " + string(initial) + "."
}

// Same eligibility as the roster, without fetching a holder, ordering a page,
// or materializing a registry just to refresh the gate's two counters.
const validationTotalsSQL = `SELECT count(*), count(validated_at) FROM (
    SELECT t.validated_at
    FROM tickets t JOIN ticket_types tt ON tt.id=t.ticket_type_id
    JOIN orders o ON o.id=t.order_id
    WHERE tt.event_id=$1 AND o.event_id=$1 AND o.status='completed'
      AND o.stripe_refund_status='none' AND o.stripe_amount_refunded_bani=0 AND NOT o.stripe_refund_needs_attention
    UNION ALL
    SELECT i.validated_at FROM invitation_tickets i WHERE i.event_id=$1 AND i.revoked_at IS NULL
  ) eligible`

// Keep search in a POST body. Credentials are matched only by equality and
// never returned to the scanner, included in a cursor, URL or error.
func (h *Handler) HandleSearchValidationTickets(w http.ResponseWriter, r *http.Request) {
	_, event, ok := h.requireScanner(w, r)
	if !ok {
		return
	}
	var input struct {
		Query  string `json:"query"`
		Limit  int    `json:"limit"`
		Cursor string `json:"cursor"`
	}
	input.Limit = 30
	if !router.DecodeJSON(w, r, &input, 4096) {
		return
	}
	var after pgtype.UUID
	if input.Limit < 1 || input.Limit > 100 || utf8.RuneCountInString(input.Query) > 64 || strings.ContainsRune(input.Query, 0) || (input.Cursor != "" && (after.Scan(input.Cursor) != nil || !after.Valid)) {
		router.RespondWithError(w, 400, "Pagina de bilete este invalida")
		return
	}
	query := strings.TrimSpace(input.Query)
	if r.URL.Query().Get("totalsOnly") == "true" {
		result := ticketRegistryResponse{Tickets: []ticketRegistryItem{}}
		if err := h.DB.QueryRow(r.Context(), validationTotalsSQL, event).Scan(&result.TotalTickets, &result.TotalScanned); err != nil {
			router.RespondWithError(w, 503, "Totalurile nu au putut fi incarcate")
			return
		}
		router.RespondWithJSON(w, http.StatusOK, result)
		return
	}
	// The same snapshot provides progress even when the search has no hits.
	// Cursor order does not change when a ticket is scanned or transferred.
	rows, err := h.DB.Query(r.Context(), `
  WITH roster AS (
    SELECT t.id, tt.name AS tier, u.username AS holder, t.validated_at,
           ($3::text<>'' AND c.code=$3) AS code_match
    FROM tickets t JOIN ticket_types tt ON tt.id=t.ticket_type_id
    JOIN orders o ON o.id=t.order_id LEFT JOIN users u ON u.id=t.user_id
    LEFT JOIN ticket_entry_codes c ON c.ticket_id=t.id AND $3::text<>''
    WHERE tt.event_id=$1 AND o.event_id=$1 AND o.status='completed'
      AND o.stripe_refund_status='none' AND o.stripe_amount_refunded_bani=0 AND NOT o.stripe_refund_needs_attention
    UNION ALL
    SELECT i.id, COALESCE(tt.name, 'Invitație'), i.label, i.validated_at, false
    FROM invitation_tickets i LEFT JOIN ticket_types tt ON tt.id=i.ticket_type_id
    WHERE i.event_id=$1 AND i.revoked_at IS NULL
  ), page AS (
    SELECT id, tier, holder, validated_at FROM roster
    WHERE ($2::text='' OR strpos(lower(holder),lower($2))>0 OR code_match OR id::text=lower($2))
      AND ($4::uuid IS NULL OR id > $4)
    ORDER BY id LIMIT $5
  )
  SELECT counts.total, counts.scanned, p.id, p.tier, p.holder, p.validated_at
  FROM (SELECT count(*) AS total,count(validated_at) AS scanned FROM roster) counts
  LEFT JOIN page p ON TRUE ORDER BY p.id`, event, query, normalizeEntryCode(query), after, input.Limit+1)
	if err != nil {
		router.RespondWithError(w, 503, "Lista nu a putut fi incarcata")
		return
	}
	defer rows.Close()
	res := ticketRegistryResponse{Tickets: []ticketRegistryItem{}}
	for rows.Next() {
		var id pgtype.UUID
		var tier, holder pgtype.Text
		var validated pgtype.Timestamptz
		if err := rows.Scan(&res.TotalTickets, &res.TotalScanned, &id, &tier, &holder, &validated); err != nil {
			router.RespondWithError(w, 500, "Lista nu a putut fi citita")
			return
		}
		if !id.Valid {
			continue
		}
		if len(res.Tickets) == input.Limit {
			res.NextCursor = res.Tickets[len(res.Tickets)-1].TicketID
			continue
		}
		item := ticketRegistryItem{TicketID: common.UUIDToString(id), TicketType: tier.String, Holder: registryHolder(holder.String)}
		if validated.Valid {
			item.ValidatedAt = common.TimestampToString(validated)
		}
		res.Tickets = append(res.Tickets, item)
	}
	if rows.Err() != nil {
		router.RespondWithError(w, 503, "Lista nu a putut fi incarcata")
		return
	}
	router.RespondWithJSON(w, 200, res)
}
