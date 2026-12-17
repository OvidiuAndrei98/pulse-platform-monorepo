package outings

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"pulse-api/internal/router"
)

// One rule for invitations and the permanent group's total membership.
const maxGroupMembers = 8

// Do not reveal activity from before a person's current history boundary, or
// conversation activity to a still-pending invitee. Both ordering and the DTO
// use this same actor-visible timestamp.
const groupActivityExpression = `CASE WHEN m.status='accepted' AND g.last_message_seq>m.visible_after_seq THEN g.activity_at ELSE COALESCE(m.joined_at,g.created_at) END`

type groupMember struct {
	MembershipID string `json:"membershipId,omitempty"`
	UserID       string `json:"userId"`
	Username     string `json:"username"`
	AvatarURL    string `json:"avatarUrl,omitempty"`
	Status       string `json:"status"`
}
type friendGroup struct {
	outingClock
	PrimaryOuting      *plan                      `json:"primaryOuting,omitempty"`
	ActiveOutingCount  *int                       `json:"activeOutingCount,omitempty"`
	NextOutingDate     string                     `json:"nextOutingDate,omitempty"`
	SharedEventCount   *int                       `json:"sharedEventCount,omitempty"`
	SharedEventPosters []string                   `json:"sharedEventPosters,omitempty"`
	MembershipID       string                     `json:"membershipId,omitempty"`
	PreviewContext     *groupOutingMessageContext `json:"previewContext,omitempty"`
	ID                 string                     `json:"id"`
	Name               string                     `json:"name"`
	OwnerID            string                     `json:"ownerId"`
	Status             string                     `json:"status"`
	Revision           int64                      `json:"revision"`
	LastSeq            int64                      `json:"lastSeq"`
	Unread             int                        `json:"unread"`
	Muted              bool                       `json:"muted"`
	VisibleAfterSeq    int64                      `json:"visibleAfterSeq"`
	JoinedAt           *time.Time                 `json:"joinedAt,omitempty"`
	ActivityAt         time.Time                  `json:"activityAt"`
	Members            []groupMember              `json:"members"`
	Preview            string                     `json:"preview"`
	PreviewKind        string                     `json:"previewKind,omitempty"`
	PreviewAuthor      string                     `json:"previewAuthor,omitempty"`
	PreviewDate        string                     `json:"previewDate,omitempty"`
	PreviewUpdated     bool                       `json:"previewUpdated,omitempty"`
	Outings            []plan                     `json:"outings"`
	OutingsHasMore     bool                       `json:"outingsHasMore"`
}
type groupMessage struct {
	ID                 string                     `json:"id"`
	RequestID          string                     `json:"requestId"`
	Seq                int64                      `json:"seq"`
	SenderID           string                     `json:"senderId"`
	Username           string                     `json:"username"`
	AvatarURL          string                     `json:"avatarUrl,omitempty"`
	Kind               string                     `json:"kind"`
	Content            string                     `json:"content"`
	EventID            string                     `json:"eventId,omitempty"`
	OutingID           string                     `json:"outingId,omitempty"`
	ReferenceMessageID string                     `json:"referenceMessageId,omitempty"`
	CreatedAt          time.Time                  `json:"createdAt"`
	Event              *sharedEvent               `json:"event,omitempty"`
	OutingContext      *groupOutingMessageContext `json:"outingContext,omitempty"`
}
type groupOutingMessageContext struct {
	ChangeID            string     `json:"changeId,omitempty"`
	Source              string     `json:"source,omitempty"`
	Change              string     `json:"change,omitempty"`
	Revision            int64      `json:"revision,omitempty"`
	StartTime           *time.Time `json:"startTime,omitempty"`
	EndTime             *time.Time `json:"endTime,omitempty"`
	Location            string     `json:"location,omitempty"`
	PreviousStartTime   *time.Time `json:"previousStartTime,omitempty"`
	PreviousEndTime     *time.Time `json:"previousEndTime,omitempty"`
	PreviousLastEntryAt *time.Time `json:"previousLastEntryAt,omitempty"`
	LastEntryAt         *time.Time `json:"lastEntryAt,omitempty"`
	PreviousLocation    string     `json:"previousLocation,omitempty"`
	PreviousAddress     string     `json:"previousAddress,omitempty"`
	Address             string     `json:"address,omitempty"`
	PreviousDate        string     `json:"previousDate,omitempty"`
	PreviousCity        string     `json:"previousCity,omitempty"`
	EventTitle          string     `json:"eventTitle,omitempty"`
	EventDate           string     `json:"eventDate,omitempty"`
	EventCity           string     `json:"eventCity,omitempty"`
	SessionID           string     `json:"sessionId,omitempty"`
	Reconfirm           bool       `json:"reconfirm,omitempty"`
	DecisionRound       int32      `json:"decisionRound"`
	Title               string     `json:"title"`
	City                string     `json:"city"`
	OutingDate          string     `json:"outingDate,omitempty"`
	CandidateDates      []string   `json:"candidateDates"`
	ChosenEventID       string     `json:"chosenEventId,omitempty"`
}
type sharedEvent struct {
	Program   json.RawMessage `json:"program,omitempty"`
	ID        string          `json:"id"`
	Title     string          `json:"title"`
	ImageURL  string          `json:"imageUrl"`
	Location  string          `json:"location"`
	City      string          `json:"city"`
	StartTime time.Time       `json:"startTime"`
	EndTime   time.Time       `json:"endTime"`
	Status    string          `json:"status"`
}

func groupAccess(ctx context.Context, q queryer, id, actor pgtype.UUID, lock bool) (friendGroup, error) {
	g := friendGroup{Members: []groupMember{}, Outings: []plan{}}
	suffix := ""
	if lock {
		suffix = " FOR UPDATE OF g,m"
	}
	err := q.QueryRow(ctx, `SELECT g.id::text,g.name,COALESCE(g.owner_id::text,''),m.status,g.revision,g.last_message_seq,m.muted,m.visible_after_seq,m.joined_at,m.membership_id::text,`+groupActivityExpression+`
 FROM friend_groups g JOIN friend_group_members m ON m.group_id=g.id
 JOIN users active_user ON active_user.id=m.user_id AND active_user.is_active
 WHERE g.id=$1 AND g.owner_id IS NOT NULL AND m.user_id=$2 AND m.status IN ('pending','accepted')`+suffix, id, actor).
		Scan(&g.ID, &g.Name, &g.OwnerID, &g.Status, &g.Revision, &g.LastSeq, &g.Muted, &g.VisibleAfterSeq, &g.JoinedAt, &g.MembershipID, &g.ActivityAt)
	return g, err
}
func readGroup(ctx context.Context, q queryer, id, actor pgtype.UUID, includeOutings ...bool) (friendGroup, error) {
	g, err := groupAccess(ctx, q, id, actor, false)
	if err != nil {
		return g, err
	}
	rows, err := q.Query(ctx, `SELECT u.id::text,u.username,COALESCE(u.avatar_url,''),m.status,m.membership_id::text FROM friend_group_members m JOIN users u ON u.id=m.user_id AND u.is_active WHERE m.group_id=$1 AND m.status IN ('pending','accepted') ORDER BY m.joined_at NULLS LAST,u.id`, id)
	if err != nil {
		return g, err
	}
	for rows.Next() {
		var m groupMember
		if err = rows.Scan(&m.UserID, &m.Username, &m.AvatarURL, &m.Status, &m.MembershipID); err != nil {
			break
		}
		g.Members = append(g.Members, m)
	}
	rows.Close()
	if err != nil {
		return g, err
	}
	if rows.Err() != nil {
		return g, rows.Err()
	}
	if g.Status != "accepted" {
		g.LastSeq = 0
		g.VisibleAfterSeq = 0
		g.Revision = 1
		return g, nil
	}
	err = q.QueryRow(ctx, `SELECT count(*) FROM friend_group_messages msg JOIN friend_group_members m ON m.group_id=msg.group_id AND m.user_id=$2 WHERE msg.group_id=$1 AND msg.seq>GREATEST(m.read_seq,m.visible_after_seq) AND msg.sender_id IS DISTINCT FROM $2`, id, actor).Scan(&g.Unread)
	if err != nil {
		return g, err
	}
	// A new/rejoined member's preview obeys the same history boundary as messages.
	err = q.QueryRow(ctx, `SELECT COALESCE(latest.preview,''),COALESCE(latest.kind,''),COALESCE(latest.author,''),COALESCE(latest.outing_date,''),COALESCE(latest.updated,FALSE),latest.snapshot FROM (SELECT 1) root LEFT JOIN LATERAL (
 SELECT CASE msg.kind WHEN 'text' THEN msg.content WHEN 'event' THEN COALESCE(e.title,'') ELSE COALESCE(msg.outing_context->>'title',p.title,'') END AS preview,
 msg.kind,`+visibleOutingContext+` AS snapshot,COALESCE(u.username,'') AS author,COALESCE(msg.outing_context->>'outingDate',p.outing_date::text,'') AS outing_date,
 msg.kind='outing' AND EXISTS(SELECT 1 FROM friend_group_messages older WHERE older.group_id=msg.group_id
 AND older.outing_id=msg.outing_id AND older.kind='outing' AND older.seq>m.visible_after_seq AND older.seq<msg.seq) AS updated
 FROM friend_group_messages msg LEFT JOIN events e ON e.id=msg.event_id AND e.status IN ('published','cancelled') LEFT JOIN outing_plans p ON p.id=msg.outing_id LEFT JOIN users u ON u.id=msg.sender_id
 JOIN friend_group_members m ON m.group_id=msg.group_id AND m.user_id=$2 WHERE msg.group_id=$1 AND msg.seq>m.visible_after_seq ORDER BY msg.seq DESC LIMIT 1
 ) latest ON TRUE`, id, actor).Scan(&g.Preview, &g.PreviewKind, &g.PreviewAuthor, &g.PreviewDate, &g.PreviewUpdated, &g.PreviewContext)
	if err != nil {
		return g, err
	}
	if len(includeOutings) > 0 && !includeOutings[0] {
		return g, nil
	}
	// The detail tiles use complete authorized collections even when the first
	// page is full. A shared idea is counted once per canonical reference.
	now := time.Now().UTC()
	ctx = context.WithValue(ctx, projectionTimeKey{}, now)
	primary, err := loadGroupSchedule(ctx, q, id, actor, &g, now)
	if err != nil {
		return g, err
	}
	err = q.QueryRow(ctx, `WITH shared AS (
	  SELECT msg.event_id,msg.seq,e.banner_url FROM friend_group_messages msg
	  JOIN events e ON e.id=msg.event_id AND e.status IN ('published','cancelled')
	  WHERE msg.group_id=$1 AND msg.kind='event' AND msg.seq>$3
	  AND (msg.outing_id IS NULL OR msg.id=(
	   SELECT original.id FROM friend_group_messages original
	   WHERE original.group_id=msg.group_id AND original.outing_id=msg.outing_id AND original.event_id=msg.event_id AND original.seq>$3
	   ORDER BY (original.outing_context->>'referenceMessageId'=original.id::text) DESC NULLS LAST,original.seq LIMIT 1))
	)
	SELECT (SELECT count(*) FROM shared),ARRAY(SELECT banner_url FROM shared WHERE COALESCE(banner_url,'')<>'' GROUP BY banner_url ORDER BY max(seq) DESC LIMIT 2)
	FROM friend_group_members m WHERE m.group_id=$1 AND m.user_id=$2 AND m.status='accepted'`,
		id, actor, g.VisibleAfterSeq).Scan(&g.SharedEventCount, &g.SharedEventPosters)
	if err != nil {
		return g, err
	}
	rows, err = q.Query(ctx, `SELECT p.id FROM outing_plans p JOIN outing_plan_members m ON m.plan_id=p.id AND m.user_id=$2 AND m.status='accepted' WHERE p.group_id=$1 ORDER BY p.created_at DESC,p.id DESC LIMIT 21`, id, actor)
	if err != nil {
		return g, err
	}
	ids := []pgtype.UUID{}
	for rows.Next() {
		var pid pgtype.UUID
		if err = rows.Scan(&pid); err != nil {
			break
		}
		ids = append(ids, pid)
	}
	rows.Close()
	if err != nil {
		return g, err
	}
	if rows.Err() != nil {
		return g, rows.Err()
	}
	if len(ids) > 20 {
		g.OutingsHasMore = true
		ids = ids[:20]
	}
	for _, pid := range ids {
		p, e := readPlan(ctx, q, pid, actor)
		if e != nil {
			return g, e
		}
		g.Outings = append(g.Outings, p)
		if pid == primary {
			g.PrimaryOuting = &p
		}
	}
	if primary.Valid && g.PrimaryOuting == nil {
		p, e := readPlan(ctx, q, primary, actor)
		if e != nil {
			return g, e
		}
		g.PrimaryOuting = &p
	}
	if g.PrimaryOuting != nil {
		version, e := projectionVersion([]string{g.SnapshotVersion, g.PrimaryOuting.SnapshotVersion})
		if e != nil {
			return g, e
		}
		g.SnapshotVersion = version
	}
	return g, nil
}
func (h *Handler) listGroups(w http.ResponseWriter, r *http.Request, actor pgtype.UUID) error {
	var before *time.Time
	var beforeID pgtype.UUID
	var match []pgtype.UUID
	if raw := r.URL.Query().Get("matchMembers"); raw != "" {
		var err error
		match, err = uniqueIDs(strings.Split(raw, ","), 1, maxGroupMembers-1)
		if err != nil {
			return err
		}
	}
	if at, id := r.URL.Query().Get("beforeActivity"), r.URL.Query().Get("beforeGroup"); at != "" || id != "" {
		parsed, err := time.Parse(time.RFC3339Nano, at)
		if err != nil || beforeID.Scan(id) != nil || !beforeID.Valid {
			return invalid("INVALID_CURSOR")
		}
		before = &parsed
	}
	tx, err := h.Pool.BeginTx(r.Context(), pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return err
	}
	defer tx.Rollback(r.Context())
	rows, err := tx.Query(r.Context(), `SELECT g.id FROM friend_groups g JOIN friend_group_members m ON m.group_id=g.id
		WHERE m.user_id=$1 AND g.owner_id IS NOT NULL AND m.status IN ('pending','accepted')
		AND ($4::uuid[] IS NULL OR (m.status='accepted' AND (SELECT count(*)=cardinality($4) AND bool_and(other.user_id=ANY($4))
		  FROM friend_group_members other WHERE other.group_id=g.id AND other.user_id<>$1 AND other.status IN ('pending','accepted'))))
		AND ($2::timestamptz IS NULL OR (
		`+groupActivityExpression+` < $2 OR (`+groupActivityExpression+` = $2 AND g.id > $3::uuid)))
		ORDER BY `+groupActivityExpression+` DESC,g.id LIMIT 100`, actor, before, beforeID, match)
	if err != nil {
		return err
	}
	ids := []pgtype.UUID{}
	for rows.Next() {
		var id pgtype.UUID
		if err = rows.Scan(&id); err != nil {
			break
		}
		ids = append(ids, id)
	}
	rows.Close()
	if err != nil {
		return err
	}
	if rows.Err() != nil {
		return rows.Err()
	}
	result := []friendGroup{}
	for _, id := range ids {
		g, e := readGroup(r.Context(), tx, id, actor, false)
		if errors.Is(e, pgx.ErrNoRows) {
			continue
		}
		if e != nil {
			return e
		}
		result = append(result, g)
	}
	if err = tx.Commit(r.Context()); err != nil {
		return err
	}
	router.RespondWithJSON(w, 200, result)
	return nil
}
func (h *Handler) getGroup(w http.ResponseWriter, r *http.Request, actor pgtype.UUID) error {
	id, err := uuid(chi.URLParam(r, "groupID"))
	if err != nil {
		return err
	}
	tx, err := h.Pool.BeginTx(r.Context(), pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return err
	}
	defer tx.Rollback(r.Context())
	g, err := readGroup(r.Context(), tx, id, actor)
	if errors.Is(err, pgx.ErrNoRows) {
		return fault{404, "GROUP_ACCESS_LOST"}
	}
	if err != nil {
		return err
	}
	if err = tx.Commit(r.Context()); err != nil {
		return err
	}
	router.RespondWithJSON(w, 200, g)
	return nil
}
func groupFingerprint(v any) string {
	b, _ := json.Marshal(v)
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}
func eligibleGroupFriend(ctx context.Context, q queryer, actor, friend pgtype.UUID) (bool, error) {
	var ok bool
	err := q.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM friendships f JOIN users u ON u.id=$2 AND u.is_active WHERE f.status='accepted' AND ((f.user_id=$1 AND f.friend_id=$2) OR (f.user_id=$2 AND f.friend_id=$1)))`, actor, friend).Scan(&ok)
	return ok, err
}
func (h *Handler) createGroup(w http.ResponseWriter, r *http.Request, actor pgtype.UUID) error {
	var req struct {
		Name      string   `json:"name"`
		RequestID string   `json:"requestId"`
		FriendIDs []string `json:"friendIds"`
		EventID   string   `json:"eventId,omitempty"`
	}
	if err := body(r, &req); err != nil {
		return err
	}
	key, err := uuid(req.RequestID)
	if err != nil {
		return err
	}
	req.Name = strings.TrimSpace(req.Name)
	if utf8.RuneCountInString(req.Name) > 80 {
		return invalid("INVALID_TITLE")
	}
	friends, err := uniqueIDs(req.FriendIDs, 1, maxGroupMembers-1)
	if err != nil {
		return err
	}
	tx, err := h.Pool.Begin(r.Context())
	if err != nil {
		return err
	}
	defer tx.Rollback(r.Context())
	// Serialize retries from this creator, including simultaneous first requests.
	if _, err = tx.Exec(r.Context(), `SELECT id FROM users WHERE id=$1 FOR UPDATE`, actor); err != nil {
		return err
	}
	fingerprint := groupFingerprint(req)
	var id pgtype.UUID
	var original string
	err = tx.QueryRow(r.Context(), `SELECT id,request_fingerprint FROM friend_groups WHERE created_by=$1 AND request_id=$2`, actor, key).Scan(&id, &original)
	if err == nil {
		if original != fingerprint {
			return conflict("REQUEST_REUSED")
		}
		g, e := readGroup(r.Context(), tx, id, actor)
		if e != nil {
			return e
		}
		router.RespondWithJSON(w, 200, g)
		return nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	for _, friend := range friends {
		ok, e := eligibleGroupFriend(r.Context(), tx, actor, friend)
		if e != nil {
			return e
		}
		if !ok {
			return invalid("FRIEND_UNAVAILABLE")
		}
	}
	event := pgtype.UUID{}
	if req.EventID != "" {
		event, err = uuid(req.EventID)
		if err != nil {
			return err
		}
		var visible bool
		if err = tx.QueryRow(r.Context(), `SELECT status='published' FROM events WHERE id=$1`, event).Scan(&visible); err != nil {
			return err
		}
		if !visible {
			return invalid("EVENT_UNAVAILABLE")
		}
	}
	err = tx.QueryRow(r.Context(), `INSERT INTO friend_groups(owner_id,created_by,name,request_id,request_fingerprint) VALUES($1,$1,$2,$3,$4) RETURNING id`, actor, req.Name, key, fingerprint).Scan(&id)
	if err != nil {
		return err
	}
	if _, err = tx.Exec(r.Context(), `INSERT INTO friend_group_members(group_id,user_id,status,invited_by,joined_at) VALUES($1,$2,'accepted',$2,CURRENT_TIMESTAMP)`, id, actor); err != nil {
		return err
	}
	for _, friend := range friends {
		if err = inviteGroupMember(r.Context(), tx, id, actor, friend); err != nil {
			return err
		}
	}
	if event.Valid {
		if err = appendGroupMessage(r.Context(), tx, id, actor, key, "event", "", event, pgtype.UUID{}); err != nil {
			return err
		}
	}
	if err = tx.Commit(r.Context()); err != nil {
		return err
	}
	g, err := readGroup(r.Context(), h.Pool, id, actor)
	if err != nil {
		return err
	}
	router.RespondWithJSON(w, 201, g)
	return nil
}
func inviteGroupMember(ctx context.Context, q queryer, id, actor, friend pgtype.UUID) error {
	result, err := q.Exec(ctx, `INSERT INTO friend_group_members(group_id,user_id,status,invited_by) VALUES($1,$3,'pending',$2) ON CONFLICT(group_id,user_id) DO UPDATE SET status='pending',invited_by=$2 WHERE friend_group_members.status NOT IN ('pending','accepted')`, id, actor, friend)
	if err != nil {
		return err
	}
	if result.RowsAffected() == 0 {
		return nil
	}
	_, err = q.Exec(ctx, `INSERT INTO notifications(user_id,type,title,body,actor_id,friend_group_id) VALUES($1,'friend_group_invite','Group invitation','You have been invited to a private friend group.',$2,$3)`, friend, actor, id)
	return err
}
func (h *Handler) groupAction(w http.ResponseWriter, r *http.Request, actor pgtype.UUID) error {
	id, err := uuid(chi.URLParam(r, "groupID"))
	if err != nil {
		return err
	}
	var req struct {
		Action            string `json:"action"`
		ActorMembershipID string `json:"actorMembershipId,omitempty"`
		MembershipID      string `json:"membershipId,omitempty"`
		UserID            string `json:"userId,omitempty"`
		Name              string `json:"name,omitempty"`
		Muted             bool   `json:"muted,omitempty"`
		Seq               int64  `json:"seq,omitempty"`
	}
	if err = body(r, &req); err != nil {
		return err
	}
	tx, err := h.Pool.Begin(r.Context())
	if err != nil {
		return err
	}
	defer tx.Rollback(r.Context())
	g, err := groupAccess(r.Context(), tx, id, actor, true)
	if err != nil {
		return err
	}
	owner := g.OwnerID == sid(actor)
	actorMembership := req.ActorMembershipID
	if req.Action != "remove" && req.MembershipID != "" {
		if req.MembershipID != g.MembershipID {
			return conflict("INVITATION_CLOSED")
		}
		if actorMembership == "" {
			actorMembership = req.MembershipID
		}
	}
	if err = checkMembershipIntent(r.Context(), tx, id, actor, actorMembership, g.MembershipID); err != nil {
		return err
	}
	if g.Status != "accepted" && req.Action != "accept" && req.Action != "decline" {
		return missing()
	}
	switch req.Action {
	case "accept":
		if g.Status == "pending" {
			var inviter pgtype.UUID
			if err = tx.QueryRow(r.Context(), `SELECT invited_by FROM friend_group_members WHERE group_id=$1 AND user_id=$2`, id, actor).Scan(&inviter); err != nil {
				return err
			}
			ok, e := eligibleGroupFriend(r.Context(), tx, inviter, actor)
			if e != nil {
				return e
			}
			if !ok {
				return invalid("FRIEND_UNAVAILABLE")
			}
			_, err = tx.Exec(r.Context(), `UPDATE friend_group_members SET status='accepted',joined_at=clock_timestamp(),visible_after_seq=$3,read_seq=$3 WHERE group_id=$1 AND user_id=$2`, id, actor, g.LastSeq)
			if err == nil {
				_, err = tx.Exec(r.Context(), `INSERT INTO outing_plan_members(plan_id,user_id,status,ticket_status_shared) SELECT p.id,$2,'accepted',TRUE FROM outing_plans p WHERE p.group_id=$1 AND p.expires_at>CURRENT_TIMESTAMP AND p.closed_at IS NULL ON CONFLICT(plan_id,user_id) DO UPDATE SET status='accepted',ticket_status_shared=TRUE`, id, actor)
			}
			if err == nil {
				_, err = tx.Exec(r.Context(), `UPDATE notifications SET read_at=COALESCE(read_at,clock_timestamp()) WHERE friend_group_id=$1 AND user_id=$2 AND type='friend_group_invite'`, id, actor)
			}
		}
	case "decline":
		if g.Status != "pending" {
			return conflict("INVITATION_CLOSED")
		}
		_, err = tx.Exec(r.Context(), `UPDATE friend_group_members SET status='declined' WHERE group_id=$1 AND user_id=$2`, id, actor)
	case "rename":
		if !owner {
			return fault{403, "GROUP_ADMIN_REQUIRED"}
		}
		name := strings.TrimSpace(req.Name)
		if utf8.RuneCountInString(name) > 80 {
			return invalid("INVALID_TITLE")
		}
		_, err = tx.Exec(r.Context(), `UPDATE friend_groups SET name=$2 WHERE id=$1`, id, name)
	case "invite":
		if !owner {
			return fault{403, "GROUP_ADMIN_REQUIRED"}
		}
		friend, e := uuid(req.UserID)
		if e != nil {
			return e
		}
		ok, e := eligibleGroupFriend(r.Context(), tx, actor, friend)
		if e != nil {
			return e
		}
		if !ok {
			return invalid("FRIEND_UNAVAILABLE")
		}
		var count int
		var existing bool
		if err = tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM friend_group_members WHERE group_id=$1 AND user_id=$2 AND status IN ('pending','accepted'))`, id, friend).Scan(&existing); err != nil {
			return err
		}
		if existing {
			router.RespondWithJSON(w, 200, map[string]bool{"ok": true})
			return nil
		}
		if err = tx.QueryRow(r.Context(), `SELECT count(*) FROM friend_group_members WHERE group_id=$1 AND status IN ('pending','accepted')`, id).Scan(&count); err != nil {
			return err
		}
		if count >= maxGroupMembers {
			return conflict("GROUP_FULL")
		}
		err = inviteGroupMember(r.Context(), tx, id, actor, friend)
	case "transfer-admin":
		if !owner {
			return fault{403, "GROUP_ADMIN_REQUIRED"}
		}
		target, e := uuid(req.UserID)
		if e != nil {
			return e
		}
		result, e := tx.Exec(r.Context(), `UPDATE friend_groups SET owner_id=$2 WHERE id=$1 AND EXISTS(SELECT 1 FROM friend_group_members WHERE group_id=$1 AND user_id=$2 AND status='accepted')`, id, target)
		if e != nil {
			return e
		}
		if result.RowsAffected() == 0 {
			return missing()
		}
	case "leave", "remove":
		target := actor
		if req.Action == "remove" {
			if !owner {
				return fault{403, "GROUP_ADMIN_REQUIRED"}
			}
			target, err = uuid(req.UserID)
			if err != nil {
				return err
			}
			var current string
			if err = tx.QueryRow(r.Context(), `SELECT membership_id::text FROM friend_group_members WHERE group_id=$1 AND user_id=$2`, id, target).Scan(&current); err != nil {
				return err
			}
			if err = checkMembershipIntent(r.Context(), tx, id, target, req.MembershipID, current); err != nil {
				return err
			}
			if target == actor {
				return invalid("TRANSFER_ADMIN_FIRST")
			}
		}
		if target == actor && owner {
			var other bool
			if err = tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM friend_group_members WHERE group_id=$1 AND user_id<>$2 AND status='accepted')`, id, actor).Scan(&other); err != nil {
				return err
			}
			if other {
				return conflict("TRANSFER_ADMIN_FIRST")
			}
			if _, err = tx.Exec(r.Context(), `UPDATE friend_group_members SET status='removed' WHERE group_id=$1 AND status='pending'`, id); err != nil {
				return err
			}
			if _, err = tx.Exec(r.Context(), `UPDATE friend_groups SET owner_id=NULL WHERE id=$1`, id); err != nil {
				return err
			}
		}
		status := "left"
		if req.Action == "remove" {
			status = "removed"
		}
		_, err = tx.Exec(r.Context(), `UPDATE friend_group_members SET status=$3 WHERE group_id=$1 AND user_id=$2`, id, target, status)
		if err != nil {
			return err
		}
		_, err = tx.Exec(r.Context(), `UPDATE outing_plan_members m SET status='declined' FROM outing_plans p WHERE m.plan_id=p.id AND p.group_id=$1 AND m.user_id=$2`, id, target)
		if err != nil {
			return err
		}
		// The group admin inherits coordination only when the initiator actually leaves.
		_, err = tx.Exec(r.Context(), `UPDATE outing_plans SET owner_id=(SELECT owner_id FROM friend_groups WHERE id=$1) WHERE group_id=$1 AND owner_id=$2`, id, target)
		if err != nil {
			return err
		}
		_, err = tx.Exec(r.Context(), `DELETE FROM notifications WHERE friend_group_id=$1 AND user_id=$2`, id, target)
	case "mute":
		_, err = tx.Exec(r.Context(), `UPDATE friend_group_members SET muted=$3 WHERE group_id=$1 AND user_id=$2`, id, actor, req.Muted)
	case "read":
		if req.Seq < 0 || req.Seq > g.LastSeq {
			return invalid("INVALID_CURSOR")
		}
		_, err = tx.Exec(r.Context(), `UPDATE friend_group_members SET read_seq=GREATEST(read_seq,$3) WHERE group_id=$1 AND user_id=$2`, id, actor, req.Seq)
		if err == nil && req.Seq == g.LastSeq {
			_, err = tx.Exec(r.Context(), `UPDATE notifications SET read_at=COALESCE(read_at,clock_timestamp()) WHERE friend_group_id=$1 AND user_id=$2 AND type='friend_group_message'`, id, actor)
		}
	default:
		return invalid("INVALID_ACTION")
	}
	if err != nil {
		return err
	}
	if req.Action != "read" && req.Action != "mute" {
		_, err = tx.Exec(r.Context(), `UPDATE friend_groups SET revision=revision+1 WHERE id=$1`, id)
	}
	if err != nil {
		return err
	}
	if err = tx.Commit(r.Context()); err != nil {
		return err
	}
	router.RespondWithJSON(w, 200, map[string]bool{"ok": true})
	return nil
}
func (h *Handler) messages(w http.ResponseWriter, r *http.Request, actor pgtype.UUID) error {
	id, err := uuid(chi.URLParam(r, "groupID"))
	if err != nil {
		return err
	}
	tx, err := h.Pool.BeginTx(r.Context(), pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return err
	}
	defer tx.Rollback(r.Context())
	g, err := groupAccess(r.Context(), tx, id, actor, false)
	if err != nil {
		return err
	}
	if g.Status != "accepted" {
		return missing()
	}
	before := int64(0)
	if value := r.URL.Query().Get("before"); value != "" {
		before, err = strconv.ParseInt(value, 10, 64)
		if err != nil || before < 1 {
			return invalid("INVALID_CURSOR")
		}
	}
	collection := r.URL.Query().Get("collection") == "events"
	// New clients group equivalent covers but expose each original share.
	// Keep canonical-only pages and the tile counter for older clients.
	includeShares := collection && r.URL.Query().Get("includeShares") == "true"
	rows, err := tx.Query(r.Context(), groupMessageProjection+`
 AND ($3::bigint=0 OR msg.seq<$3) AND (NOT $4::boolean OR msg.kind='event')
 AND (NOT $4::boolean OR $5::boolean OR msg.outing_id IS NULL OR reference.id=msg.id)
 ORDER BY msg.seq DESC LIMIT 51`, id, actor, before, collection, includeShares)
	if err != nil {
		return err
	}
	result, err := scanGroupMessages(rows)
	if err != nil {
		return err
	}
	more := len(result) > 50
	if more {
		result = result[:50]
	}
	// Refresh cached references without changing pagination boundaries.
	refs := []pgtype.UUID{}
	seen := map[string]bool{}
	for _, raw := range strings.Split(r.URL.Query().Get("references"), ",") {
		if raw == "" {
			continue
		}
		ref, e := uuid(raw)
		if e != nil {
			return e
		}
		if !seen[raw] {
			refs = append(refs, ref)
			seen[raw] = true
		}
		if len(refs) > 200 {
			return invalid("INVALID_CURSOR")
		}
	}
	for _, m := range result {
		if m.ReferenceMessageID != "" && !seen[m.ReferenceMessageID] {
			ref, _ := uuid(m.ReferenceMessageID)
			refs = append(refs, ref)
			seen[m.ReferenceMessageID] = true
		}
	}
	references := []groupMessage{}
	if len(refs) > 0 {
		referenceRows, e := tx.Query(r.Context(), groupMessageProjection+` AND msg.id=ANY($3::uuid[]) ORDER BY msg.seq DESC LIMIT 250`, id, actor, refs)
		if e != nil {
			return e
		}
		references, e = scanGroupMessages(referenceRows)
		if e != nil {
			return e
		}
	}
	if err = tx.Commit(r.Context()); err != nil {
		return err
	}
	router.RespondWithJSON(w, 200, map[string]any{"items": result, "references": references, "hasMore": more, "revision": g.Revision})
	return nil
}
func appendGroupMessage(ctx context.Context, q queryer, group, actor, key pgtype.UUID, kind, content string, event, outing pgtype.UUID) error {
	var seq int64
	if err := q.QueryRow(ctx, `UPDATE friend_groups SET last_message_seq=last_message_seq+1,revision=revision+1,activity_at=clock_timestamp() WHERE id=$1 RETURNING last_message_seq`, group).Scan(&seq); err != nil {
		return err
	}
	_, err := q.Exec(ctx, `INSERT INTO friend_group_messages(group_id,sender_id,request_id,seq,kind,content,event_id,outing_id,outing_context) VALUES($1,$2,$3,$4,$5,$6,$7,$8,
 (SELECT outing_message_context(p) FROM outing_plans p WHERE p.id=$8))`, group, actor, key, seq, kind, content, event, outing)
	if err == nil && event.Valid && outing.Valid {
		canonical, e := canonicalGroupReference(ctx, q, group, outing, event)
		if e != nil {
			return e
		}
		_, err = q.Exec(ctx, `UPDATE friend_group_messages SET outing_context=outing_context||jsonb_build_object('referenceMessageId',$3::text) WHERE group_id=$1 AND request_id=$2 AND sender_id=$4`, group, key, sid(canonical), actor)
	}
	return err
}

// Legacy writes without a membership token are unambiguous only on a first join.
// In particular, an old invitation may not accept a replacement invitation.
func checkMembershipIntent(ctx context.Context, q queryer, group, actor pgtype.UUID, given, current string) error {
	if given != "" {
		if given != current {
			return conflict("INVITATION_CLOSED")
		}
		return nil
	}
	var fresh bool
	if err := q.QueryRow(ctx, `SELECT outing_membership_fresh($1,$2)`, group, actor).Scan(&fresh); err != nil {
		return err
	}
	if !fresh {
		return conflict("INVITATION_CLOSED")
	}
	return nil
}

func (h *Handler) sendGroupMessage(w http.ResponseWriter, r *http.Request, actor pgtype.UUID) error {
	id, err := uuid(chi.URLParam(r, "groupID"))
	if err != nil {
		return err
	}
	var req struct {
		RequestID    string `json:"requestId"`
		Content      string `json:"content"`
		MembershipID string `json:"membershipId,omitempty"`
		EventID      string `json:"eventId,omitempty"`
	}
	if err = body(r, &req); err != nil {
		return err
	}
	key, err := uuid(req.RequestID)
	if err != nil {
		return err
	}
	req.Content = strings.TrimSpace(req.Content)
	if utf8.RuneCountInString(req.Content) > 2000 || req.Content == "" && req.EventID == "" {
		return invalid("INVALID_MESSAGE")
	}
	tx, err := h.Pool.Begin(r.Context())
	if err != nil {
		return err
	}
	defer tx.Rollback(r.Context())
	g, err := groupAccess(r.Context(), tx, id, actor, true)
	if err != nil {
		return err
	}
	if g.Status != "accepted" {
		return missing()
	}
	if err = checkMembershipIntent(r.Context(), tx, id, actor, req.MembershipID, g.MembershipID); err != nil {
		return err
	}
	event := pgtype.UUID{}
	kind := "text"
	if req.EventID != "" {
		event, err = uuid(req.EventID)
		if err != nil {
			return err
		}
		kind = "event"
		req.EventID = sid(event)
	}
	var oldContent, oldEvent string
	var oldSeq int64
	err = tx.QueryRow(r.Context(), `SELECT content,COALESCE(event_id::text,''),seq FROM friend_group_messages WHERE group_id=$1 AND sender_id=$2 AND request_id=$3`, id, actor, key).Scan(&oldContent, &oldEvent, &oldSeq)
	if err == nil {
		if oldSeq <= g.VisibleAfterSeq || oldContent != req.Content || oldEvent != req.EventID {
			return conflict("REQUEST_REUSED")
		}
		router.RespondWithJSON(w, 200, map[string]bool{"ok": true})
		return nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if event.Valid {
		var visible bool
		if err = tx.QueryRow(r.Context(), `SELECT status='published' FROM events WHERE id=$1`, event).Scan(&visible); err != nil {
			return err
		}
		if !visible {
			return invalid("EVENT_UNAVAILABLE")
		}
	}
	if err = appendGroupMessage(r.Context(), tx, id, actor, key, kind, req.Content, event, pgtype.UUID{}); err != nil {
		return err
	}
	// One unread notification per recipient/group; message text never enters a
	// lock-screen preview. The existing outbox sends the first notice only.
	if _, err = tx.Exec(r.Context(), `UPDATE notifications n SET actor_id=$2,created_at=clock_timestamp()
 FROM friend_group_members m WHERE n.friend_group_id=$1 AND n.user_id=m.user_id AND m.group_id=$1
 AND m.status='accepted' AND NOT m.muted AND m.user_id<>$2 AND n.type='friend_group_message' AND n.read_at IS NULL`, id, actor); err != nil {
		return err
	}
	if _, err = tx.Exec(r.Context(), `INSERT INTO notifications(user_id,type,title,body,actor_id,friend_group_id)
 SELECT user_id,'friend_group_message','A new message','Open your private group to read the conversation.',$2,$1
 FROM friend_group_members m JOIN users u ON u.id=m.user_id AND u.is_active WHERE m.group_id=$1 AND m.status='accepted' AND NOT m.muted AND m.user_id<>$2
 AND NOT EXISTS(SELECT 1 FROM notifications n WHERE n.friend_group_id=$1 AND n.user_id=m.user_id AND n.type='friend_group_message' AND n.read_at IS NULL)`, id, actor); err != nil {
		return err
	}
	if err = tx.Commit(r.Context()); err != nil {
		return err
	}
	router.RespondWithJSON(w, 201, map[string]bool{"ok": true})
	return nil
}
