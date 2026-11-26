package interactions

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	db "pulse-api/db/generated"
	"pulse-api/internal/auth"
)

const requestRecipient = "00000000-0000-4000-8000-000000000001"
const requestSender = "00000000-0000-4000-8000-000000000002"
const requestNotice = "00000000-0000-4000-8000-000000000003"

type friendResponseStore struct {
	t               *testing.T
	status          string
	changed, failed bool
	calls           int
}

func (s *friendResponseStore) QueryRow(_ context.Context, query string, args ...any) pgx.Row {
	s.t.Helper()
	s.calls++
	if !strings.HasPrefix(query, "-- name: RespondToCurrentFriendRequest ") || args[0] != s.status ||
		args[1].(pgtype.UUID).String() != requestSender || args[2].(pgtype.UUID).String() != requestRecipient ||
		args[4].(pgtype.UUID).String() != requestNotice {
		s.t.Fatal("response did not pass the exact displayed notice and direction")
	}
	if s.failed {
		return friendResponseErrorRow{}
	}
	var id pgtype.UUID
	_ = id.Scan(requestNotice)
	return publicProfileTestRow{s.changed, []pgtype.UUID{id}}
}

type friendResponseErrorRow struct{}

func (friendResponseErrorRow) Scan(...any) error { return errors.New("test database unavailable") }
func (s *friendResponseStore) Query(context.Context, string, ...any) (pgx.Rows, error) {
	s.t.Fatal("unexpected list query")
	return nil, nil
}
func (s *friendResponseStore) Exec(context.Context, string, ...any) (pgconn.CommandTag, error) {
	s.t.Fatal("response must update the relationship and its notifications atomically")
	return pgconn.CommandTag{}, nil
}

func runFriendResponse(t *testing.T, store *friendResponseStore, body string) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequest(http.MethodPut, "/friends/request/"+requestSender, strings.NewReader(body))
	route := chi.NewRouteContext()
	route.URLParams.Add("userId", requestSender)
	ctx := context.WithValue(r.Context(), chi.RouteCtxKey, route)
	ctx = context.WithValue(ctx, auth.UserIDKey, requestRecipient)
	w := httptest.NewRecorder()
	NewHandler(db.New(store)).HandleRespondToFriendRequest(w, r.WithContext(ctx))
	return w
}

func TestFriendRequestResponseUsesExactNoticeForEitherAction(t *testing.T) {
	for _, status := range []string{"accepted", "declined"} {
		s := &friendResponseStore{t: t, status: status, changed: true}
		w := runFriendResponse(t, s, `{"status":"`+status+`","notificationId":"`+requestNotice+`"}`)
		if w.Code != http.StatusOK || s.calls != 1 || !strings.Contains(w.Body.String(), requestNotice) {
			t.Fatalf("%s: %d %s", status, w.Code, w.Body.String())
		}
	}
}

func TestFriendRequestResponseRejectsStaleOrMissingIdentity(t *testing.T) {
	s := &friendResponseStore{t: t, status: "accepted"}
	w := runFriendResponse(t, s, `{"status":"accepted","notificationId":"`+requestNotice+`"}`)
	if w.Code != http.StatusNotFound || s.calls != 1 {
		t.Fatalf("stale response: %d", w.Code)
	}
	for _, body := range []string{`{"status":"accepted"}`, `{"status":"declined","notificationId":"bad"}`, `{}`} {
		w = runFriendResponse(t, s, body)
		if w.Code != http.StatusBadRequest || s.calls != 1 {
			t.Fatalf("invalid response: %d", w.Code)
		}
	}
	s.failed = true
	w = runFriendResponse(t, s, `{"status":"accepted","notificationId":"`+requestNotice+`"}`)
	if w.Code != http.StatusInternalServerError || s.calls != 2 {
		t.Fatalf("failed response: %d", w.Code)
	}
}
