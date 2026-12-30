package venues

func (c *change) team() error {
	switch c.Action {
	case "remove", "role":
		if c.Action == "role" {
			if c.Role != "designer" && c.Role != "manager" {
				return bad
			}
			return c.update("update venue_memberships set role=$4,revision=revision+1 where venue_id=$1 and user_id=$2 and revision=$3 and role<>'owner'", c.VenueId, c.ID, c.Revision, c.Role)
		}
		return c.update("delete from venue_memberships where venue_id=$1 and user_id=$2 and revision=$3 and role<>'owner'", c.VenueId, c.ID, c.Revision)
	case "revoke":
		return c.update("update venue_invitations set closed_at=now() where venue_id=$1 and id=$2 and closed_at is null", c.VenueId, c.ID)
	case "accept", "reject":
		var role, kind, sender string
		if err := c.row(`update venue_invitations set closed_at=now() where venue_id=$1 and recipient=$2 and id=$3 and expires>now() and closed_at is null returning role,kind,sender::text`, c.VenueId, c.user, c.ID).Scan(&role, &kind, &sender); err != nil {
			return fault{409, "INVITATION_EXPIRED"}
		}
		if c.Action == "reject" {
			return c.notify(sender)
		}
		if kind == "access" {
			if c.role != "owner" {
				return denied
			}
			return c.invite(sender, "invite", "designer")
		}
		if kind == "transfer" {
			if !c.recent() {
				return fault{403, "VENUE_REAUTH"}
			}
			if err := c.clearOwnership(c.VenueId); err != nil {
				return err
			}
			if err := c.exec("update venues set revision=revision+1 where id=$1", c.VenueId); err != nil {
				return err
			}
		}
		if err := c.exec("insert into venue_memberships(venue_id,user_id,role) values($1,$2,$3)", c.VenueId, c.user, role); err != nil {
			return err
		}
		return c.notify(sender)
	}
	var target string
	if c.Action == "access" {
		if c.role != "" {
			return stale
		}
		if err := c.row("select user_id::text from venue_memberships where venue_id=$1 and role='owner'", c.VenueId).Scan(&target); err != nil {
			return err
		}
		return c.invite(target, "access", "designer")
	}
	if err := c.row("select id::text from users where username=$1 and is_active and id<>$2 for share", Clean(c.Username), c.user).Scan(&target); err != nil {
		return err
	}
	if c.Action == "transfer" {
		if !c.recent() {
			return fault{403, "VENUE_REAUTH"}
		}
		return c.invite(target, "transfer", "owner")
	}
	if c.Role != "manager" && c.Role != "designer" {
		return bad
	}
	return c.invite(target, "invite", c.Role)
}
func (c *change) invite(target, kind, role string) error {
	if err := c.exec("update venue_invitations set closed_at=now() where venue_id=$1 and closed_at is null and expires<=now()", c.VenueId); err != nil {
		return err
	}
	if err := c.row("insert into venue_invitations(venue_id,sender,recipient,role,kind) values($1,$2,$3,$4,$5) returning id::text", c.VenueId, c.user, target, role, kind).Scan(&c.out.ID); err != nil {
		return err
	}
	return c.notify(target)
}

func (c *change) decide() error {
	var status, org string
	if err := c.row(`select b.status,e.organizer_id::text from event_venue_links b join events e on e.id=b.event_id join event_locations l on l.event_id=e.id
 where b.id=$1 and b.venue_id=$2 and b.revision=$3 and b.superseded_at is null and e.status='published' and e.end_time>now()
 and l.venue_id=b.venue_id and l.location_revision=$4 for update of b`, c.ID, c.VenueId, c.Revision, c.locRev).Scan(&status, &org); err != nil {
		return fault{409, "ASSOCIATION_STALE"}
	}
	if (c.Action == "appeal") != (org == c.user) {
		return denied
	}
	state := "confirmed"
	switch c.Action {
	case "appeal":
		if status != "disputed" || c.Reason == "" {
			return stale
		}
		state = "pending"
		if err := c.exec("select venue_notify(user_id) from venue_memberships where venue_id=$1 and role<>'designer' and user_id<>$2", c.VenueId, c.user); err != nil {
			return err
		}
	case "decline", "dispute":
		if c.Reason == "" || status != "pending" && status != "confirmed" {
			return bad
		}
		state = "disputed"
		if err := c.exec("insert into venue_cases(link_id,reason) values($1,$2) on conflict(link_id) do update set resolved_at=null,reason=excluded.reason", c.ID, c.Reason); err != nil {
			return err
		}
	default:
		if status != "pending" {
			return stale
		}
		if c.Action == "accept_partner" {
			if err := c.exec("insert into venue_organizer_partners(venue_id,organizer_id) values($1,$2) on conflict(venue_id,organizer_id) do update set active=true,revision=venue_organizer_partners.revision+1", c.VenueId, org); err != nil {
				return err
			}
		}
		if err := c.exec("update venue_cases set resolved_at=now() where link_id=$1", c.ID); err != nil {
			return err
		}
	}
	c.out.Status = state
	if err := c.update("update event_venue_links set revision=revision+1,status=$2,origin=$3,decided_by=$4,decided_at=now(),reason=$5 where id=$1", c.ID, state, c.Action, c.user, c.Reason); err != nil {
		return err
	}
	return c.notify(org)
}
