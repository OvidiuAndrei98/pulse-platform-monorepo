package tickets

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	db "pulse-api/db/generated"
	"pulse-api/internal/common"
	"pulse-api/internal/router"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

type admission struct {
	event, user, gate, attempt pgtype.UUID
	credential                 string
	manual                     bool
}

func (h *Handler) serveAdmission(w http.ResponseWriter, r *http.Request, event, user, gate pgtype.UUID, manual bool) {
	w.Header().Set("Cache-Control", "no-store")
	var input struct {
		ValidationHash string `json:"validationHash"`
		Code           string `json:"code"`
		AttemptID      string `json:"attemptId"`
	}
	if !router.DecodeJSON(w, r, &input, 4096) {
		return
	}
	a := admission{event: event, user: user, gate: gate, manual: manual, credential: input.ValidationHash}
	if manual {
		a.credential = input.Code
	}
	if input.AttemptID != "" && (a.attempt.Scan(input.AttemptID) != nil || !a.attempt.Valid) {
		router.RespondWithError(w, 400, "ID invalid")
		return
	}
	result, status, message := h.admit(r.Context(), a)
	if !result.Replayed {
		h.recordOnlineRejection(r.Context(), event, gate, result.Status, status)
	}
	if message != "" {
		respondValidationError(w, result.Status, status, message)
		return
	}
	router.RespondWithJSON(w, status, result)
}

type admissionResult struct {
	Receipt TicketValidationResponse
	Code    int
	Message string
}

func admissionUnavailable() (TicketValidationResponse, int, string) {
	return TicketValidationResponse{}, 503, "Validarea este temporar indisponibila"
}

// All entry routes acquire the edition before staff, order and document locks.
// Gate sessions never grant registry access, even when presenting an exact code.
func (h *Handler) admit(ctx context.Context, a admission) (TicketValidationResponse, int, string) {
	if a.manual {
		if len(a.credential) > 24 {
			return TicketValidationResponse{}, 400, "Cod invalid"
		}
		a.credential = normalizeEntryCode(a.credential)
	} else {
		a.credential, _ = parseValidationHash(a.credential)
	}
	if a.credential == "" {
		return TicketValidationResponse{}, 400, "Codul biletului este invalid"
	}
	tx, err := h.DB.Begin(ctx)
	if err != nil {
		return admissionUnavailable()
	}
	defer tx.Rollback(ctx)
	var owner pgtype.UUID
	var status string
	var external bool
	var opens, closes pgtype.Timestamptz
	err = tx.QueryRow(ctx, `SELECT organizer_id,status,external_ticket_url IS NOT NULL,access_starts_at,least(access_ends_at,end_time)
 FROM events WHERE id=$1 FOR SHARE`, a.event).Scan(&owner, &status, &external, &opens, &closes)
	if errors.Is(err, pgx.ErrNoRows) {
		return TicketValidationResponse{}, 404, "Eveniment indisponibil"
	}
	if err != nil {
		return admissionUnavailable()
	}
	q := h.Queries.WithTx(tx)
	actor, kind := a.user, "user"
	if a.gate.Valid {
		actor, kind = a.gate, "gate"
		var id pgtype.UUID
		err = tx.QueryRow(ctx, "SELECT id FROM event_scanner_access WHERE id=$1 AND event_id=$2 FOR SHARE", a.gate, a.event).Scan(&id)
		if err == nil {
			var grant db.GetScannerAccessByIDRow
			grant, err = q.GetScannerAccessByID(ctx, a.gate)
			if err == nil && (!grant.Eligible || grant.RevokedAt.Valid || time.Now().Before(grant.StartsAt.Time) || !time.Now().Before(grant.EndsAt.Time)) {
				err = pgx.ErrNoRows
			}
		}
	} else if a.user != owner {
		var staff pgtype.UUID
		err = tx.QueryRow(ctx, "SELECT user_id FROM event_validation_staff WHERE event_id=$1 AND user_id=$2 FOR SHARE", a.event, a.user).Scan(&staff)
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return TicketValidationResponse{}, 403, "Accesul la scanare nu mai este activ"
	}
	if err != nil {
		return admissionUnavailable()
	}

	// A conflicting insert waits for the original transaction. No credential,
	// holder name or contact information is stored in the retry journal.
	key := []any{a.event, kind, actor, a.attempt}
	if a.attempt.Valid {
		source := "qr"
		if a.manual {
			source = "manual"
		}
		digest := sha256.Sum256([]byte(source + ":" + a.credential))
		tag, err := tx.Exec(ctx, `INSERT INTO admission_attempts(event_id,actor_kind,actor_id,attempt_id,fingerprint)
  VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`, append(key, digest[:])...)
		if err != nil {
			return admissionUnavailable()
		}
		if tag.RowsAffected() == 0 {
			var found, raw []byte
			err = tx.QueryRow(ctx, `SELECT fingerprint,response FROM admission_attempts WHERE event_id=$1 AND actor_kind=$2 AND actor_id=$3 AND attempt_id=$4`, key...).Scan(&found, &raw)
			if err != nil {
				return admissionUnavailable()
			}
			if !bytes.Equal(found, digest[:]) {
				return TicketValidationResponse{}, 409, "ID folosit pentru alta operatiune"
			}
			var previous admissionResult
			if json.Unmarshal(raw, &previous) != nil {
				return admissionUnavailable()
			}
			previous.Receipt.Replayed = true
			return previous.Receipt, previous.Code, previous.Message
		}
	}
	var receipt TicketValidationResponse
	code, message := 200, ""
	if external || (status != "published" && status != "scheduled") {
		receipt = TicketValidationResponse{Status: "invalid", Reason: "unavailable"}
		code, message = http.StatusNotFound, "Eveniment indisponibil"
	} else {
		receipt, code, message = a.consume(ctx, tx, q, opens, closes)
	}
	if receipt.Status == "already_validated" && receipt.TicketID != "" {
		// Expose the station label, never the temporary operator's credentials.
		err = tx.QueryRow(ctx, `SELECT label FROM event_scanner_access WHERE event_id=$1 AND id=coalesce(
          (SELECT validated_by_scanner_access_id FROM tickets WHERE id=$2),
          (SELECT validated_by_scanner_access_id FROM invitation_tickets WHERE id=$2))`, a.event, receipt.TicketID).Scan(&receipt.GateLabel)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return admissionUnavailable()
		}
	}
	if code >= 500 {
		return receipt, code, message
	}
	if receipt.Reason == "" {
		receipt.Reason = receipt.Status
	}
	if a.attempt.Valid {
		minimal := receipt
		minimal.Holder, minimal.InvitationLabel = "", ""
		raw, err := json.Marshal(admissionResult{minimal, code, message})
		if err != nil {
			return admissionUnavailable()
		}
		if _, err = tx.Exec(ctx, `UPDATE admission_attempts SET response=$5
    WHERE event_id=$1 AND actor_kind=$2 AND actor_id=$3 AND attempt_id=$4`, append(key, raw)...); err != nil {
			return admissionUnavailable()
		}
		if a.attempt.Bytes[0] < 4 {
			if _, err = tx.Exec(ctx, `DELETE FROM admission_attempts WHERE ctid IN
    (SELECT ctid FROM admission_attempts WHERE created_at<now()-interval '7 days' ORDER BY created_at LIMIT 256 FOR UPDATE SKIP LOCKED)`); err != nil {
				return admissionUnavailable()
			}
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return admissionUnavailable()
	}
	if receipt.Status == "valid" {
		h.publishAdmission(ctx, a.event)
	}
	return receipt, code, message
}

func (a admission) consume(ctx context.Context, tx pgx.Tx, q *db.Queries, opens, closes pgtype.Timestamptz) (TicketValidationResponse, int, string) {
	hash := a.credential
	if a.manual {
		err := tx.QueryRow(ctx, `SELECT t.validation_hash FROM ticket_entry_codes c
   JOIN tickets t ON t.id=c.ticket_id JOIN ticket_types tt ON tt.id=t.ticket_type_id
   WHERE c.code=$1 AND tt.event_id=$2`, a.credential, a.event).Scan(&hash)
		if errors.Is(err, pgx.ErrNoRows) {
			return TicketValidationResponse{Status: "invalid"}, 404, "Cod invalid pentru acest eveniment"
		}
		if err != nil {
			return admissionUnavailable()
		}
	}
	// A pending refund, transfer or another scan can hold locks beyond closing.
	// Read one admission instant *after* waiting for the authoritative rows.
	if _, err := tx.Exec(ctx, `SELECT t.id FROM tickets t JOIN orders o ON o.id=t.order_id
	 WHERE t.validation_hash=$1 AND o.event_id=$2 FOR SHARE OF o FOR UPDATE OF t`, hash, a.event); err != nil {
		return admissionUnavailable()
	}
	if _, err := tx.Exec(ctx, "SELECT id FROM invitation_tickets WHERE event_id=$1 AND validation_hash=$2 FOR UPDATE", a.event, hash); err != nil {
		return admissionUnavailable()
	}
	var at time.Time
	if err := tx.QueryRow(ctx, "SELECT clock_timestamp()").Scan(&at); err != nil {
		return admissionUnavailable()
	}
	if a.gate.Valid {
		grant, err := q.GetScannerAccessByID(ctx, a.gate)
		if err != nil {
			return admissionUnavailable()
		}
		if at.Before(grant.StartsAt.Time) || !at.Before(grant.EndsAt.Time) {
			return TicketValidationResponse{}, 403, "Accesul la scanare nu mai este activ"
		}
	}
	if opens.Valid && at.Before(opens.Time) {
		return TicketValidationResponse{Status: "invalid", Reason: "too_early"}, 200, ""
	}
	if !closes.Valid || !at.Before(closes.Time) {
		return TicketValidationResponse{Status: "invalid", Reason: "entry_closed"}, 200, ""
	}
	if gate, err := assignedGate(ctx, tx, a.event, hash); err != nil {
		return admissionUnavailable()
	} else if gate != "" {
		return TicketValidationResponse{Status: "invalid", Reason: "other_gate", GateLabel: gate}, 200, ""
	}
	if inv, handled, err := validateInvitation(ctx, q, a.event, hash, at, a.user, a.gate); err != nil {
		return admissionUnavailable()
	} else if handled {
		result := TicketValidationResponse{Status: inv["status"].(string), TicketID: inv["ticketId"].(string), TicketType: inv["ticketType"].(string), EventID: common.UUIDToString(a.event), EventTitle: inv["eventTitle"].(string)}
		if result.TicketType == "" {
			result.TicketType = "Invitation"
		}
		if a.user.Valid {
			result.InvitationLabel = registryHolder(inv["invitationLabel"].(string))
		}
		if stamp := inv["validatedAt"].(time.Time); !stamp.IsZero() {
			result.ValidatedAt = stamp.UTC().Format(time.RFC3339)
		}
		if result.Status == "invalid" {
			result.Reason = "session_closed"
		}
		if result.Status == "valid" {
			result.Reason = "invitation"
		}
		return result, 200, ""
	}
	return consumeTicket(ctx, q, a.event, hash, a.user, a.gate, at)
}
