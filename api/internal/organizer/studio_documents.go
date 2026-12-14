package organizer

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"

	db "pulse-api/db/generated"
	"pulse-api/internal/auth"
	"pulse-api/internal/common"
	"pulse-api/internal/router"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"golang.org/x/text/unicode/norm"
)

type documentQuery struct {
	Collection string `json:"collection"`
	Query      string `json:"query"`
	State      string `json:"state"`
	Provider   string `json:"provider"`
	Kind       string `json:"kind"`
	EventID    string `json:"eventId"`
	From       string `json:"from"`
	Until      string `json:"until"`
	Cursor     string `json:"cursor"`
	Limit      int32  `json:"limit"`
	CountOnly  bool   `json:"countOnly"`
}

type documentCursor struct {
	At         time.Time `json:"at"`
	ID         string    `json:"id"`
	Collection string    `json:"collection"`
	Kind       string    `json:"kind"`
}

type studioDocument struct {
	ID                  string     `json:"id"`
	Collection          string     `json:"collection"`
	Kind                string     `json:"kind"`
	Provider            string     `json:"provider"`
	Status              string     `json:"status"`
	CreatedAt           time.Time  `json:"createdAt"`
	IssuedAt            *time.Time `json:"issuedAt,omitempty"`
	Series              string     `json:"series,omitempty"`
	Number              string     `json:"number,omitempty"`
	AmountBani          int64      `json:"amountBani"`
	DocumentURL         string     `json:"documentUrl,omitempty"`
	OrderID             string     `json:"orderId,omitempty"`
	EventID             string     `json:"eventId,omitempty"`
	EventTitle          string     `json:"eventTitle,omitempty"`
	InvoiceID           string     `json:"invoiceId,omitempty"`
	OriginalSeries      string     `json:"originalSeries,omitempty"`
	OriginalNumber      string     `json:"originalNumber,omitempty"`
	OriginalDocumentURL string     `json:"originalDocumentUrl,omitempty"`
	CampaignID          string     `json:"campaignId,omitempty"`
	CampaignPlan        string     `json:"campaignPlan,omitempty"`
	PeriodStart         string     `json:"periodStart,omitempty"`
	PeriodEnd           string     `json:"periodEnd,omitempty"`
	TransactionCount    int        `json:"transactionCount,omitempty"`
	CanRetry            bool       `json:"canRetry"`
}

type documentPage struct {
	Items           []studioDocument `json:"items"`
	Total           int64            `json:"total"`
	UnfilteredTotal int64            `json:"unfilteredTotal"`
	Providers       []string         `json:"providers"`
	NextCursor      string           `json:"nextCursor,omitempty"`
}

func documentCollection(value string) bool {
	return value == "buyer" || value == "commission" || value == "promotion"
}

func documentKind(value string) bool {
	return value == "invoice" || value == "credit_note"
}

// Keep series and numbers as text. Use the same Romanian search folding as SQL.
var documentLetters = strings.NewReplacer("ă", "a", "â", "a", "î", "i", "ș", "s", "ş", "s", "ț", "t", "ţ", "t")

func (input documentQuery) params(actor pgtype.UUID) (db.SearchStudioDocumentsParams, bool) {
	p := db.SearchStudioDocumentsParams{
		ActorID: actor, Collection: input.Collection, State: input.State,
		Provider: input.Provider, Kind: input.Kind, PageSize: input.Limit + 1,
	}
	if input.Limit < 1 || input.Limit > 100 || utf8.RuneCountInString(input.Query) > 160 ||
		strings.ContainsRune(input.Query, 0) || len(input.Cursor) > 256 ||
		input.Collection != "" && !documentCollection(input.Collection) ||
		input.Kind != "" && !documentKind(input.Kind) ||
		input.Provider != "" && input.Provider != "oblio" && input.Provider != "smartbill" ||
		input.State != "" && input.State != "issued" && input.State != "pending" && input.State != "needs_review" ||
		input.EventID != "" && (p.EventID.Scan(input.EventID) != nil || !p.EventID.Valid) {
		return p, false
	}
	if input.CountOnly {
		p.PageSize = 0
	}
	p.Term = documentLetters.Replace(strings.ToLower(norm.NFC.String(strings.Join(strings.Fields(input.Query), ""))))
	for day, value := range map[*pgtype.Timestamptz]string{&p.FromTime: input.From, &p.UntilTime: input.Until} {
		if value != "" {
			at, err := time.ParseInLocation(time.DateOnly, value, common.BucharestZone)
			if err != nil || at.Year() < 1 {
				return p, false
			}
			*day = pgtype.Timestamptz{Time: at, Valid: true}
		}
	}
	if p.FromTime.Valid && p.UntilTime.Valid && !p.FromTime.Time.Before(p.UntilTime.Time) {
		return p, false
	}
	if input.Cursor != "" {
		var before documentCursor
		raw, err := base64.RawURLEncoding.DecodeString(input.Cursor)
		if err != nil || json.Unmarshal(raw, &before) != nil || before.At.IsZero() ||
			!documentCollection(before.Collection) || !documentKind(before.Kind) ||
			p.BeforeID.Scan(before.ID) != nil || !p.BeforeID.Valid {
			return p, false
		}
		p.BeforeTime = pgtype.Timestamptz{Time: before.At, Valid: true}
		p.BeforeCollection, p.BeforeKind = before.Collection, before.Kind
	}
	return p, true
}

func documentLink(value string) string {
	link, err := url.Parse(value)
	if err != nil || link.Scheme != "https" || link.Hostname() == "" || link.User != nil {
		return ""
	}
	return value
}

func studioFinanceActor(w http.ResponseWriter, r *http.Request) (pgtype.UUID, bool) {
	w.Header().Set("Cache-Control", "no-store")
	var actor pgtype.UUID
	id, err := auth.GetUserIDFromContext(r.Context())
	if err != nil || actor.Scan(id) != nil || !actor.Valid {
		router.RespondWithError(w, 401, "UNAUTHORIZED")
		return actor, false
	}
	role, _ := auth.GetRoleFromContext(r.Context())
	if role != "organizer" && role != "admin" {
		router.RespondWithError(w, 403, "ACCESS_DENIED")
		return actor, false
	}
	return actor, true
}

func (h *Handler) HandleSearchStudioDocuments(w http.ResponseWriter, r *http.Request) {
	actor, ok := studioFinanceActor(w, r)
	if !ok {
		return
	}
	input := documentQuery{Limit: 30}
	if !router.DecodeJSON(w, r, &input, 4096) {
		return
	}
	params, ok := input.params(actor)
	if !ok {
		router.RespondWithError(w, 400, "INVALID_DOCUMENT_SEARCH")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	row, err := h.Queries.SearchStudioDocuments(ctx, params)
	if errors.Is(err, pgx.ErrNoRows) {
		router.RespondWithError(w, 403, "ACCESS_DENIED")
		return
	}
	page := documentPage{Total: row.Total, UnfilteredTotal: row.UnfilteredTotal, Providers: row.Providers}
	if err != nil || json.Unmarshal(row.Items, &page.Items) != nil {
		router.RespondWithError(w, 503, "DOCUMENT_SEARCH_UNAVAILABLE")
		return
	}
	if len(page.Items) > int(input.Limit) {
		page.Items = page.Items[:input.Limit]
		last := page.Items[len(page.Items)-1]
		at := last.CreatedAt
		if last.IssuedAt != nil {
			at = *last.IssuedAt
		}
		raw, _ := json.Marshal(documentCursor{At: at, ID: last.ID, Collection: last.Collection, Kind: last.Kind})
		page.NextCursor = base64.RawURLEncoding.EncodeToString(raw)
	}
	for i := range page.Items {
		item := &page.Items[i]
		item.DocumentURL = documentLink(item.DocumentURL)
		item.OriginalDocumentURL = documentLink(item.OriginalDocumentURL)
	}
	router.RespondWithJSON(w, 200, page)
}
