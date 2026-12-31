package venues

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"pulse-api/internal/auth"
	"pulse-api/internal/common"
)

type Profile struct {
	Name        string   `json:"name"`
	Category    string   `json:"category"`
	City        string   `json:"city"`
	Address     string   `json:"address"`
	Latitude    *float64 `json:"latitude"`
	Longitude   *float64 `json:"longitude"`
	Floor       string   `json:"floor"`
	Description string   `json:"description"`
	Directions  string   `json:"directions"`
	Cover       string   `json:"coverEventId,omitempty"`
}

func Clean(s string) string { return strings.Join(strings.Fields(s), " ") }
func (p *Profile) valid() bool {
	if p == nil {
		return false
	}
	p.Name = Clean(p.Name)
	p.City = Clean(p.City)
	p.Address = Clean(p.Address)
	p.Category = Clean(p.Category)
	p.Floor = Clean(p.Floor)
	return len(p.Name) >= 2 && len(p.Name) <= 120 && len(p.Address) >= 3 && len(p.Address) <= 250 && len(p.City) > 0 && len(p.City) <= 90 && p.Latitude != nil && p.Longitude != nil && *p.Latitude >= -90 && *p.Latitude <= 90 && *p.Longitude >= -180 && *p.Longitude <= 180 && len(p.Floor) <= 80 && len(p.Description) <= 1800 && len(p.Directions) <= 600 && len(p.Category) <= 80 && (p.Cover == "" || uuid.MatchString(p.Cover))
}
func (p Profile) key() string {
	return strings.ToLower(strings.Join([]string{p.City, p.Address, p.Name, p.Floor}, "|"))
}

type command struct {
	DesignSchemaVersion                                                                                                       int `json:",omitempty"`
	Action, IdempotencyKey, VenueId, ID, Reason, InternalReason, Role, Username, Contact, Relation, Channel, Cui, CompanyName string
	Revision, Version                                                                                                         int
	Profile                                                                                                                   *Profile
	Design                                                                                                                    *Design
}
type result struct {
	ID       string `json:"id"`
	Revision int    `json:"revision"`
	Status   string `json:"status"`
}
type change struct {
	command
	pgx.Tx
	ctx                         context.Context
	user, role, status          string
	admin                       bool
	current                     Profile
	locRev, designRev, venueRev int
	out                         result
}

func (c *change) row(sql string, args ...any) pgx.Row { return c.QueryRow(c.ctx, sql, args...) }
func (c *change) exec(sql string, args ...any) error {
	_, err := c.Exec(c.ctx, sql, args...)
	return err
}
func (c *change) update(sql string, args ...any) error {
	tag, err := c.Exec(c.ctx, sql, args...)
	if err == nil && tag.RowsAffected() != 1 {
		return stale
	}
	return err
}
func (c *change) notify(user string) error { return c.alert(user, "club", c.out.ID, "") }
func (c *change) alert(user, kind, objectID, eventID string) error {
	return c.exec("select venue_alert($1,$2,nullif($3,'')::uuid,nullif($4,'')::uuid,nullif($5,'')::uuid)", user, kind, c.VenueId, objectID, eventID)
}
func (c *change) recent() bool {
	at, err := auth.GetIssuedAtFromContext(c.ctx)
	return err == nil && !at.After(time.Now()) && time.Since(at) < 10*time.Minute
}
func (h *Handler) Change(w http.ResponseWriter, r *http.Request) { h.perform(w, r, false) }

// Registered only inside the admin guard, after capability and fresh-session checks.
func (h *Handler) Review(w http.ResponseWriter, r *http.Request) { h.perform(w, r, true) }
func (h *Handler) perform(w http.ResponseWriter, r *http.Request, admin bool) {
	uid, ok := member(r)
	if !ok {
		Fail(w, denied)
		return
	}
	var input command
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 144<<10))
	dec.DisallowUnknownFields()
	if dec.Decode(&input) != nil || dec.Decode(&struct{}{}) != io.EOF || !uuid.MatchString(input.IdempotencyKey) || (input.ID != "" && !uuid.MatchString(input.ID)) || (input.VenueId != "" && !uuid.MatchString(input.VenueId)) || len(input.Reason) > 600 || len(input.InternalReason) > 1200 || len(input.Username) > 120 || len(input.Channel) > 260 || len(input.Contact) > 200 || len(input.Relation) > 200 {
		Fail(w, bad)
		return
	}
	input.Reason = Clean(input.Reason)
	if admin && input.Reason == "" {
		Fail(w, bad)
		return
	}
	if !Enabled("MANAGEMENT") && input.Action != "withdraw" && input.Action != "dispute" && input.Action != "appeal" && input.Action != "unlink" && input.Action != "revoke" && input.Action != "suspend" && input.Action != "unpublish" && input.Action != "confirm_location" && input.Action != "deny_location" {
		Fail(w, fault{409, "VENUE_READ_ONLY"})
		return
	}
	tx, err := h.Pool.Begin(r.Context())
	if err != nil {
		Fail(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	c := change{Tx: tx, ctx: r.Context(), command: input, user: uid, admin: admin}
	if err = c.apply(); err == nil {
		err = tx.Commit(r.Context())
	}
	if err != nil {
		Fail(w, err)
		return
	}
	send(w, 200, c.out)
}

func (c *change) apply() error {
	body, _ := json.Marshal(c.command)
	hash := fmt.Sprintf("%x:%t", sha256.Sum256(body), c.admin)
	if err := c.exec("select pg_advisory_xact_lock(hashtextextended($1, 0))", c.user+c.IdempotencyKey); err != nil {
		return err
	}
	var active bool
	var accountRole string
	if err := c.row("select is_active,role from users where id=$1 for share", c.user).Scan(&active, &accountRole); err != nil || !active {
		return denied
	}
	if c.admin {
		if !c.recent() {
			return fault{403, "VENUE_REAUTH"}
		}
		if err := c.row("select true from admin_members where user_id=$1 and role='owner' for share", c.user).Scan(&active); err != nil {
			return denied
		}
	} else {
		switch c.Action {
		case "accept_once", "accept_partner", "decline", "appeal", "dispute":
			if err := c.row(`select true from events e join event_venue_links b on b.event_id=e.id where b.id=$1 and b.venue_id=$2 for update of e`, c.ID, c.VenueId).Scan(&active); err != nil {
				return stale
			}
		}
		if c.VenueId != "" {
			if err := c.row(`select status,revision,location_revision,design_revision,profile from venues where id=$1 for update`, c.VenueId).Scan(&c.status, &c.venueRev, &c.locRev, &c.designRev, &c.current); err != nil {
				return err
			}
			// A lock wait may have changed membership. Use the next statement's snapshot.
			if err := c.row("select coalesce((select role from venue_memberships where venue_id=$1 and user_id=$2),'')", c.VenueId, c.user).Scan(&c.role); err != nil {
				return err
			}
		}
		switch c.Action {
		case "claim", "withdraw", "resubmit", "accept", "reject", "access", "appeal", "unlink", "organize":
		case "draft":
			if c.role == "" {
				return denied
			}
		case "profile", "publish", "restore", "unpublish", "accept_once", "decline", "dispute":
			if c.role != "owner" && c.role != "manager" {
				return denied
			}
		default:
			if c.role != "owner" {
				return denied
			}
		}
	}
	var prev string
	err := c.row("select request_hash,result from venue_commands where actor=$1 and key=$2", c.user, c.IdempotencyKey).Scan(&prev, &c.out)
	if err == nil {
		if hash != prev {
			return stale
		}
		return nil
	}
	if err != pgx.ErrNoRows {
		return err
	}
	// Keep retries and resubmissions of pre-Studio applications available.
	if c.Action == "claim" && accountRole != "organizer" && accountRole != "admin" {
		return fault{403, "VENUE_ORGANIZER_REQUIRED"}
	}
	c.out = result{ID: c.ID, Revision: c.Revision + 1, Status: c.Action}
	if c.out.ID == "" || c.Action == "profile" || c.Action == "organize" {
		c.out.ID = c.VenueId
	}
	if c.admin {
		err = c.review()
	} else {
		err = c.mutate()
	}
	if err != nil {
		return err
	}
	if c.admin {
		if err = c.exec(`insert into admin_audit(actor,operation,object_id,result) values($1,$2,$3,'approved_action')`, c.user, "venues."+c.Action, c.out.ID); err != nil {
			return err
		}
	}
	if err = c.exec(`insert into venue_audit(actor,action,object_id,revision,reason) values($1,$2,$3,$4,$5)`, c.user, c.Action, c.out.ID, c.out.Revision, c.Reason); err != nil {
		return err
	}
	return c.exec(`insert into venue_commands(actor,key,request_hash,result) values($1,$2,$3,$4)`, c.user, c.IdempotencyKey, hash, c.out)
}
func (c *change) mutate() error {
	switch c.Action {
	case "withdraw":
		return c.update(`update venue_claims set status='withdrawn',revision=revision+1,changed_at=now() where id=$1 and applicant=$2 and revision=$3 and status in ('pending','needs_info')`, c.ID, c.user, c.Revision)
	case "claim", "resubmit":
		return c.claim()
	case "unlink":
		if c.user != c.ID && c.role != "owner" {
			return denied
		}
		if err := c.update("update venue_organizer_partners set active=false,revision=revision+1 where venue_id=$1 and organizer_id=$2 and active and revision=$3", c.VenueId, c.ID, c.Revision); err != nil {
			return err
		}
		return c.notify(c.ID)
	}
	if c.status != "active" {
		return stale
	}
	switch c.Action {
	case "invite", "accept", "reject", "revoke", "access", "transfer", "role", "remove":
		return c.team()
	case "draft", "publish", "restore", "unpublish":
		return c.design()
	case "profile":
		if !c.Profile.valid() || c.Revision != c.venueRev {
			return stale
		}
		if c.Profile.key() != c.current.key() || *c.Profile.Latitude != *c.current.Latitude || *c.Profile.Longitude != *c.current.Longitude {
			if c.role != "owner" {
				return denied
			}
			return c.claim()
		}
		if c.Profile.Cover != "" {
			var ok bool
			if err := c.row(`select true from event_venue_links b join events e on e.id=b.event_id join event_locations l on l.event_id=e.id and b.venue_id=l.venue_id join users u on u.id=e.organizer_id and u.is_active where b.venue_id=$1 and e.id=$2 and b.status='confirmed' and b.superseded_at is null and l.location_revision=$3 and e.status='published' and e.end_time>now() and btrim(e.banner_url)<>'' and not venue_location_hidden(e.id)`, c.VenueId, c.Profile.Cover, c.locRev).Scan(&ok); err != nil {
				return denied
			}
		}
		return c.update("update venues set profile=$2,revision=revision+1 where id=$1", c.VenueId, c.Profile)
	case "accept_once", "accept_partner", "decline", "appeal", "dispute":
		return c.decide()
	case "organize":
		if c.role != "owner" {
			var allowed bool
			if err := c.row(`select true from venue_invitations where id=$1 and venue_id=$2 and recipient=$3 and kind='transfer' and closed_at is null and expires>now() for share`, c.ID, c.VenueId, c.user).Scan(&allowed); err != nil {
				return denied
			}
		}
		cui, name, err := common.NormalizeOrganizerDetails(c.Cui, c.CompanyName)
		if err != nil {
			return bad
		}
		if err = c.update("update users set role='organizer' where id=$1 and role='user'", c.user); err != nil {
			return err
		}
		c.out.Status = "pending"
		return c.update("insert into organizer_profiles(user_id,cui,company_name,fiscal_address,is_verified,verification_status) values($1,$2,$3,'',false,'pending')", c.user, cui, name)
	}
	return bad
}
