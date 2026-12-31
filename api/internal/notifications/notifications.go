package notifications

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"time"

	db "pulse-api/db/generated"
	"pulse-api/internal/auth"
	"pulse-api/internal/common"
	"pulse-api/internal/router"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

const notificationPageSize int32 = 30

type Handler struct {
	Queries *db.Queries
}

func NewHandler(queries *db.Queries) *Handler {
	return &Handler{Queries: queries}
}

type NotificationResponse struct {
	VenueID         string              `json:"venueId,omitempty"`
	VenueObjectID   string              `json:"venueObjectId,omitempty"`
	VenueAction     string              `json:"venueAction,omitempty"`
	EventChange     *EventChangeSummary `json:"eventChange,omitempty"`
	ID              string              `json:"id"`
	Type            string              `json:"type"`
	Title           string              `json:"title"`
	Body            string              `json:"body"`
	EventID         string              `json:"eventId,omitempty"`
	GroupID         string              `json:"groupId,omitempty"`
	OutingPlanID    string              `json:"outingPlanId,omitempty"`
	ActorID         string              `json:"actorId,omitempty"`
	ActorUsername   string              `json:"actorUsername,omitempty"`
	ActorAvatarURL  string              `json:"actorAvatarUrl,omitempty"`
	IsRead          bool                `json:"isRead"`
	CreatedAt       string              `json:"createdAt"`
	ActivityAt      string              `json:"activityAt"`
	ActivityVersion int64               `json:"activityVersion"`
	FriendRequestID string              `json:"friendRequestId,omitempty"`
	EventTitle      string              `json:"eventTitle,omitempty"`
	EventImageURL   string              `json:"eventImageUrl,omitempty"`
	FriendCount     int64               `json:"friendCount,omitempty"`
	Friends         json.RawMessage     `json:"friends,omitempty"`
}

type ListResponse struct {
	Items        []NotificationResponse `json:"items"`
	UnreadCount  int64                  `json:"unreadCount"`
	ReadSnapshot string                 `json:"readSnapshot,omitempty"`
}

func readSnapshotSignature(userID, snapshot string) []byte {
	key, err := auth.JWTSigningKey()
	if err != nil {
		return nil
	}
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte("notification-read:" + userID + ":" + snapshot))
	return mac.Sum(nil)
}

func signReadSnapshot(userID, snapshot string) string {
	signature := readSnapshotSignature(userID, snapshot)
	if signature == nil {
		return ""
	}
	return base64.RawURLEncoding.EncodeToString([]byte(snapshot)) + "." + base64.RawURLEncoding.EncodeToString(signature)
}

func verifyReadSnapshot(userID, token string) (string, bool) {
	payload, signature, found := strings.Cut(token, ".")
	if !found {
		return "", false
	}
	snapshot, err := base64.RawURLEncoding.DecodeString(payload)
	received, signatureErr := base64.RawURLEncoding.DecodeString(signature)
	expected := readSnapshotSignature(userID, string(snapshot))
	return string(snapshot), err == nil && signatureErr == nil && expected != nil && hmac.Equal(received, expected)
}

func userIDFromRequest(r *http.Request) (pgtype.UUID, bool) {
	value, err := auth.GetUserIDFromContext(r.Context())
	if err != nil {
		return pgtype.UUID{}, false
	}

	var userID pgtype.UUID
	if err := userID.Scan(value); err != nil || !userID.Valid {
		return pgtype.UUID{}, false
	}
	return userID, true
}

func (h *Handler) HandleList(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	userID, ok := userIDFromRequest(r)
	if !ok {
		router.RespondWithError(w, http.StatusUnauthorized, "Utilizator neautentificat")
		return
	}

	// Capture before querying the rows so a commit during this response cannot
	// be marked read by a bulk acknowledgement of an older observation.
	snapshot, err := h.Queries.NotificationReadSnapshot(r.Context())
	if err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Notificarile nu au putut fi incarcate")
		return
	}
	rows, err := h.Queries.ListNotifications(r.Context(), db.ListNotificationsParams{
		UserID: userID,
		Limit:  notificationPageSize,
	})
	if err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Notificarile nu au putut fi incarcate")
		return
	}
	unreadCount, err := h.Queries.CountUnreadNotifications(r.Context(), userID)
	if err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Notificarile nu au putut fi incarcate")
		return
	}

	items := make([]NotificationResponse, 0, len(rows))
	for _, row := range rows {
		item := NotificationResponse{
			VenueAction: row.VenueAction.String, VenueID: common.UUIDToString(row.VenueID), VenueObjectID: common.UUIDToString(row.VenueObjectID),
			ID:              common.UUIDToString(row.ID),
			Type:            row.Type,
			Title:           row.Title,
			Body:            row.Body,
			EventID:         common.UUIDToString(row.EventID),
			GroupID:         common.UUIDToString(row.FriendGroupID),
			OutingPlanID:    common.UUIDToString(row.OutingPlanID),
			ActorID:         common.UUIDToString(row.ActorID),
			ActorUsername:   row.ActorUsername,
			ActorAvatarURL:  row.ActorAvatarUrl.String,
			IsRead:          row.ReadAt.Valid,
			CreatedAt:       common.TimestampToString(row.CreatedAt),
			ActivityAt:      row.LastActivityAt.Time.UTC().Format(time.RFC3339Nano),
			ActivityVersion: row.ActivityVersion,
			FriendRequestID: common.UUIDToString(row.FriendshipRequestID),
			EventTitle:      row.EventTitle,
			EventImageURL:   row.EventImageUrl,
			FriendCount:     row.FriendCount,
			Friends:         row.Friends,
		}
		item.applyEventChange(row.ProgramChange)
		items = append(items, item)
	}

	router.RespondWithJSON(w, http.StatusOK, ListResponse{Items: items, UnreadCount: unreadCount,
		ReadSnapshot: signReadSnapshot(userID.String(), snapshot)})
}

func (h *Handler) HandleMarkAllRead(w http.ResponseWriter, r *http.Request) {
	userID, ok := userIDFromRequest(r)
	if !ok {
		router.RespondWithError(w, http.StatusUnauthorized, "Utilizator neautentificat")
		return
	}

	var request struct {
		Snapshot string `json:"snapshot"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 256<<10)).Decode(&request); err != nil {
		router.RespondWithError(w, http.StatusBadRequest, "Snapshot notificari invalid")
		return
	}
	snapshot, valid := verifyReadSnapshot(userID.String(), request.Snapshot)
	if !valid {
		router.RespondWithError(w, http.StatusBadRequest, "Snapshot notificari invalid")
		return
	}
	if err := h.Queries.MarkObservedNotificationsRead(r.Context(), db.MarkObservedNotificationsReadParams{UserID: userID, Snapshot: snapshot}); err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Notificarile nu au putut fi actualizate")
		return
	}
	router.RespondWithJSON(w, http.StatusOK, map[string]bool{"success": true})
}

func (h *Handler) HandleMarkRead(w http.ResponseWriter, r *http.Request) {
	userID, ok := userIDFromRequest(r)
	if !ok {
		router.RespondWithError(w, http.StatusUnauthorized, "Utilizator neautentificat")
		return
	}

	var notificationID pgtype.UUID
	if err := notificationID.Scan(chi.URLParam(r, "id")); err != nil || !notificationID.Valid {
		router.RespondWithError(w, http.StatusBadRequest, "ID notificare invalid")
		return
	}

	var request struct {
		ActivityVersion int64 `json:"activityVersion"`
	}
	err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2048)).Decode(&request)
	if (err != nil && err != io.EOF) || request.ActivityVersion < 0 {
		router.RespondWithError(w, http.StatusBadRequest, "Versiune notificare invalida")
		return
	}
	if err := h.Queries.MarkNotificationRead(r.Context(), db.MarkNotificationReadParams{
		ID:              notificationID,
		UserID:          userID,
		ObservedVersion: request.ActivityVersion,
	}); err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Notificarea nu a putut fi actualizata")
		return
	}

	router.RespondWithJSON(w, http.StatusOK, map[string]bool{"success": true})
}
