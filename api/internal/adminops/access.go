// Package adminops owns the private operations console. It never uses buyer inboxes.
package adminops

import (
	"context"
	"crypto/hmac"
	"crypto/sha1"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base32"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"pulse-api/internal/availability"
	"regexp"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"pulse-api/internal/auth"
	"pulse-api/internal/venues"
)

type Handler struct {
	SendTickets    func(context.Context, pgx.Tx, string) error
	Mail           Mail
	Pool           *pgxpool.Pool
	Env            string
	keys           map[string]string
	bootstrap      string
	stagingSession bool
}

var uuid = regexp.MustCompile("^[a-f0-9]{8}-([a-f0-9]{4}-){3}[a-f0-9]{12}$")

func New(pool *pgxpool.Pool) *Handler {
	h := &Handler{Pool: pool, Env: availability.Environment(), bootstrap: os.Getenv("SPOTTR_ADMIN_OWNER_ID")}
	if json.Unmarshal([]byte(os.Getenv("SPOTTR_ADMIN_TOTP_KEYS")), &h.keys) != nil {
		h.keys = nil
	}
	// Opt in through the isolated staging task only. Missing or malformed MFA
	// configuration is never itself a reason to use account authentication.
	owner := os.Getenv("SPOTTR_STAGING_ADMIN_OWNER_ID")
	if uuid.MatchString(owner) && h.Env == "test" && h.bootstrap == "" &&
		os.Getenv("SPOTTR_ADMIN_TOTP_KEYS") == "" && os.Getenv("DB_NAME") == "spottr_staging" &&
		os.Getenv("PUBLIC_API_URL") == "https://api-staging.spottr.ro" {
		h.stagingSession = true
		h.bootstrap = owner
	}
	return h
}

var rights = map[string][]string{
	"owner":     {"venueVerifications", "overview", "alerts", "search", "organizers", "verifications", "cancellations", "refunds", "invoices", "commissions", "errors", "style-guide", "events", "orders", "users", "promotions", "health", "team", "audit", "reports", "summary", "controls", "rules", "claim", "financial", "export", "approve", "edit", "reveal", "resend", "moderate", "manage", "flag"},
	"finance":   {"overview", "alerts", "search", "organizers", "cancellations", "refunds", "invoices", "commissions", "events", "orders", "promotions", "reports", "summary", "claim", "financial", "export", "approve", "edit", "reveal"},
	"support":   {"overview", "alerts", "search", "events", "orders", "users", "claim", "resend"},
	"technical": {"overview", "alerts", "search", "events", "errors", "health", "controls", "claim", "flag", "style-guide", "diagnosticExport"},
	"moderator": {"overview", "alerts", "search", "users", "events", "claim", "moderate"},
}

type Actor struct {
	ID, Role string
	Fresh    bool
}

func (a Actor) can(p string) bool {
	for _, v := range rights[a.Role] {
		if p == v {
			return true
		}
	}
	return false
}

type subjectKey struct{}

func actor(r *http.Request) Actor { a, _ := r.Context().Value(subjectKey{}).(Actor); return a }
func reply(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "private, no-store")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(data)
}
func fail(w http.ResponseWriter, status int, code string) {
	reply(w, status, map[string]string{"error": code})
}
func decode(r *http.Request, v any) bool {
	b, err := io.ReadAll(io.LimitReader(r.Body, 8193))
	if err != nil || len(b) > 8192 {
		return false
	}
	d := json.NewDecoder(strings.NewReader(string(b)))
	d.DisallowUnknownFields()
	return d.Decode(v) == nil && d.Decode(&struct{}{}) == io.EOF
}
func (h *Handler) audit(ctx context.Context, a Actor, op, obj, result string) error {
	_, err := h.Pool.Exec(ctx, "insert into admin_audit(actor,operation,object_id,result) values($1,$2,nullif($3,'')::uuid,$4)", a.ID, op, obj, result)
	return err
}
func (h *Handler) secret(id string) []byte {
	k, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(strings.TrimRight(strings.ToUpper(h.keys[id]), "="))
	if err != nil || len(k) < 20 {
		return nil
	}
	return k
}
func (h *Handler) enrolled(id string) bool {
	return h.stagingSession || len(h.secret(id)) > 0
}

// AuthMiddleware has already checked the account, bearer expiry and session
// version. Re-read membership on every request, including revocations. Never
// mint an MFA proof or restore a revoked owner through the staging shortcut.
func (h *Handler) stagingActor(r *http.Request, id string) (Actor, error) {
	a := Actor{ID: id}
	ctx := r.Context()
	role, _ := auth.GetRoleFromContext(ctx)
	if _, err := auth.GetIssuedAtFromContext(ctx); err != nil || role != "admin" {
		return a, nil
	}
	if id == h.bootstrap && r.Method == "POST" && strings.HasSuffix(r.URL.Path, "/admin/access") {
		if _, err := h.Pool.Exec(ctx, `insert into admin_members(user_id,role)
			select id,'owner' from users where id=$1 and role='admin' and is_active
			and not exists(select 1 from admin_members) on conflict do nothing`, id); err != nil {
			return a, err
		}
	}
	err := h.Pool.QueryRow(ctx, `select m.role from admin_members m join users u on u.id=m.user_id
		where m.user_id=$1 and u.role='admin' and u.is_active`, id).Scan(&a.Role)
	if err == pgx.ErrNoRows {
		return a, nil
	}
	a.Fresh = err == nil && rights[a.Role] != nil
	return a, err
}

func (h *Handler) session(r *http.Request, id string) (Actor, time.Time, error) {
	a := Actor{ID: id}
	var at time.Time
	key := h.secret(id)
	if len(key) == 0 {
		return a, at, nil
	}
	// Bind a proof to this bearer and enrollment. Rotation invalidates old proofs.
	proof := hmac.New(sha256.New, key)
	proof.Write([]byte(r.Header.Get("Authorization")))
	hash := proof.Sum(nil)
	ctx := r.Context()
	if id == h.bootstrap && uuid.MatchString(id) {
		if _, err := h.Pool.Exec(ctx, "insert into admin_members(user_id,role) select $1,'owner' where not exists(select 1 from admin_members) on conflict do nothing", id); err != nil {
			return a, at, err
		}
	}
	err := h.Pool.QueryRow(ctx, `select coalesce(m.role,''),coalesce(s.verified_at,'epoch'::timestamptz)
 from users u left join admin_members m on m.user_id=u.id left join admin_sessions s on s.user_id=m.user_id and s.session_hash=$2 where u.id=$1 and u.role='admin' and u.is_active`, id, hash).Scan(&a.Role, &at)
	if err != nil || rights[a.Role] == nil {
		return a, time.Time{}, err
	}
	if strings.HasSuffix(r.URL.Path, "/admin/access") {
		var in struct {
			Code string `json:"code"`
		}
		if !decode(r, &in) {
			return a, time.Time{}, fmt.Errorf("access")
		}
		if in.Code != "" {
			step := time.Now().Unix() / 30
			if !checkOTP(key, step, in.Code) {
				return a, time.Time{}, nil
			}
			err = h.Pool.QueryRow(ctx, `with granted as (update admin_members set last_step=$2 where user_id=$1 and last_step<$2 and role=$4 returning user_id)
 insert into admin_sessions(user_id,session_hash) select user_id,$3 from granted on conflict(user_id,session_hash) do update set verified_at=now() returning verified_at`, id, step, hash, a.Role).Scan(&at)
			if err != nil {
				return a, time.Time{}, nil
			}
		}
	}
	a.Fresh = time.Since(at) < 5*time.Minute
	return a, at, nil
}

// RFC 6238, SHA-1 profile, six digits. Only the current time step is accepted.
func checkOTP(key []byte, step int64, code string) bool {
	if len(code) != 6 || len(key) < 20 {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(code), []byte(otp(key, step))) == 1
}
func otp(key []byte, step int64) string {
	var msg [8]byte
	binary.BigEndian.PutUint64(msg[:], uint64(step))
	mac := hmac.New(sha1.New, key)
	mac.Write(msg[:])
	sum := mac.Sum(nil)
	offset := sum[len(sum)-1] & 15
	expected := fmt.Sprintf("%06d", (binary.BigEndian.Uint32(sum[offset:])&0x7fffffff)%1000000)
	return expected
}
func (h *Handler) Guard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "private, no-store")
		id, err := auth.GetUserIDFromContext(r.Context())
		if err != nil || !uuid.MatchString(id) {
			fail(w, 403, "ADMIN_REQUIRED")
			return
		}
		_, path, ok := strings.Cut(r.URL.Path, "/admin/")
		if !ok {
			fail(w, 403, "ADMIN_REQUIRED")
			return
		}
		var a Actor
		var at time.Time
		if h.stagingSession {
			a, err = h.stagingActor(r, id)
		} else {
			a, at, err = h.session(r, id)
		}
		if err != nil {
			fail(w, 503, "ADMIN_ACCESS_UNAVAILABLE")
			return
		}
		state := "verified"
		switch {
		case !h.enrolled(id):
			state = "unconfigured"
		case rights[a.Role] == nil:
			state = "denied"
		case !h.stagingSession && time.Since(at) >= 15*time.Minute:
			state = "mfa"
		}
		if path == "access" && r.Method == "POST" {
			resp := map[string]any{"environment": h.Env, "state": state, "role": "", "permissions": []string{}}
			if state == "verified" {
				resp["role"] = a.Role
				resp["permissions"] = rights[a.Role]
				if h.stagingSession {
					// Limit the client's permission snapshot even when the account session lasts longer.
					resp["stagingSession"] = true
					resp["expires"] = time.Now().Add(15 * time.Minute)
				} else {
					resp["expires"] = at.Add(15 * time.Minute)
					resp["sensitiveUntil"] = at.Add(5 * time.Minute)
				}
			}
			if h.audit(r.Context(), a, "access", "", state) != nil {
				fail(w, 503, "AUDIT_UNAVAILABLE")
				return
			}
			reply(w, 200, resp)
			return
		}
		if state != "verified" {
			if h.stagingSession {
				fail(w, 403, "ADMIN_FORBIDDEN")
			} else {
				fail(w, 403, "ADMIN_MFA_REQUIRED")
			}
			return
		}
		ctx := context.WithValue(r.Context(), subjectKey{}, a)
		r = r.WithContext(ctx)
		if path == "inspect" || path == "transition" {
			next.ServeHTTP(w, r)
			return
		}
		// Legacy endpoints returning contact fields require explicit disclosure access.
		p := strings.Split(path, "/")[0]
		permission := map[string]string{"venues": "venueVerifications", "organizers": "verifications", "organizer-directory": "organizers", "commissions": "commissions", "client-errors": "errors", "event-cancellations": "cancellations", "refunds": "refunds", "refunds-attention": "refunds", "promotion-invoices-attention": "invoices"}[p]
		if p == "organizers" && strings.HasSuffix(path, "/commission") {
			permission = "commissions"
		}
		write := r.Method != "GET" && p != "organizer-directory"
		if !a.can(permission) || (write && !a.can("edit")) {
			fail(w, 403, "ADMIN_FORBIDDEN")
			return
		}
		if write && !a.Fresh {
			fail(w, 403, "ADMIN_REAUTH")
			return
		}
		obj := ""
		for _, s := range strings.Split(path, "/") {
			if uuid.MatchString(s) {
				obj = s
			}
		}
		op := r.Method + " " + permission
		var auditID string
		if err = h.Pool.QueryRow(ctx, "insert into admin_audit(actor,operation,object_id,result) values($1,$2,nullif($3,'')::uuid,'started') returning id::text", id, op, obj).Scan(&auditID); err != nil {
			fail(w, 503, "AUDIT_UNAVAILABLE")
			return
		}
		ww := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
		defer func() {
			c, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
			defer cancel()
			h.Pool.Exec(c, "update admin_audit set result=$2 where id=$1", auditID, fmt.Sprint(ww.Status()))
		}()
		next.ServeHTTP(ww, r)
	})
}
func (h *Handler) Routes(r chi.Router) {
	r.Post("/admin/access", func(w http.ResponseWriter, r *http.Request) { fail(w, 403, "ADMIN_REQUIRED") })
	v := venues.Handler{Pool: h.Pool}
	r.Get("/admin/venues", v.Queue)
	r.Get("/admin/venues/cases", v.Cases)
	r.Post("/admin/venues", v.Review)
	r.Post("/admin/inspect", h.inspect)
	r.Post("/admin/transition", h.transition)
}
