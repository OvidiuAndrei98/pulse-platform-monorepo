package adminops

import (
	"context"
	"encoding/base32"
	"github.com/jackc/pgx/v5/pgxpool"
	"net/http"
	"net/http/httptest"
	"os"
	"pulse-api/internal/auth"
	"strings"
	"testing"
	"time"
)

func TestCodeAndPermissions(t *testing.T) {
	if !checkOTP([]byte("12345678901234567890"), 1, "287082") || checkOTP([]byte("12345678901234567890"), 2, "287082") {
		t.Fatal("RFC 6238")
	}
	for _, role := range []string{"support", "moderator", "technical", "revoked", ""} {
		for _, op := range []string{"manage", "reveal", "approve", "commissions", "financial", "export"} {
			if (Actor{Role: role}).can(op) {
				t.Fatalf("%s %s", role, op)
			}
		}
	}
	if reasonOK("token test") || reasonOK("x@y.test") || !reasonOK("Checked in person") {
		t.Fatal("audit redaction")
	}
}
func isolated(t *testing.T) *Handler {
	t.Helper()
	url := os.Getenv("ADMINOPS_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("requires disposable spottr_admin_test")
	}
	if url != "postgres://postgres@127.0.0.1:55448/spottr_admin_test?sslmode=disable" {
		t.Fatal("not isolated")
	}
	pool, err := pgxpool.New(context.Background(), url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return &Handler{Pool: pool, Env: "test", keys: map[string]string{}}
}
func run(t *testing.T, h *Handler, sql string, args ...any) {
	t.Helper()
	if _, err := h.Pool.Exec(context.Background(), sql, args...); err != nil {
		t.Fatal(err)
	}
}
func testUser(t *testing.T, h *Handler) string {
	var id string
	if err := h.Pool.QueryRow(context.Background(), `insert into users(username,email,role,is_active) values(left(gen_random_uuid()::text,14),gen_random_uuid()::text||'@example.invalid','admin',true) returning id::text`).Scan(&id); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		run(t, h, "delete from admin_members where user_id=$1", id)
		run(t, h, "delete from users where id=$1", id)
	})
	return id
}
func TestSession(t *testing.T) {
	h := isolated(t)
	id := testUser(t, h)
	h.keys[id] = base32.StdEncoding.EncodeToString([]byte("12345678901234567890"))
	run(t, h, "insert into admin_members(user_id,role)values($1,'owner')", id)
	req := func(path, body, token string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "/api/v1/admin/"+path, strings.NewReader(body))
		r.Header.Set("Authorization", "Bearer "+token)
		r = r.WithContext(context.WithValue(r.Context(), auth.UserIDKey, id))
		w := httptest.NewRecorder()
		h.Guard(http.HandlerFunc(h.inspect)).ServeHTTP(w, r)
		return w
	}
	if req("inspect", `{"view":"team"}`, "a").Code != 403 {
		t.Fatal("MFA bypass")
	}
	code := otp(h.secret(id), time.Now().Unix()/30)
	if !strings.Contains(req("access", `{"code":"`+code+`"}`, "a").Body.String(), "verified") {
		t.Fatal("challenge")
	}
	if strings.Contains(req("access", `{"code":"`+code+`"}`, "b").Body.String(), "verified") {
		t.Fatal("replay")
	}
	if w := req("inspect", `{"view":"team"}`, "a"); w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	if req("inspect", `{"view":"team"}`, "b").Code != 403 {
		t.Fatal("session leak")
	}
	run(t, h, "delete from admin_sessions where user_id=$1", id)
	if req("inspect", `{"view":"team"}`, "a").Code != 403 {
		t.Fatal("revocation")
	}
}
