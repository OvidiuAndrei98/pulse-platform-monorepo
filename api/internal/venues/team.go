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
			if c.Role == "" {
				c.Role = "designer"
			}
			if c.Role != "designer" && c.Role != "manager" {
				return bad
			}
			return c.invite(sender, "invite", c.Role)
		}
		if kind == "transfer" {
			if !c.recent() {
				return fault{403, "VENUE_REAUTH"}
			}
			var eligible bool
			if err := c.row(`select role in ('organizer','admin') from users where id=$1 and is_active for share`, c.user).Scan(&eligible); err != nil || !eligible {
				return fault{403, "VENUE_ORGANIZER_REQUIRED"}
			}
			if err := c.row("select true from venue_memberships where user_id=$1 and venue_id=$2 and role='owner' for share", sender, c.VenueId).Scan(&eligible); err != nil {
				return stale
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
	return c.alert(target, "invitation", c.out.ID, "")
}
