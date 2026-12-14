package adminops

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"pulse-api/internal/auth"
)

func stagingConfig(t *testing.T, owner string) {
	t.Helper()
	t.Setenv("SPOTTR_STAGING_ADMIN_OWNER_ID", owner)
	t.Setenv("SPOTTR_ADMIN_OWNER_ID", "")
	t.Setenv("SPOTTR_ADMIN_TOTP_KEYS", "")
	t.Setenv("PUBLIC_API_URL", "https://api-staging.spottr.ro")
	t.Setenv("DB_NAME", "spottr_staging")
	t.Setenv("STRIPE_SECRET_KEY", "sk_test_fixture")
}

func TestStagingSessionBoundaries(t *testing.T) {
	stagingConfig(t, "11111111-2222-4333-8444-555555555555")
	for _, tc := range [][2]string{
		{"PUBLIC_API_URL", "https://api.spottr.ro"}, {"DB_NAME", "spottr"},
		{"STRIPE_SECRET_KEY", "sk_live_fixture"}, {"STRIPE_SECRET_KEY", ""},
		{"SPOTTR_STAGING_ADMIN_OWNER_ID", ""}, {"SPOTTR_STAGING_ADMIN_OWNER_ID", "invalid"},
		{"SPOTTR_ADMIN_TOTP_KEYS", "malformed"}, {"SPOTTR_ADMIN_OWNER_ID", "configured"},
	} {
		t.Run(tc[0], func(t *testing.T) {
			t.Setenv(tc[0], tc[1])
			h := New(nil)
			if h.stagingSession || h.bootstrap == "11111111-2222-4333-8444-555555555555" {
				t.Fatal("staging owner configured outside isolated staging")
			}
		})
	}
}

func TestStagingAdminSession(t *testing.T) {
	db := isolated(t)
	owner, other := testUser(t, db), testUser(t, db)
	stagingConfig(t, owner)
	h := New(db.Pool)
	request := func(id, role, path string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "/api/v1/admin/"+path, strings.NewReader(`{"code":""}`))
		ctx := context.WithValue(r.Context(), auth.UserIDKey, id)
		ctx = context.WithValue(ctx, auth.RoleKey, role)
		ctx = context.WithValue(ctx, auth.IssuedAtKey, time.Now().Add(-time.Hour))
		w := httptest.NewRecorder()
		h.Guard(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			a := actor(r)
			if !a.can("overview") || !a.Fresh {
				t.Fatal("missing authorized actor")
			}
			w.WriteHeader(204)
		})).ServeHTTP(w, r.WithContext(ctx))
		return w
	}
	check := func(id, state, role string) {
		t.Helper()
		w := request(id, "admin", "access")
		var data struct {
			State, Role    string
			StagingSession bool
			Expires        time.Time
		}
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &data) != nil || data.State != state || data.Role != role {
			t.Fatal("unexpected access", w.Code, w.Body.String())
		}
		if state == "verified" && (!data.StagingSession || !data.Expires.After(time.Now())) {
			t.Fatal("expected a time-limited staging access response")
		}
	}
	check(other, "denied", "")
	if request(owner, "user", "inspect").Code != 403 {
		t.Fatal("wrong role")
	}
	run(t, h, "update users set is_active=false where id=$1", owner)
	if request(owner, "admin", "inspect").Code != 403 {
		t.Fatal("inactive account")
	}
	run(t, h, "update users set is_active=true where id=$1", owner)
	check(owner, "verified", "owner")
	if request(owner, "admin", "inspect").Code != 204 {
		t.Fatal("owner could not enter console")
	}
	run(t, h, "insert into admin_members(user_id,role)values($1,'support')", other)
	check(other, "verified", "support")
	if request(other, "admin", "commissions").Code != 403 {
		t.Fatal("restricted role acquired owner permissions")
	}
	run(t, h, "update admin_members set role='revoked' where user_id=$1", owner)
	check(owner, "denied", "")
	if request(owner, "admin", "transition").Code != 403 {
		t.Fatal("revoked owner")
	}
	var proofs, audits int
	if err := h.Pool.QueryRow(context.Background(), "select (select count(*) from admin_sessions where user_id=$1), (select count(*) from admin_audit where actor=$1 and operation='access')", owner).Scan(&proofs, &audits); err != nil || proofs != 0 || audits < 2 {
		t.Fatal("expected audit records without MFA proofs", err)
	}
}
