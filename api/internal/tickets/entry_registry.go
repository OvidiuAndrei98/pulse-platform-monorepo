package tickets

import (
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"pulse-api/internal/auth"
	"pulse-api/internal/common"
	"pulse-api/internal/router"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

type ticketRegistryItem struct {
	TicketID     string `json:"ticketId"`
	TicketType   string `json:"ticketType"`
	TicketTypeID string `json:"ticketTypeId,omitempty"`
	Kind         string `json:"kind"`
	Source       string `json:"source,omitempty"`
	Holder       string `json:"holder"`
	ValidatedAt  string `json:"validatedAt,omitempty"`
}

type ticketRegistryType struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type ticketRegistryResponse struct {
	Gates          *[]ticketRegistryType `json:"gates,omitempty"`
	TotalTickets   int                   `json:"totalTickets"`
	TotalScanned   int                   `json:"totalScanned"`
	MatchedTickets *int                  `json:"matchedTickets,omitempty"`
	TicketTypes    *[]ticketRegistryType `json:"ticketTypes,omitempty"`
	Tickets        []ticketRegistryItem  `json:"tickets"`
	NextCursor     string                `json:"nextCursor,omitempty"`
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
		h.recordOnlineRejection(r.Context(), event, pgtype.UUID{}, "invalid", http.StatusNotFound)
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
	h.recordOnlineRejection(r.Context(), event, pgtype.UUID{}, result.Status, status)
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
	user, event, ok := h.requireScanner(w, r)
	if !ok {
		return
	}
	var input struct {
		admissionFilters
		GateID string     `json:"gateId"`
		Scope  string     `json:"scope"`
		From   *time.Time `json:"from"`
		Until  *time.Time `json:"until"`
		Query  string     `json:"query"`
		Status string     `json:"status"`
		Limit  int        `json:"limit"`
		Cursor string     `json:"cursor"`
	}
	input.Limit = 30
	if !router.DecodeJSON(w, r, &input, 4096) {
		return
	}
	var after pgtype.UUID
	tierID, valid := input.admissionFilters.parse()
	gate, validGate := normalizeGate(input.GateID)
	if !validGate || (input.Scope != "" && input.Scope != "mine") ||
		(input.From != nil && input.Until != nil && !input.From.Before(*input.Until)) ||
		(input.Status != "checked_in" && (gate != "" || input.Scope != "" || input.From != nil || input.Until != nil)) {
		router.RespondWithError(w, 400, "Filtre de intrare invalide")
		return
	}
	if !valid || (input.Status != "" && input.Status != "all" && input.Status != "checked_in" && input.Status != "unused") ||
		input.Limit < 1 || input.Limit > 100 || utf8.RuneCountInString(input.Query) > 64 || strings.ContainsRune(input.Query, 0) || (input.Cursor != "" && (after.Scan(input.Cursor) != nil || !after.Valid)) {
		router.RespondWithError(w, 400, "Pagina de bilete este invalida")
		return
	}
	query := strings.Join(strings.Fields(input.Query), " ")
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
	// Existing scanners keep UUID order. Studio opts into unused first, then
	// newest validations. Resolve the cursor in the same authorized snapshot
	// as the page so it cannot disclose another event's validation time.
	admissionOrder := r.URL.Query().Get("order") == "admission"
	// Derive filter choices only from eligible admissions. Send the aggregate
	// once, including on an empty page, without returning the sales catalog.
	rows, err := h.DB.Query(r.Context(), `
  WITH `+acceptedOfflineSQL+`, roster AS (
    SELECT t.id, tt.name AS tier, u.username AS holder, t.validated_at, t.validated_by_user_id, t.validated_by_scanner_access_id,
           ($3::text<>'' AND c.code=$3) AS code_match, tt.id AS tier_id,
           'ticket' AS kind, `+ticketSourceSQL+` AS source
    FROM tickets t JOIN ticket_types tt ON tt.id=t.ticket_type_id
    JOIN orders o ON o.id=t.order_id LEFT JOIN users u ON u.id=t.user_id
    LEFT JOIN ticket_entry_codes c ON c.ticket_id=t.id AND $3::text<>''
    LEFT JOIN offline ovr ON ovr.validation_hash=t.validation_hash
    WHERE tt.event_id=$1 AND o.event_id=$1 AND o.status='completed'
      AND o.stripe_refund_status='none' AND o.stripe_amount_refunded_bani=0 AND NOT o.stripe_refund_needs_attention
    UNION ALL
    SELECT i.id, COALESCE(tt.name, 'Invitație'), i.label, i.validated_at, i.validated_by_user_id, NULL::uuid, false, tt.id,
           'invitation', `+invitationSourceSQL+`
    FROM invitation_tickets i LEFT JOIN ticket_types tt ON tt.id=i.ticket_type_id AND tt.event_id=i.event_id
    LEFT JOIN offline ovr ON ovr.validation_hash=i.validation_hash
    WHERE i.event_id=$1 AND i.revoked_at IS NULL
  ), matching AS (
    SELECT id, tier, holder, validated_at, tier_id, kind, source FROM roster
    WHERE ($2::text='' OR strpos(lower(regexp_replace(holder, '\s+', ' ', 'g')),lower($2))>0 OR code_match OR id::text=lower($2))
      AND ($6::text IN ('','all') OR (validated_at IS NOT NULL) = ($6='checked_in'))
      AND ($7::uuid IS NULL OR tier_id=$7)
      AND ($8::text='' OR kind=$8) AND ($9::text='' OR source=$9)
      AND ($10::text='' OR coalesce(validated_by_scanner_access_id::text,'unassigned')=$10)
      AND (NOT $11::boolean OR validated_by_user_id=$12)
      AND ($13::timestamptz IS NULL OR validated_at >= $13)
      AND ($14::timestamptz IS NULL OR validated_at < $14)
  ), anchor AS (
    SELECT coalesce(validated_at, 'infinity'::timestamptz) AS stamp
    FROM matching WHERE $15::boolean AND id=$4::uuid
  ), page AS (
    SELECT *, CASE WHEN $15 THEN validated_at END AS priority FROM matching
    WHERE $4::uuid IS NULL OR (NOT $15 AND id > $4)
       OR ($15 AND EXISTS (
         SELECT 1 FROM anchor
         WHERE coalesce(validated_at, 'infinity'::timestamptz) < stamp
            OR (coalesce(validated_at, 'infinity'::timestamptz) = stamp AND id > $4)
       ))
    ORDER BY priority DESC NULLS FIRST, id LIMIT $5
  )
  SELECT counts.total, counts.scanned, (SELECT count(*) FROM matching),
         p.id, p.tier, p.holder, p.validated_at, p.tier_id, p.kind, p.source,
         CASE WHEN row_number() OVER (ORDER BY p.id)=1 THEN (
           SELECT COALESCE(jsonb_agg(jsonb_build_object('id', tier_id, 'name', tier) ORDER BY lower(tier), tier_id), '[]'::jsonb)
           FROM (SELECT DISTINCT tier_id, tier FROM roster WHERE tier_id IS NOT NULL) choices
         ) END,
         CASE WHEN row_number() OVER (ORDER BY p.id)=1 THEN (
           SELECT COALESCE(jsonb_agg(jsonb_build_object('id',g.id,'name',g.label) ORDER BY g.label,g.id),'[]'::jsonb)
           FROM event_scanner_access g WHERE g.event_id=$1 AND EXISTS (
             SELECT 1 FROM roster r WHERE r.validated_by_scanner_access_id=g.id AND r.validated_at IS NOT NULL)
         ) END
  FROM (SELECT count(*) AS total,count(validated_at) AS scanned FROM roster) counts
  LEFT JOIN page p ON TRUE ORDER BY p.priority DESC NULLS FIRST, p.id`, event, query, normalizeEntryCode(query), after, input.Limit+1,
		input.Status, tierID, input.Kind, input.Source, gate, input.Scope == "mine", user, input.From, input.Until, admissionOrder)
	if err != nil {
		router.RespondWithError(w, 503, "Lista nu a putut fi incarcata")
		return
	}
	defer rows.Close()
	res := ticketRegistryResponse{Tickets: []ticketRegistryItem{}}
	for rows.Next() {
		var id, ticketTypeID pgtype.UUID
		var tier, holder, kind, source pgtype.Text
		var validated pgtype.Timestamptz
		var choices, gates []ticketRegistryType
		if err := rows.Scan(&res.TotalTickets, &res.TotalScanned, &res.MatchedTickets, &id, &tier, &holder, &validated, &ticketTypeID, &kind, &source, &choices, &gates); err != nil {
			router.RespondWithError(w, 500, "Lista nu a putut fi citita")
			return
		}
		if choices != nil {
			res.TicketTypes = &choices
			res.Gates = &gates
		}
		if !id.Valid {
			continue
		}
		if len(res.Tickets) == input.Limit {
			res.NextCursor = res.Tickets[len(res.Tickets)-1].TicketID
			continue
		}
		item := ticketRegistryItem{
			TicketID: common.UUIDToString(id), TicketType: tier.String, Holder: registryHolder(holder.String),
			TicketTypeID: common.UUIDToString(ticketTypeID), Kind: kind.String, Source: source.String,
		}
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
