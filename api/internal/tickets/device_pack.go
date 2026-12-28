package tickets

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"strconv"
	"time"

	db "pulse-api/db/generated"
	"pulse-api/internal/common"
	"pulse-api/internal/router"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

type accessWindow struct {
	StartsAt time.Time `json:"startsAt"`
	EndsAt   time.Time `json:"endsAt"`
}

// V3 is a device projection of the immutable v2 database snapshot. Never
// deliver raw, reusable QR credentials to a v3 device.
func (h *Handler) devicePack(w http.ResponseWriter, r *http.Request, tx pgx.Tx, event db.GetEventForValidationRow, user pgtype.UUID) {
	ctx := r.Context()
	query := r.URL.Query()
	var device pgtype.UUID
	if query.Get("version") != "3" || device.Scan(query.Get("deviceId")) != nil || !device.Valid {
		router.RespondWithError(w, 400, "DEVICE_REQUIRED")
		return
	}
	var gate, gates int
	if query.Has("gate") || query.Has("gates") {
		gate, _ = strconv.Atoi(query.Get("gate"))
		gates, _ = strconv.Atoi(query.Get("gates"))
		if os.Getenv("SPOTTR_EXCLUSIVE_ENTRY") != "1" || event.OrganizerID != user {
			router.RespondWithError(w, 403, "PARTITION_NOT_AVAILABLE")
			return
		}
		if gate < 1 || gate > gates || gates < 2 || gates > 16 {
			router.RespondWithError(w, 400, "INVALID_GATE")
			return
		}
	}
	pack := OfflineValidationSnapshotResponse{FormatVersion: 3, DeviceID: common.UUIDToString(device), Gate: gate, Gates: gates, EventID: common.UUIDToString(event.ID), EventTitle: event.Title, Tickets: []OfflineTicketSnapshot{}}
	var id pgtype.UUID
	var created, expiry time.Time
	// A lost HTTP response must not strand the gate. Redeliver only to its
	// original device, with the original expiry, never a second authority.
	err := pgx.ErrNoRows
	if gate != 0 {
		err = tx.QueryRow(ctx, `SELECT id,created_at,expires_at FROM offline_validation_snapshots
 WHERE event_id=$1 AND created_by_user_id=$2 AND device_id=$3 AND gate=$4 AND gates=$5
 AND schedule_changed_at IS NULL AND expires_at>now() FOR SHARE`, event.ID, user, device, gate, gates).Scan(&id, &created, &expiry)
	}
	fresh := errors.Is(err, pgx.ErrNoRows)
	if fresh {
		err = tx.QueryRow(ctx, `INSERT INTO offline_validation_snapshots(event_id,created_by_user_id,ticket_count,expires_at,format_version,device_id,gate,gates)
 SELECT id,$2,0,least(end_time,access_ends_at,now()+interval '24 hours'),2,$3,nullif($4::smallint,0),nullif($5::smallint,0)
 FROM events WHERE id=$1 AND least(end_time,access_ends_at)>now() AND coalesce(access_starts_at,now())<now()+interval '24 hours'
 RETURNING id,created_at,expires_at`, event.ID, user, device, gate, gates).Scan(&id, &created, &expiry)
	}
	if err != nil {
		router.RespondWithError(w, 409, "OFFLINE_PACK_UNAVAILABLE")
		return
	}
	pack.SnapshotID = common.UUIDToString(id)
	pack.GeneratedAt = created.UTC().Format(time.RFC3339Nano)
	pack.ExpiresAt = expiry.UTC().Format(time.RFC3339Nano)
	if fresh {
		_, err = tx.Exec(ctx, `UPDATE offline_validation_snapshot_entries SET fingerprint=encode(sha256(convert_to(validation_hash,'UTF8')),'hex') WHERE snapshot_id=$1`, id)
	}
	if err != nil {
		router.RespondWithError(w, 503, "SNAPSHOT_FAILED")
		return
	}
	rows, err := tx.Query(ctx, `WITH windows AS MATERIALIZED (
 SELECT tt.id,coalesce(jsonb_agg(jsonb_build_object('startsAt',greatest(s.start_time,e.access_starts_at,$3::timestamptz),
 'endsAt',least(s.end_time,s.last_entry_at,e.access_ends_at,$4::timestamptz))) FILTER (WHERE s.session_id IS NOT NULL AND
 greatest(s.start_time,e.access_starts_at,$3)<least(s.end_time,s.last_entry_at,e.access_ends_at,$4)),'[]') AS ranges
 FROM events e JOIN ticket_types tt ON tt.event_id=e.id LEFT JOIN LATERAL event_night_sessions(e) s ON s.session_id=ANY(tt.session_ids)
 WHERE e.id=$2 AND tt.session_ids IS NOT NULL GROUP BY tt.id)
 SELECT se.ticket_id::text,se.fingerprint,se.ticket_type,se.kind,
 coalesce(w.ranges,jsonb_build_array(jsonb_build_object('startsAt',greatest(e.access_starts_at,$3),'endsAt',$4)))
 FROM offline_validation_snapshot_entries se JOIN events e ON e.id=$2
 LEFT JOIN tickets t ON t.id=se.ticket_id AND se.kind='ticket'
 LEFT JOIN invitation_tickets i ON i.id=se.ticket_id AND se.kind='invitation'
 LEFT JOIN windows w ON w.id=coalesce(t.ticket_type_id,i.ticket_type_id)
 WHERE se.snapshot_id=$1 AND ($5::int=0 OR 1+get_byte(decode(se.fingerprint,'hex'),0)%nullif($5,0)=$6)
 ORDER BY se.ticket_id`, id, event.ID, created, expiry, gates, gate)
	if err != nil {
		router.RespondWithError(w, 503, "SNAPSHOT_READ_FAILED")
		return
	}
	defer rows.Close()
	for rows.Next() {
		var t OfflineTicketSnapshot
		var raw []byte
		if rows.Scan(&t.TicketID, &t.ValidationHash, &t.TicketType, &t.Kind, &raw) != nil || json.Unmarshal(raw, &t.Windows) != nil {
			router.RespondWithError(w, 503, "SNAPSHOT_READ_FAILED")
			return
		}
		if len(t.Windows) > 0 {
			pack.Tickets = append(pack.Tickets, t)
		}
	}
	if rows.Err() != nil || tx.Commit(ctx) != nil {
		router.RespondWithError(w, 503, "SNAPSHOT_FAILED")
		return
	}
	pack.TicketCount = int32(len(pack.Tickets))
	router.RespondWithJSON(w, 200, pack)
}

func resolveOfflineCredential(ctx context.Context, tx pgx.Tx, event, user, snapshot pgtype.UUID, device, value string) (string, error) {
	var bound string
	var credential *string
	err := tx.QueryRow(ctx, `SELECT coalesce(s.device_id::text,''),i.validation_hash FROM offline_validation_snapshots s
 LEFT JOIN offline_validation_snapshot_entries i ON i.snapshot_id=s.id AND i.fingerprint=$4 AND
 (s.gate IS NULL OR 1+get_byte(decode(i.fingerprint,'hex'),0)%s.gates=s.gate)
 WHERE s.id=$1 AND s.event_id=$2 AND s.created_by_user_id=$3 FOR SHARE OF s`, snapshot, event, user, value).Scan(&bound, &credential)
	if err != nil {
		return "", err
	}
	if bound == "" {
		return value, nil
	}
	if bound != device || credential == nil {
		return "", errors.New("offline authority mismatch")
	}
	_, err = tx.Exec(ctx, "SELECT set_config('spottr.entry_snapshot',$1,true)", common.UUIDToString(snapshot))
	return *credential, err
}

func assignedGate(ctx context.Context, tx pgx.Tx, event pgtype.UUID, hash string) (string, error) {
	var gate int
	err := tx.QueryRow(ctx, `SELECT s.gate FROM offline_validation_snapshots s
 JOIN offline_validation_snapshot_entries i ON i.snapshot_id=s.id
 WHERE s.event_id=$1 AND s.gate IS NOT NULL AND i.fingerprint=encode(sha256(convert_to($2,'UTF8')),'hex')
 AND 1+get_byte(decode(i.fingerprint,'hex'),0)%s.gates=s.gate LIMIT 1`, event, hash).Scan(&gate)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	return strconv.Itoa(gate), nil
}
