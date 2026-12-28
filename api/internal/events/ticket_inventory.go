package events

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"slices"
	"sort"
	"strings"
	"unicode/utf8"

	db "pulse-api/db/generated"
	"pulse-api/internal/offers"
	"pulse-api/internal/router"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

func validTicketFields(name string, capacity int32) bool {
	return capacity > 0 && strings.TrimSpace(name) != "" && utf8.RuneCountInString(name) <= 255
}

// Keep reservations out of the editor revision. A sale should not invalidate an
// otherwise safe edit. The current stock floor is checked under lock below.
func ticketTypesRevision(tickets []TicketTypeResponse, external string, absorbsFee bool, vat *float64) string {
	stable := make([]TicketTypeResponse, len(tickets))
	for i, ticket := range tickets {
		ticket.TicketsSold = nil
		ticket.GroupCount = 0
		ticket.StartSales = ticket.StartSales.UTC()
		ticket.EndSales = ticket.EndSales.UTC()
		stable[i] = ticket
	}
	sort.Slice(stable, func(i, j int) bool { return stable[i].ID < stable[j].ID })
	raw, err := json.Marshal([]any{external, absorbsFee, vat, stable})
	if err != nil {
		return ""
	}
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

func respondTicketConflict(w http.ResponseWriter, code, message string) {
	router.RespondWithJSON(w, http.StatusConflict, map[string]string{"code": code, "error": message})
}

// The caller holds the event's FOR UPDATE lock. Match checkout's event-first
// lock order, then lock the tiers before checking reservations and references.
func prepareTicketEdit(w http.ResponseWriter, ctx context.Context, tx pgx.Tx, event db.Events, req EditEventRequest) bool {
	if req.TicketTypesRevision == "" && len(req.TicketTypes) == 0 && len(req.RemovedTicketTypeIDs) == 0 {
		return true
	}
	failed := func() bool {
		router.RespondWithError(w, http.StatusInternalServerError, "Stocul biletelor nu a putut fi verificat")
		return false
	}
	conflict := func() bool {
		respondTicketConflict(w, "TICKET_CONFIGURATION_CHANGED", "Tipurile de bilete au fost modificate. Redeschide evenimentul înainte de salvare.")
		return false
	}
	rows, err := tx.Query(ctx, `
		SELECT id::text, name, price_ron, capacity, start_sales, end_sales, COALESCE(description,''), tickets_sold,
            session_ids::text[], group_offer, access_policy, tickets_sold>0 OR EXISTS (SELECT FROM tickets WHERE ticket_type_id=ticket_types.id)
            OR EXISTS (SELECT FROM order_items WHERE ticket_type_id=ticket_types.id)
            OR EXISTS (SELECT FROM invitation_tickets WHERE ticket_type_id=ticket_types.id)
		FROM ticket_types WHERE event_id=$1 ORDER BY id FOR UPDATE`, event.ID)
	if err != nil {
		return failed()
	}
	defer rows.Close()
	var current []TicketTypeResponse
	stock := make(map[string]int32)
	rights := make(map[string][]string)
	locked := make(map[string]bool)
	for rows.Next() {
		var ticket TicketTypeResponse
		var occupied int32
		var group, policy []byte
		var used bool
		if err := rows.Scan(&ticket.ID, &ticket.Name, &ticket.PriceRon, &ticket.Capacity,
			&ticket.StartSales, &ticket.EndSales, &ticket.Description, &occupied, &ticket.SessionIDs, &group, &policy, &used); err != nil {
			return failed()
		}
		ticket.Terms, err = offers.Decode(group, policy)
		if err != nil {
			return failed()
		}
		rights[ticket.ID], locked[ticket.ID] = ticket.SessionIDs, used
		stock[ticket.ID] = occupied
		current = append(current, ticket)
	}
	if rows.Err() != nil {
		return failed()
	}
	if req.TicketTypesRevision != "" {
		if req.TicketTypesRevision != ticketTypesRevision(current, event.ExternalTicketUrl.String, event.OrganizerAbsorbsServiceFee, vatResponse(event.VatPercentage)) {
			return conflict()
		}
	} else if len(req.RemovedTicketTypeIDs) > 0 {
		return conflict()
	}
	for i, ticket := range req.TicketTypes {
		if req.TicketTypesRevision == "" && ticket.Input != (offers.Input{}) {
			return conflict()
		}
		if ticket.ID == nil || *ticket.ID == "" {
			continue
		}
		var id pgtype.UUID
		if err := id.Scan(*ticket.ID); err != nil || !id.Valid {
			router.RespondWithError(w, http.StatusBadRequest, "ID-ul tipului de bilet este invalid")
			return false
		}
		occupied, exists := stock[id.String()]
		if !exists {
			router.RespondWithError(w, http.StatusBadRequest, "Tipul de bilet este duplicat sau nu aparține acestui eveniment")
			return false
		}
		if ticket.Capacity < occupied {
			respondTicketConflict(w, "TICKET_STOCK_CHANGED", "Capacitatea nu poate fi mai mică decât numărul biletelor vândute și rezervate.")
			return false
		}
		prior := rights[id.String()]
		if ticket.SessionIDs == nil && (req.Program == nil || req.Program.Mode != "single") {
			// Legacy editors may update sales details without knowing about sessions.
			req.TicketTypes[i].SessionIDs = prior
		} else {
			sort.Strings(ticket.SessionIDs)
			sort.Strings(prior)
			if !slices.Equal(ticket.SessionIDs, prior) && (locked[id.String()] || event.TicketTransfersLocked || req.TicketTypesRevision == "") {
				respondTicketConflict(w, "TICKET_ACCESS_LOCKED", "Accesul rezervat, vândut sau exportat nu poate fi modificat.")
				return false
			}
		}
		delete(stock, id.String())
	}

	// Legacy edits were upserts. Only explicit, revision-checked removals
	// can delete stock. Keep historical links even to released orders.
	for _, rawID := range req.RemovedTicketTypeIDs {
		var id pgtype.UUID
		if err := id.Scan(rawID); err != nil || !id.Valid {
			router.RespondWithError(w, http.StatusBadRequest, "ID-ul tipului de bilet este invalid")
			return false
		}
		if _, exists := stock[id.String()]; !exists {
			return conflict()
		}
		result, err := tx.Exec(ctx, `
			DELETE FROM ticket_types tt WHERE tt.id=$1 AND tt.event_id=$2 AND tt.tickets_sold=0
			  AND NOT EXISTS (SELECT 1 FROM tickets WHERE ticket_type_id=tt.id)
			  AND NOT EXISTS (SELECT 1 FROM order_items WHERE ticket_type_id=tt.id)
			  AND NOT EXISTS (SELECT 1 FROM invitation_tickets WHERE ticket_type_id=tt.id)`, id, event.ID)
		if err != nil {
			return failed()
		}
		if result.RowsAffected() != 1 {
			respondTicketConflict(w, "TICKET_TYPE_IN_USE", "Un tip de bilet folosit pentru comenzi, rezervări sau invitații nu poate fi eliminat.")
			return false
		}
		delete(stock, id.String())
	}
	// A full editor snapshot that lost an ID must not create a duplicate tier.
	if req.TicketTypesRevision != "" && req.TicketTypes != nil && len(stock) > 0 {
		return conflict()
	}
	return true
}
