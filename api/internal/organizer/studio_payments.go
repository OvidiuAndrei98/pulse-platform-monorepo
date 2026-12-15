package organizer

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	db "pulse-api/db/generated"
	"pulse-api/internal/common"
	"pulse-api/internal/router"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"golang.org/x/text/unicode/norm"
)

type paymentQuery struct {
	OrderView    bool   `json:"orderView"`
	TicketTypeID string `json:"ticketTypeId"`
	Access       string `json:"access"`
	Query        string `json:"query"`
	State        string `json:"state"`
	EventID      string `json:"eventId"`
	From         string `json:"from"`
	Until        string `json:"until"`
	Cursor       string `json:"cursor"`
	Limit        int32  `json:"limit"`
	CountOnly    bool   `json:"countOnly"`
}

type paymentCursor struct {
	At time.Time `json:"at"`
	ID string    `json:"id"`
}

type paymentPage struct {
	Items      []json.RawMessage `json:"items"`
	Total      *int64            `json:"total,omitempty"`
	NextCursor string            `json:"nextCursor,omitempty"`
}

func (q paymentQuery) params(actor pgtype.UUID) (db.SearchStudioPaymentsParams, bool) {
	p := db.SearchStudioPaymentsParams{ActorID: actor, State: q.State, OrderView: q.OrderView, AccessFilter: q.Access}
	if q.OrderView && q.EventID == "" || !q.OrderView && (q.TicketTypeID != "" || q.Access != "") ||
		q.TicketTypeID != "" && (p.TicketTypeID.Scan(q.TicketTypeID) != nil || !p.TicketTypeID.Valid) {
		return p, false
	}
	switch q.Access {
	case "", "unused", "partial", "full":
	default:
		return p, false
	}
	if q.Limit < 1 || q.Limit > 50 || utf8.RuneCountInString(q.Query) > 160 || strings.ContainsRune(q.Query, 0) ||
		len(q.Cursor) > 256 || q.CountOnly && q.Cursor != "" ||
		q.EventID != "" && (p.EventID.Scan(q.EventID) != nil || !p.EventID.Valid) {
		return p, false
	}
	switch q.State {
	case "booked":
		if !q.OrderView {
			return p, false
		}
	case "review", "processing", "attention":
		p.ReviewDates = true
	case "", "paid", "refunded", "partial":
	default:
		return p, false
	}
	if !q.CountOnly {
		p.PageSize = q.Limit + 1
	}
	p.Term = documentLetters.Replace(strings.ToLower(norm.NFC.String(strings.Join(strings.Fields(q.Query), ""))))
	// A reference copied directly from the list includes its display prefix.
	if strings.HasPrefix(p.Term, "#") && len(p.Term) > 1 {
		p.Term = strings.TrimPrefix(p.Term, "#")
	}
	for field, day := range map[*pgtype.Timestamptz]string{&p.FromTime: q.From, &p.UntilTime: q.Until} {
		if day != "" {
			at, err := time.ParseInLocation(time.DateOnly, day, common.BucharestZone)
			if err != nil || at.Year() < 1 {
				return p, false
			}
			*field = pgtype.Timestamptz{Time: at, Valid: true}
		}
	}
	if p.FromTime.Valid && p.UntilTime.Valid && !p.FromTime.Time.Before(p.UntilTime.Time) {
		return p, false
	}
	if q.Cursor != "" {
		var cursor paymentCursor
		raw, err := base64.RawURLEncoding.DecodeString(q.Cursor)
		if err != nil || json.Unmarshal(raw, &cursor) != nil || cursor.At.IsZero() ||
			p.BeforeID.Scan(cursor.ID) != nil || !p.BeforeID.Valid {
			return p, false
		}
		p.BeforeTime = pgtype.Timestamptz{Time: cursor.At, Valid: true}
	}
	return p, true
}

func (h *Handler) HandleSearchStudioPayments(w http.ResponseWriter, r *http.Request) {
	actor, ok := studioFinanceActor(w, r)
	if !ok {
		return
	}
	q := paymentQuery{Limit: 25}
	if !router.DecodeJSON(w, r, &q, 4096) {
		return
	}
	params, ok := q.params(actor)
	if !ok {
		router.RespondWithError(w, 400, "INVALID_PAYMENT_SEARCH")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	row, err := h.Queries.SearchStudioPayments(ctx, params)
	if errors.Is(err, pgx.ErrNoRows) {
		router.RespondWithError(w, 403, "ACCESS_DENIED")
		return
	}
	var page paymentPage
	if err != nil || json.Unmarshal(row.Items, &page.Items) != nil {
		router.RespondWithError(w, 503, "PAYMENT_SEARCH_UNAVAILABLE")
		return
	}
	if q.Cursor == "" {
		page.Total = &row.Total
	}
	if len(page.Items) > int(q.Limit) {
		page.Items = page.Items[:q.Limit]
		var last struct {
			OrderID     string    `json:"orderId"`
			PurchasedAt time.Time `json:"purchasedAt"`
			UpdatedAt   time.Time `json:"updatedAt"`
		}
		if json.Unmarshal(page.Items[q.Limit-1], &last) != nil {
			router.RespondWithError(w, 503, "PAYMENT_SEARCH_UNAVAILABLE")
			return
		}
		at := last.PurchasedAt
		if params.ReviewDates {
			at = last.UpdatedAt
		}
		raw, _ := json.Marshal(paymentCursor{At: at, ID: last.OrderID})
		page.NextCursor = base64.RawURLEncoding.EncodeToString(raw)
	}
	router.RespondWithJSON(w, http.StatusOK, page)
}
