package outings

import (
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"net/http"
	"pulse-api/internal/router"
)

func (h *Handler) ticketStatus(w http.ResponseWriter, r *http.Request, actor pgtype.UUID) error {
	var req struct {
		MembershipID   string `json:"membershipId"`
		DecisionRound  int    `json:"decisionRound"`
		DeclaredTicket *bool  `json:"declaredTicket,omitempty"`
		ShareStatus    bool   `json:"shareStatus"`
		NeedsTicket    bool   `json:"needsTicket"`
	}
	if err := body(r, &req); err != nil {
		return err
	}
	id, err := uuid(chi.URLParam(r, "planID"))
	if err != nil {
		return err
	}
	tx, err := h.Pool.Begin(r.Context())
	if err != nil {
		return err
	}
	defer tx.Rollback(r.Context())
	p, err := lockPlanning(r.Context(), tx, id, actor)
	if err != nil {
		return err
	}
	if !p.chosen.Valid || req.MembershipID == "" || req.DecisionRound < 1 {
		return conflict("PLAN_CHANGED")
	}
	if err = checkPlanScope(r.Context(), tx, id, actor, req.MembershipID, req.DecisionRound, 0); err != nil {
		return err
	}
	if req.DeclaredTicket == nil || *req.DeclaredTicket {
		if err = requireOpenDestination(r.Context(), tx, id, p.chosen); err != nil {
			return err
		}
	}
	_, err = tx.Exec(r.Context(), `UPDATE outing_plan_members SET ticket_status_shared=$3,needs_ticket=$4,declared_ticket=COALESCE($5,declared_ticket) WHERE plan_id=$1 AND user_id=$2 AND (ticket_status_shared,needs_ticket,declared_ticket) IS DISTINCT FROM ($3,$4,COALESCE($5,declared_ticket))`, id, actor, req.ShareStatus, req.NeedsTicket, req.DeclaredTicket)
	if err != nil {
		return err
	}

	if err = tx.Commit(r.Context()); err != nil {
		return err
	}
	router.RespondWithJSON(w, 200, map[string]bool{"ok": true})
	return nil
}
