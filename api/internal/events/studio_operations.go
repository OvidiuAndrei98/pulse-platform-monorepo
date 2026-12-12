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
