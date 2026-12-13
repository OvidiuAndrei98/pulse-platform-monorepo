package simulator

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"

	"pulse-api/internal/organizer"
)

func OpenDatabase(ctx context.Context, dsn, migrations string) (*pgxpool.Pool, error) {
	if err := ValidateDatabaseURL(dsn); err != nil {
		return nil, err
	}
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return nil, errors.New("invalid simulator database configuration")
	}
	cfg.MaxConns = 15
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, err
	}
	fail := func(err error) (*pgxpool.Pool, error) { pool.Close(); return nil, err }
	var marker, role, database string
	if err = pool.QueryRow(ctx, `SELECT COALESCE(shobj_description(oid,'pg_database'),''),current_user,datname FROM pg_database WHERE datname=current_database()`).Scan(&marker, &role, &database); err != nil {
		return fail(err)
	}
	if marker != EnvironmentMarker || role != "spottr_simulator" || database != "spottr_simulator" {
		return fail(errors.New("database identity marker/role mismatch: refusing migrations and fixtures"))
	}
	_, err = pool.Exec(ctx, `CREATE TABLE IF NOT EXISTS simulator_migrations(name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`)
	if err != nil {
		return fail(err)
	}
	files, err := filepath.Glob(filepath.Join(migrations, "*.sql"))
	if err != nil || len(files) == 0 {
		return fail(errors.New("repository migration directory not found"))
	}
	sort.Strings(files)
	for _, file := range files {
		var applied bool
		if err = pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM simulator_migrations WHERE name=$1)`, filepath.Base(file)).Scan(&applied); err != nil {
			return fail(err)
		}
		if applied {
			continue
		}
		body, readErr := os.ReadFile(file)
		if readErr != nil {
			return fail(readErr)
		}
		up := strings.SplitN(string(body), "-- +goose Down", 2)[0]
		if !strings.Contains(up, "-- +goose Up") {
			return fail(fmt.Errorf("migration %s has no explicit Up section", filepath.Base(file)))
		}
		tx, e := pool.Begin(ctx)
		if e != nil {
			return fail(e)
		}
		if _, e = tx.Exec(ctx, up); e == nil {
			_, e = tx.Exec(ctx, `INSERT INTO simulator_migrations(name) VALUES($1)`, filepath.Base(file))
		}
		if e != nil {
			_ = tx.Rollback(ctx)
			return fail(fmt.Errorf("local migration %s: %w", filepath.Base(file), e))
		}
		if e = tx.Commit(ctx); e != nil {
			return fail(e)
		}
	}
	_, err = pool.Exec(ctx, `CREATE TABLE IF NOT EXISTS simulator_runs(id uuid PRIMARY KEY,manifest jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now());`)
	if err != nil {
		return fail(err)
	}
	return pool, nil
}

type Actor struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Email    string `json:"email"`
	Password string `json:"-"`
	Token    string `json:"-"`
	Role     string `json:"role"`
	GroupID  string `json:"groupId,omitempty"`
	PlanID   string `json:"planId,omitempty"`
	Round    int    `json:"round,omitempty"`
}
type Manifest struct {
	RunID         string    `json:"runId"`
	Actors        []Actor   `json:"actors"`
	Operator      Actor     `json:"operator"`
	Organizer     Actor     `json:"organizer"`
	Organizers    []Actor   `json:"additionalOrganizers,omitempty"`
	Validators    []Actor   `json:"validators"`
	Admin         Actor     `json:"admin"`
	EventID       string    `json:"eventId"`
	SecondEventID string    `json:"secondEventId"`
	PaidTierID    string    `json:"paidTierId"`
	FreeTierID    string    `json:"freeTierId"`
	SecondTierID  string    `json:"secondTierId"`
	CreatedAt     time.Time `json:"createdAt"`
}

// These credentials exist only in the marker-guarded local simulator database.
// Make them easy to enter on a phone; real authentication still verifies bcrypt.
const fixturePassword = "Spottr123!"

func fixtureEmail(name string) string {
	if name == "Tester" {
		return "tu@spottr.test"
	}
	return strings.ToLower(strings.ReplaceAll(name, " ", "-")) + "@spottr.test"
}

func seedRun(ctx context.Context, pool *pgxpool.Pool, c Config) (Manifest, string, error) {
	m := Manifest{RunID: ID(), EventID: ID(), SecondEventID: ID(), PaidTierID: ID(), FreeTierID: ID(), SecondTierID: ID(), CreatedAt: time.Now()}
	password := fixturePassword
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return m, "", err
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		return m, "", err
	}
	defer tx.Rollback(ctx)
	add := func(name, role string) (Actor, error) {
		a := Actor{ID: ID(), Name: name, Email: fixtureEmail(name), Password: password, Role: role}
		_, e := tx.Exec(ctx, `INSERT INTO users(id,username,email,password_hash,role,is_active,show_attendance_publicly) VALUES($1,$2,$3,$4,$5,TRUE,FALSE)`, a.ID, name+" "+m.RunID[:8]+" "+a.ID[:4], a.Email, string(hash), role)
		return a, e
	}
	names := []string{"Tester", "Ana", "Mihai", "Daria"}
	for i := 0; i < c.People; i++ {
		name := fmt.Sprintf("Guest %03d", i+1)
		if i < len(names) {
			name = names[i]
		}
		a, e := add(name, "user")
		if e != nil {
			return m, "", e
		}
		m.Actors = append(m.Actors, a)
	}
	m.Operator = m.Actors[0]
	if m.Organizer, err = add("Organizer", "organizer"); err != nil {
		return m, "", err
	}
	for i := 1; i < c.Organizers; i++ {
		a, e := add(fmt.Sprintf("Organizer %d", i+1), "organizer")
		if e != nil {
			return m, "", e
		}
		m.Organizers = append(m.Organizers, a)
	}
	if m.Admin, err = add("Simulator Admin", "admin"); err != nil {
		return m, "", err
	}
	for i := 0; i < 2; i++ {
		a, e := add(fmt.Sprintf("Gate %d", i+1), "user")
		if e != nil {
			return m, "", e
		}
		m.Validators = append(m.Validators, a)
	}
	// Fixtures only: accepting friendships/organizer agreement is setup, not
	// claimed API coverage. Group invitations and all tested actions use HTTP.
	cohorts := [][2]int{}
	for start := 0; start < len(m.Actors); start += 8 {
		cohorts = append(cohorts, [2]int{start, min(start+8, len(m.Actors))})
	}
	if c.Preset == "total" {
		cohorts = totalCohorts(len(m.Actors))
	}
	for _, cohort := range cohorts {
		start, end := cohort[0], cohort[1]
		for i := start; i < end; i++ {
			for j := i + 1; j < end; j++ {
				if _, err = tx.Exec(ctx, `INSERT INTO friendships(user_id,friend_id,status) VALUES($1,$2,'accepted')`, m.Actors[i].ID, m.Actors[j].ID); err != nil {
					return m, "", err
				}
			}
		}
	}
	for _, owner := range m.organizers() {
		if _, err = tx.Exec(ctx, `INSERT INTO organizer_profiles(user_id,cui,company_name,fiscal_address,is_verified,verification_status,stripe_account_id,stripe_charges_enabled,stripe_payouts_enabled,stripe_charge_type,organizer_agreement_version,organizer_agreement_accepted_at) VALUES($1,$2,'Simulator only','Local fixture',TRUE,'approved',$3,TRUE,TRUE,'direct',$4,now())`, owner.ID, "SIM"+strings.ReplaceAll(owner.ID, "-", "")[:12], "acct_sim_"+strings.ReplaceAll(owner.ID, "-", ""), organizer.AgreementVersion); err != nil {
			return m, "", err
		}
	}
	start := time.Now().Add(2 * time.Hour)
	end := start.Add(5 * time.Hour)
	for i, event := range []string{m.EventID, m.SecondEventID} {
		s := start.AddDate(0, 0, i*7)
		if _, err = tx.Exec(ctx, `INSERT INTO events(id,organizer_id,title,description,category,banner_url,location_address,location_name,city,vibe,latitude,longitude,start_time,end_time,status,vat_percentage) VALUES($1,$2,$3,'Isolated simulator fixture. Not a real public event.','techno','', 'Local test venue','SPOTTR Test Club','Bucuresti','energetic',44.4268,26.1025,$4,$5,'published',0)`, event, m.Organizer.ID, fmt.Sprintf("SIM %s - Party %d", m.RunID[:8], i+1), s, end.AddDate(0, 0, i*7)); err != nil {
			return m, "", err
		}
	}
	for _, tier := range []struct {
		id, event, name string
		price, capacity int
	}{{m.PaidTierID, m.EventID, "General - simulated payment", 75, c.Capacity}, {m.FreeTierID, m.EventID, "Operator camera test - free", 0, 8}, {m.SecondTierID, m.SecondEventID, "Next outing - free", 0, c.People}} {
		if _, err = tx.Exec(ctx, `INSERT INTO ticket_types(id,event_id,name,price_ron,capacity,start_sales,end_sales) VALUES($1,$2,$3,$4,$5,now()-interval '1 day',now()+interval '8 hours')`, tier.id, tier.event, tier.name, tier.price, tier.capacity); err != nil {
			return m, "", err
		}
	}
	body, _ := json.Marshal(m)
	if _, err = tx.Exec(ctx, `INSERT INTO simulator_runs(id,manifest) VALUES($1,$2)`, m.RunID, body); err != nil {
		return m, "", err
	}
	if err = tx.Commit(ctx); err != nil {
		return m, "", err
	}
	return m, password, nil
}

// Cleanup is deliberate and exact-ID scoped, after the final report. A group
// containing another run's account blocks cleanup instead of deleting it.
func cleanupRun(ctx context.Context, pool *pgxpool.Pool, m Manifest) error {
	var stored []byte
	if err := pool.QueryRow(ctx, `SELECT manifest FROM simulator_runs WHERE id=$1`, m.RunID).Scan(&stored); err != nil {
		return err
	}
	var original Manifest
	provided, _ := json.Marshal(m)
	if json.Unmarshal(stored, &original) != nil {
		return errors.New("manifest ownership mismatch")
	}
	canonical, _ := json.Marshal(original)
	if !bytes.Equal(provided, canonical) {
		return errors.New("manifest ownership mismatch")
	}
	ids := []string{m.Organizer.ID, m.Admin.ID}
	for _, a := range m.Organizers {
		ids = append(ids, a.ID)
	}
	for _, a := range m.Actors {
		ids = append(ids, a.ID)
	}
	for _, a := range m.Validators {
		ids = append(ids, a.ID)
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	// Every organizer account belongs exclusively to this manifest. Include its
	// API-created events, even if the generator was killed before reading a reply.
	eventIDs := []string{}
	rows, err := tx.Query(ctx, `SELECT id::text FROM events WHERE organizer_id=ANY($1::uuid[]) ORDER BY id`, ids)
	if err != nil {
		return err
	}
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		eventIDs = append(eventIDs, id)
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return err
	}
	var mixed bool
	if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM friend_groups g JOIN friend_group_members f ON f.group_id=g.id WHERE g.created_by=ANY($1::uuid[]) AND NOT(f.user_id=ANY($1::uuid[])))`, ids).Scan(&mixed); err != nil {
		return err
	}
	if mixed {
		return errors.New("cleanup blocked: a fixture group contains an account outside this run")
	}
	for _, query := range []string{
		`DELETE FROM notifications WHERE actor_id=ANY($1::uuid[]) OR event_id=ANY($2::uuid[]) OR friend_group_id IN(SELECT id FROM friend_groups WHERE created_by=ANY($1::uuid[]))`,
		`DELETE FROM friend_group_messages WHERE group_id IN(SELECT id FROM friend_groups WHERE created_by=ANY($1::uuid[]))`,
		`DELETE FROM outing_attendance WHERE plan_id IN(SELECT id FROM outing_plans WHERE group_id IN(SELECT id FROM friend_groups WHERE created_by=ANY($1::uuid[])))`,
		`DELETE FROM outing_plans WHERE group_id IN(SELECT id FROM friend_groups WHERE created_by=ANY($1::uuid[]))`,
		`DELETE FROM friend_group_members WHERE group_id IN(SELECT id FROM friend_groups WHERE created_by=ANY($1::uuid[]))`,
		`DELETE FROM friend_groups WHERE created_by=ANY($1::uuid[])`,
		`DELETE FROM wardrobe_audit WHERE event_id=ANY($2::uuid[])`,
		`DELETE FROM wardrobe_deposits WHERE event_id=ANY($2::uuid[])`,
		`DELETE FROM wardrobe_zones WHERE event_id=ANY($2::uuid[])`,
		`DELETE FROM orders WHERE event_id=ANY($2::uuid[])`,
		`DELETE FROM events WHERE id=ANY($2::uuid[]) AND organizer_id=ANY($1::uuid[])`,
		`DELETE FROM event_banner_assets WHERE owner_id=ANY($1::uuid[])`,
		`DELETE FROM users WHERE id=ANY($1::uuid[])`,
	} {
		if _, err = tx.Exec(ctx, `WITH simulator_scope AS (SELECT $1::uuid[] AS actors,$2::uuid[] AS events) `+query, ids, eventIDs); err != nil {
			return err
		}
	}
	if _, err = tx.Exec(ctx, `DELETE FROM simulator_runs WHERE id=$1`, m.RunID); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (m Manifest) organizers() []Actor { return append([]Actor{m.Organizer}, m.Organizers...) }
