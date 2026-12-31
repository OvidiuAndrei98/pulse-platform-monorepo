package venues

import (
	"encoding/json"
	"math"
	"reflect"
)

// The enclosing command already locks this venue, checks role and status,
// deduplicates retries, and audits the result in the same transaction.
func (c *change) design() error {
	if c.Revision != c.designRev {
		return fault{409, "DESIGN_VERSION_CONFLICT"}
	}
	c.out.ID = c.VenueId
	if c.Action == "unpublish" {
		// Keep an intervening private edit as the latest draft. Leave the published
		// snapshot immutable so restoring it still creates a fresh version.
		if err := c.update(`insert into venue_designs(venue_id,version,location_revision,spec,author,published)
 select v.id,$2,v.location_revision,jsonb_set(d.spec,'{geometryRevision}',to_jsonb($2::int)),$3,false
 from venues v join venue_designs d on d.venue_id=v.id and d.version=v.design_revision and d.location_revision=v.location_revision
 where v.id=$1 and v.published_version is not null`, c.VenueId, c.out.Revision, c.user); err != nil {
			return err
		}
		return c.update("update venues set design_revision=$2,published_version=null where id=$1", c.VenueId, c.out.Revision)
	}
	if c.Action == "restore" {
		if err := c.row("select spec from venue_designs where venue_id=$1 and version=$2 and published and location_revision=$3", c.VenueId, c.Version, c.locRev).Scan(&c.Design); err != nil {
			return err
		}
	}
	d := c.Design
	if d == nil {
		return bad
	}
	published := c.Action != "draft"
	// A restore is intentional only if the editor understands the newest
	// document. An older client can also echo a v3 schema number unmodified.
	if d.SchemaVersion == 3 && c.DesignSchemaVersion < 3 {
		return fault{409, "DESIGN_UPGRADE_REQUIRED"}
	}
	if d.SchemaVersion < 3 && c.DesignSchemaVersion < 3 {
		var upgraded bool
		if err := c.row(`select exists(select 1 from venue_designs where venue_id=$1 and location_revision=$2 and spec->>'schemaVersion'='3')`, c.VenueId, c.locRev).Scan(&upgraded); err != nil {
			return err
		}
		if upgraded {
			return fault{409, "DESIGN_UPGRADE_REQUIRED"}
		}
	}
	if c.Action == "restore" && c.DesignSchemaVersion < 2 || d.SchemaVersion == 1 && c.Action != "restore" {
		var upgraded bool
		if err := c.row(`select exists(select 1 from venue_designs where venue_id=$1 and location_revision=$2 and spec->>'schemaVersion'='2')`, c.VenueId, c.locRev).Scan(&upgraded); err != nil {
			return err
		}
		if upgraded {
			return fault{409, "DESIGN_UPGRADE_REQUIRED"}
		}
	}
	switch d.SchemaVersion {
	case 1:
		if !d.validLegacy(published) {
			return fault{400, "INVALID_FOOTPRINT"}
		}
	case 2, 3:
		if d.Anchor == nil || d.Anchor.LocationRevision != c.locRev || c.current.Latitude == nil || c.current.Longitude == nil ||
			math.Abs(d.Anchor.Latitude-*c.current.Latitude) > 1e-8 || math.Abs(d.Anchor.Longitude-*c.current.Longitude) > 1e-8 {
			return fault{409, "LOCATION_CHANGED"}
		}
		d.Anchor.Latitude, d.Anchor.Longitude = *c.current.Latitude, *c.current.Longitude
		if code := d.geometryError(published); code != "" {
			return fault{400, code}
		}
		// New editors also advertise v3 when publishing an untouched v2 draft.
		if d.SchemaVersion == 2 && c.DesignSchemaVersion >= 3 && c.Action == "publish" && !d.directEntry() {
			return fault{400, "ENTRY_OUTSIDE"}
		}
		if d.Host != nil {
			var previous *Host
			if err := c.row(`select (select spec->'host' from venue_designs where venue_id=$1 and version=$2 and location_revision=$3)`, c.VenueId, c.designRev, c.locRev).Scan(&previous); err != nil {
				return err
			}
			// A material or entrance edit leaves the host reference stable.
			d.Host.Revision = 1
			if previous != nil {
				d.Host.Revision = previous.Revision
				previous.Confirmed = d.Host.Confirmed
				if !reflect.DeepEqual(previous, d.Host) {
					d.Host.Revision++
				}
			}
		}
		if a := d.Appearance; a != nil && a.LogoEventID != "" {
			var ok bool
			if err := c.row(`select exists(select 1 from event_venue_links b join events e on e.id=b.event_id
 join event_locations l on l.event_id=e.id and l.venue_id=b.venue_id
 where b.venue_id=$1 and b.event_id=$2 and b.superseded_at is null and b.status='confirmed'
 and l.location_revision=$3 and e.status='published' and e.end_time>now() and coalesce(e.banner_url,'')<>'')`, c.VenueId, a.LogoEventID, c.locRev).Scan(&ok); err != nil {
				return err
			}
			if !ok {
				return fault{400, "INVALID_APPEARANCE"}
			}
		}
	default:
		return bad
	}
	d.GeometryRevision = c.out.Revision
	if data, err := json.Marshal(d); err != nil || len(data) > 128<<10 {
		return fault{400, "DESIGN_TOO_COMPLEX"}
	}
	if err := c.exec(`insert into venue_designs(venue_id,version,location_revision,spec,author,published) values($1,$2,$3,$4,$5,$6)`, c.VenueId, c.out.Revision, c.locRev, d, c.user, published); err != nil {
		return err
	}
	return c.update("update venues set design_revision=$2,published_version=case when $3 then $2 else published_version end where id=$1", c.VenueId, c.out.Revision, published)
}
