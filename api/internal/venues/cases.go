package venues

import (
	"net/http"
)

// Association revisions become stale on reschedule. Decisions lock the edition
// before the venue (same order as reconcile_venue), then the current link.
func (c *change) decide() error {
	var status, org, event, appeal, reason string
	var blocked, refused, eligible, independent bool
	if err := c.row(`select b.status,e.organizer_id::text,e.id::text,x.id is not null,
 coalesce(x.refused,false),coalesce(x.appeal_reason,''),coalesce(x.reason,''),
 v.status='active' and v.location_revision=l.location_revision and e.status='published' and e.end_time>now(),
 not exists(select from venue_memberships where user_id=$4 and venue_id=b.venue_id)
 from event_venue_links b join events e on e.id=b.event_id join event_locations l on l.event_id=e.id and l.venue_id=b.venue_id
 join venues v on v.id=b.venue_id
 left join venue_blocked_locations x on x.event_id=b.event_id and x.venue_id=b.venue_id
 where b.id=$1 and b.venue_id=$2 and b.revision=$3 and b.superseded_at is null
 for update of b`, c.ID, c.VenueId, c.Revision, c.user).Scan(&status, &org, &event, &blocked, &refused, &appeal, &reason, &eligible, &independent); err != nil {
		return fault{409, "ASSOCIATION_STALE"}
	}
	if (c.Action == "appeal") != (org == c.user) || (c.admin && !independent) {
		return denied
	}
	if (!eligible && c.Action != "deny_location") || refused {
		return stale
	}
	if c.Reason == "" && (blocked || c.Action == "decline" || c.Action == "dispute") {
		return bad
	}
	state := "confirmed"
	notify := ""
	switch c.Action {
	case "appeal":
		if !blocked || appeal != "" {
			return stale
		}
		state = "disputed"
		if err := c.exec(`update venue_cases x set appeal_reason=$3 from event_venue_links b where b.id=x.link_id and b.event_id=$1 and b.venue_id=$2 and x.resolved_at is null`, event, c.VenueId, c.Reason); err != nil {
			return err
		}
		if err := c.exec(`select venue_alert(user_id,'request',$1,$3,$4) from venue_memberships where venue_id=$1 and role<>'designer' and user_id<>$2`, c.VenueId, c.user, c.ID, event); err != nil {
			return err
		}
	case "deny_location", "decline", "dispute":
		state = "disputed"
		if blocked {
			if !c.admin && (c.Action != "decline" || appeal == "") {
				return stale
			}
			// A club declining an appeal leaves the dispute available to an
			// independent admin. A final refusal keeps this location private.
			if err := c.exec(`update venue_cases x set appeal_reason='',reason=$3,refused=$4,resolved_at=case when $4 then now() end
     from event_venue_links b where b.id=x.link_id and b.event_id=$1 and b.venue_id=$2 and x.resolved_at is null`, event, c.VenueId, c.Reason, c.admin); err != nil {
				return err
			}
			if c.admin {
				notify = "refused"
			}
		} else {
			if c.admin || (status != "pending" && status != "confirmed") {
				return stale
			}
			if err := c.exec(`insert into venue_cases(link_id,reason) values($1,$2) on conflict(link_id) do update
     set opened_at=now(),resolved_at=null,reason=excluded.reason,appeal_reason='',refused=false`, c.ID, c.Reason); err != nil {
				return err
			}
			notify = "hidden"
		}
		reason = c.Reason
	case "confirm_location", "accept_once", "accept_partner":
		if blocked {
			if !c.admin && (c.Action != "accept_once" || appeal == "") {
				return stale
			}
			if err := c.exec(`update venue_cases x set resolved_at=now(),appeal_reason=''
    from event_venue_links b where b.id=x.link_id and b.event_id=$1 and b.venue_id=$2 and x.resolved_at is null`, event, c.VenueId); err != nil {
				return err
			}
			notify = "confirmed"
		} else if c.admin || status != "pending" {
			return stale
		}
		if c.Action == "accept_partner" {
			if err := c.exec(`insert into venue_organizer_partners(venue_id,organizer_id) values($1,$2)
    on conflict(venue_id,organizer_id) do update set active=true,revision=venue_organizer_partners.revision+1`, c.VenueId, org); err != nil {
				return err
			}
		}
		reason = c.Reason
	default:
		return bad
	}
	c.out.Status = state
	if err := c.update("update event_venue_links set revision=revision+1,status=$2,origin=$3,decided_by=$4,decided_at=now(),reason=$5 where id=$1", c.ID, state, c.Action, c.user, reason); err != nil {
		return err
	}
	if notify != "" {
		if err := c.exec("select venue_attendee_alert($1,$2)", event, notify); err != nil {
			return err
		}
	}
	if c.admin {
		if err := c.exec(`select venue_alert(user_id,'club',$1,$3,null) from venue_memberships where venue_id=$1 and role<>'designer' and user_id<>$2`, c.VenueId, org, c.ID); err != nil {
			return err
		}
	}
	return c.alert(org, "edition", c.ID, event)
}

// The admin router checks the owner's MFA session before either queue.
// No participant names or ticket identifiers are required to triage urgency.
func (h *Handler) Cases(w http.ResponseWriter, r *http.Request) {
	uid, ok := member(r)
	if !ok {
		Fail(w, denied)
		return
	}
	var owner bool
	if err := h.Pool.QueryRow(r.Context(), `select true from admin_members a join users u on u.id=a.user_id where a.user_id=$1 and a.role='owner' and u.is_active`, uid).Scan(&owner); err != nil {
		Fail(w, denied)
		return
	}
	h.page(w, r, `select k.sort_key,jsonb_strip_nulls(jsonb_build_object(
 'id',b.id,'venueId',v.id,'venueName',v.profile->>'name','revision',b.revision,'openedAt',x.opened_at,
 'event',`+edition+`,'tickets',t.total,'urgent',priority.urgent,'reason',x.reason,'appealReason',nullif(x.appeal_reason,''),
 'canConfirm',v.status='active' and l.location_revision=v.location_revision and e.status='published' and e.end_time>now(),
 'history',coalesce((select jsonb_agg(jsonb_build_object('action',a.action,'at',a.at,'reason',a.reason) order by a.at desc)
  from venue_audit a join event_venue_links h on h.id=a.object_id where h.event_id=e.id and h.venue_id=v.id),'[]')))
 from venue_blocked_locations x join events e on e.id=x.event_id join users u on u.id=e.organizer_id
 join venues v on v.id=x.venue_id join event_locations l on l.event_id=e.id and l.venue_id=v.id
 join event_venue_links b on b.event_id=e.id and b.venue_id=v.id and b.superseded_at is null
 cross join lateral (select count(*) total from orders o join tickets t on t.order_id=o.id where o.event_id=e.id and o.status='completed' and o.stripe_refund_status<>'succeeded') t
 cross join lateral (select t.total>0 or (e.end_time>now() and e.start_time<=now()+interval '48 hours') urgent) priority
 cross join lateral (select case when priority.urgent then '0' else '1' end||to_char(x.opened_at at time zone 'UTC','YYYYMMDDHH24MISSUS')||b.id::text sort_key) k
 where x.resolved_at is null and k.sort_key>$1 order by k.sort_key limit 31`, true, r.URL.Query().Get("cursor"))
}
