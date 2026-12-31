package venues

func (c *change) claim() error {
	if !c.Profile.valid() || Clean(c.Contact) == "" || Clean(c.Channel) == "" || Clean(c.Relation) == "" {
		return bad
	}
	kind := "new"
	if c.VenueId != "" {
		switch c.status {
		case "active":
			kind = "ownership"
			if c.role == "owner" {
				kind = "location"
			}
		case "unclaimed":
			kind = "claim"
		default:
			return stale
		}
	}
	c.Profile.Cover = ""
	c.out.Status = "pending"
	if c.Action == "resubmit" {
		return c.update(`update venue_claims set proposal=$4,candidate=$5,contact=$6,relation=$7,channel=$8,revision=revision+1,status='pending',changed_at=now()
 where applicant=$1 and id=$2 and revision=$3 and status='needs_info' and venue_id is not distinct from nullif($9,'')::uuid and kind=$10`, c.user, c.ID, c.Revision, c.Profile, c.Profile.key(), c.Contact, c.Relation, c.Channel, c.VenueId, kind)
	}
	c.out.Revision = 1
	return c.row(`insert into venue_claims(applicant,venue_id,candidate,proposal,kind,contact,relation,channel)
 values($1,nullif($2,'')::uuid,$3,$4,$5,$6,$7,$8) returning id::text`, c.user, c.VenueId, c.Profile.key(), c.Profile, kind, c.Contact, c.Relation, c.Channel).Scan(&c.out.ID)
}

func (c *change) review() error {
	switch c.Action {
	case "confirm_location", "deny_location":
		var locked bool
		if err := c.row(`select true from events e join event_venue_links b on b.event_id=e.id where b.id=$1 and b.venue_id=$2 for update of e`, c.ID, c.VenueId).Scan(&locked); err != nil {
			return stale
		}
		if err := c.row("select true from venues where id=$1 for update", c.VenueId).Scan(&locked); err != nil {
			return stale
		}
		return c.decide()
	case "suspend", "archive", "restore":
		state := map[string]string{"suspend": "suspended", "archive": "archived", "restore": "active"}[c.Action]
		c.out.Status = state
		c.out.ID = c.VenueId
		return c.update(`update venues v set status=$3,revision=revision+1 where v.id=$1 and revision=$2 and status<>$3 and status<>'archived'
 and not exists(select from venue_memberships where venue_id=v.id and user_id=$4)
 and ($3<>'active' or exists(select from venue_memberships m join users u on u.id=m.user_id where venue_id=v.id and m.role='owner' and u.is_active))`, c.VenueId, c.Revision, state, c.user)
	case "editorial":
		if !c.Profile.valid() || c.Profile.Cover != "" {
			return bad
		}
		c.out.Status = "unclaimed"
		c.out.Revision = 1
		return c.createVenue(*c.Profile, "unclaimed", &c.out.ID)
	case "approve", "needs_info", "reject", "attach":
	default:
		return bad
	}
	// Lock the review group before locking individual claims so that concurrent
	// reviewers can close competing applications in the same transaction.
	if c.Action == "approve" {
		if err := c.exec("select pg_advisory_xact_lock(hashtextextended(coalesce(venue_id::text,candidate),2)) from venue_claims where id=$1", c.ID); err != nil {
			return err
		}
	}
	var applicant, target, kind string
	var p Profile
	if err := c.row(`select applicant::text,coalesce(venue_id::text,''),proposal,kind from venue_claims where id=$1 and revision=$2 and status='pending' for update`, c.ID, c.Revision).Scan(&applicant, &target, &p, &kind); err != nil {
		return stale
	}
	if applicant == c.user {
		return denied
	}
	if c.Action == "attach" {
		if kind != "new" || c.VenueId == "" {
			return bad
		}
		target = c.VenueId
		kind = "claim"
	}
	if target != "" {
		var related bool
		if err := c.row(`select status,exists(select from venue_memberships where venue_id=v.id and user_id=$2) from venues v where v.id=$1 for update`, target, c.user).Scan(&c.status, &related); err != nil {
			return err
		}
		if related {
			return denied
		}
	}
	c.out.Status = map[string]string{"approve": "approved", "needs_info": "needs_info", "reject": "rejected", "attach": "needs_info"}[c.Action]
	if c.Action == "approve" {
		var active bool
		if err := c.row("select is_active from users where id=$1 for share", applicant).Scan(&active); err != nil || !active {
			return stale
		}
		if kind == "location" {
			if err := c.checkDuplicate(p, target); err != nil {
				return err
			}
			if err := c.update(`update venues v set profile=$2,candidate=$3,location_revision=location_revision+1,revision=revision+1,published_version=null where id=$1 and status='active'
 and exists(select from venue_memberships where venue_id=v.id and role='owner' and user_id=$4)`, target, p, p.key(), applicant); err != nil {
				return err
			}
		} else {
			if target == "" {
				if err := c.createVenue(p, "active", &target); err != nil {
					return err
				}
			} else {
				if kind == "ownership" && c.status == "suspended" {
					if err := c.clearOwnership(target); err != nil {
						return err
					}
				} else if c.status != "unclaimed" {
					return fault{409, "VENUE_OWNER_EXISTS"}
				}
				if err := c.update("update venues set status='active',revision=revision+1 where id=$1", target); err != nil {
					return err
				}
			}
			if err := c.exec(`with resolved as (
  update venue_claims set status='conflict',revision=revision+1,changed_at=now()
  where id<>$1 and status in ('pending','needs_info') and
  ((venue_id=$2 and kind='claim') or (venue_id is null and candidate=$3 and
   proposal->'latitude'=($4::jsonb)->'latitude' and proposal->'longitude'=($4::jsonb)->'longitude'))
  returning applicant,id)
 select venue_alert(applicant,'claim',$2,id) from resolved`, c.ID, target, p.key(), p); err != nil {
				return err
			}
			if err := c.exec("insert into venue_memberships(venue_id,user_id,role) values($1,$2,'owner')", target, applicant); err != nil {
				return err
			}
		}
	}
	if err := c.update(`update venue_claims set reviewer=$2,reason=$3,internal_reason=$4,status=$5,revision=revision+1,changed_at=now(),venue_id=nullif($6,'')::uuid,kind=$7 where id=$1`, c.ID, c.user, c.Reason, c.InternalReason, c.out.Status, target, kind); err != nil {
		return err
	}
	c.VenueId = target
	return c.alert(applicant, "claim", c.ID, "")
}

// Serialize editorial creation and reviewed address changes by normalized
// identity. A different floor or punctuation must not create another copy
// of the same club. Distinct club names at the same address remain valid.
func (c *change) checkDuplicate(p Profile, except string) error {
	if err := c.exec(`select pg_advisory_xact_lock(hashtextextended(
 outing_location_key($1)||'|'||outing_location_key($2)||'|'||outing_location_key($3),1))`, p.City, p.Address, p.Name); err != nil {
		return err
	}
	var duplicate bool
	if err := c.row(`select exists(select from venues where status<>'archived' and id is distinct from nullif($4,'')::uuid
 and outing_location_key(profile->>'city')=outing_location_key($1)
 and outing_location_key(profile->>'address')=outing_location_key($2)
 and outing_location_key(profile->>'name')=outing_location_key($3))`, p.City, p.Address, p.Name, except).Scan(&duplicate); err != nil {
		return err
	}
	if duplicate {
		return fault{409, "VENUE_DUPLICATE_REVIEW"}
	}
	return nil
}
func (c *change) createVenue(p Profile, status string, id *string) error {
	if err := c.checkDuplicate(p, ""); err != nil {
		return err
	}
	return c.row("insert into venues(profile,candidate,status) values($1,$2,$3) returning id::text", p, p.key(), status).Scan(id)
}
func (c *change) clearOwnership(target string) error {
	for _, sql := range []string{
		"delete from venue_memberships where venue_id=$1",
		"update venue_invitations set closed_at=now() where venue_id=$1 and closed_at is null",
		"update venue_organizer_partners set active=false,revision=revision+1 where venue_id=$1 and active",
	} {
		if err := c.exec(sql, target); err != nil {
			return err
		}
	}
	return nil
}
