package tickets

import (
	"context"
	"net/http"
	"time"

	db "pulse-api/db/generated"
	"pulse-api/internal/auth"
	"pulse-api/internal/router"

	"github.com/go-chi/chi/v5"
)

// A client may only refresh its own presence. Access is checked in the same
// statement as the write, and a removed assignment immediately stops counting.
func (h *Handler) HandleTouchStudioStation(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	var args db.TouchStudioStationParams
	actor, err := auth.GetUserIDFromContext(r.Context())
	if err != nil || args.UserID.Scan(actor) != nil || !args.UserID.Valid {
		router.RespondWithError(w, 401, "Autentificare necesară")
		return
	}
	var payload struct {
		Station string `json:"station"`
	}
	if !router.DecodeJSON(w, r, &payload, 1024) {
		return
	}
	args.Station = payload.Station
	if args.EventID.Scan(chi.URLParam(r, "id")) != nil || !args.EventID.Valid || (args.Station != "entry" && args.Station != "desk") {
		router.RespondWithError(w, 400, "Stație invalidă")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	affected, err := h.Queries.TouchStudioStation(ctx, args)
	if err != nil {
		router.RespondWithError(w, 503, "Starea echipei este indisponibilă")
		return
	}
	if affected == 0 {
		router.RespondWithError(w, 403, "Acces indisponibil")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
