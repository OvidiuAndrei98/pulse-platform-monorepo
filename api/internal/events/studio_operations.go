package events

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	db "pulse-api/db/generated"
	"pulse-api/internal/auth"
	"pulse-api/internal/router"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

func (h *Handler) HandleGetStudioOperations(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	var params db.GetStudioOperationsParams
	actor, err := auth.GetUserIDFromContext(r.Context())
	if err != nil || params.ActorID.Scan(actor) != nil || !params.ActorID.Valid {
		router.RespondWithError(w, http.StatusUnauthorized, "Utilizator neautentificat")
		return
	}
	if params.EventID.Scan(chi.URLParam(r, "id")) != nil || !params.EventID.Valid {
		router.RespondWithError(w, http.StatusBadRequest, "ID-ul evenimentului este invalid")
		return
	}

	q := r.URL.Query()
	if q.Has("entryMinutes") || q.Has("result") || q.Has("gateId") {
		switch q.Get("entryMinutes") {
		case "15":
			params.EntryMinutes = 15
		case "30":
			params.EntryMinutes = 30
		case "60":
			params.EntryMinutes = 60
		default:
			router.RespondWithError(w, 400, "Interval invalid")
			return
		}
		params.EntryResult, params.GateID = q.Get("result"), q.Get("gateId")
		var gate pgtype.UUID
		if (params.EntryResult != "" && params.EntryResult != "duplicates" && params.EntryResult != "refusals") ||
			(params.GateID != "" && params.GateID != "unassigned" && (gate.Scan(params.GateID) != nil || !gate.Valid)) {
			router.RespondWithError(w, 400, "Filtru invalid")
			return
		}
		if gate.Valid {
			params.GateID = gate.String()
		}
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	data, err := h.Queries.GetStudioOperations(ctx, params)
	if errors.Is(err, pgx.ErrNoRows) {
		// Avoid disclosing whether a different organizer owns this ID.
		router.RespondWithError(w, http.StatusForbidden, "Nu ai acces la acest eveniment")
		return
	}
	if err != nil {
		router.RespondWithError(w, http.StatusServiceUnavailable, "Statisticile sunt temporar indisponibile")
		return
	}
	router.RespondWithJSON(w, http.StatusOK, json.RawMessage(data))
}
