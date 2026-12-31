package events

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"os"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	db "pulse-api/db/generated"
	"pulse-api/internal/router"
	"pulse-api/internal/venues"
)

type selection struct {
	Kind      string   `json:"kind"`
	VenueID   string   `json:"venueId,omitempty"`
	Revision  int      `json:"expectedLocationRevision,omitempty"`
	Place     string   `json:"googlePlaceId,omitempty"`
	Name      string   `json:"name,omitempty"`
	Address   string   `json:"address,omitempty"`
	City      string   `json:"city,omitempty"`
	Latitude  *float64 `json:"latitude,omitempty"`
	Longitude *float64 `json:"longitude,omitempty"`
}

func parseSelection(w http.ResponseWriter, r *http.Request, raw json.RawMessage, place string) (s selection, ok bool) {
	if raw == nil {
		return s, true
	}
	var fields map[string]any
	if json.Unmarshal(raw, &fields) != nil || json.NewDecoder(bytes.NewReader(raw)).Decode(&s) != nil {
		router.RespondWithError(w, 400, "INVALID_LOCATION")
		return
	}
	switch s.Kind {
	case "venue":
		var id pgtype.UUID
		ok = len(fields) == 3 && id.Scan(s.VenueID) == nil && id.Valid && s.Revision > 0 && place == ""
	case "manual":
		s.Name = venues.Clean(s.Name)
		s.City = venues.Clean(s.City)
		s.Address = venues.Clean(s.Address)
		ok = len(fields) == 6 && place == "" && s.Name != "" && len(s.Name) <= 120 && s.City != "" && len(s.City) <= 90 && len(s.Address) >= 3 && len(s.Address) <= 250 && s.Latitude != nil && s.Longitude != nil && *s.Latitude >= -90 && *s.Latitude <= 90 && *s.Longitude >= -180 && *s.Longitude <= 180
	case "google":
		ok = len(fields) == 2 && place == s.Place && strings.TrimSpace(s.Place) != "" && len(s.Place) <= 250 && !strings.ContainsAny(s.Place, "?#& ")
		if key := os.Getenv("GOOGLE_MAPS_API_KEY"); ok && key != "" {
			ok = validateGooglePlaceID(r.Context(), place, key) == nil
		}
	}
	if !ok {
		router.RespondWithError(w, 400, "INVALID_LOCATION")
		return
	}
	if !venues.Enabled("SELECTION") && s.Kind == "venue" {
		router.RespondWithError(w, 409, "VENUE_READ_ONLY")
		return s, false
	}
	return
}

type eventLocation struct {
	Name, City, Google *string
	Lat, Lng           *float64
	Address            *string
}

func (s *selection) resolve(w http.ResponseWriter, ctx context.Context, tx pgx.Tx, dst eventLocation, old *db.Events) (pgtype.Text, bool) {
	var address pgtype.Text
	if s.Kind == "" && old != nil {
		var source string
		if err := tx.QueryRow(ctx, `select coalesce((select source from event_locations where event_id=$1),'legacy')`, old.ID).Scan(&source); err != nil {
			venues.Fail(w, err)
			return address, false
		}
		changed := *dst.Name != old.LocationName || *dst.Lat != old.Latitude || *dst.Lng != old.Longitude
		if source == "venue" || source == "manual" || source == "google" {
			if changed || *dst.City != old.City || (*dst.Google != "" && *dst.Google != old.GooglePlaceID) || (dst.Address != nil && *dst.Address != old.LocationAddress.String) {
				router.RespondWithError(w, 409, "LOCATION_SELECTION_REQUIRED")
				return address, false
			}
		}
		if *dst.Google == "" {
			if changed {
				router.RespondWithError(w, 400, "Selecteaza o locatie din sugestiile Google dupa ce modifici locatia")
				return address, false
			}
			*dst.Google = old.GooglePlaceID
		}
		if *dst.Google != old.GooglePlaceID {
			address.Valid = true
		}
		return address, true
	}
	switch s.Kind {
	case "venue":
		var p venues.Profile
		err := tx.QueryRow(ctx, "select profile from venues where id=$1 and location_revision=$2 and status in ('active','unclaimed') for share", s.VenueID, s.Revision).Scan(&p)
		if err != nil || p.Latitude == nil || p.Longitude == nil {
			router.RespondWithError(w, 409, "VENUE_LOCATION_CHANGED")
			return address, false
		}
		*dst.Name, *dst.City, *dst.Lat, *dst.Lng = p.Name, p.City, *p.Latitude, *p.Longitude
		address = pgtype.Text{String: p.Address, Valid: true}
	case "manual":
		*dst.Name, *dst.City, *dst.Lat, *dst.Lng = s.Name, s.City, *s.Latitude, *s.Longitude
		address = pgtype.Text{String: s.Address, Valid: true}
	case "google":
		if *dst.City == "" || *dst.Name == "" || *dst.Lat < -90 || *dst.Lat > 90 || *dst.Lng < -180 || *dst.Lng > 180 {
			router.RespondWithError(w, 400, "INVALID_LOCATION")
			return address, false
		}
		address.Valid = true
		if dst.Address != nil {
			address.String = venues.Clean(*dst.Address)
		}
	}
	if old != nil && (s.Kind == "manual" || s.Kind == "google") {
		var blocked bool
		if err := tx.QueryRow(ctx, "select venue_pin_blocked($1,$2,$3,$4,$5)", old.ID, *dst.Lat, *dst.Lng, *dst.City, address.String).Scan(&blocked); err != nil {
			venues.Fail(w, err)
			return address, false
		}
		if blocked {
			router.RespondWithError(w, 409, "LOCATION_DISPUTED")
			return address, false
		}
	}
	return address, true
}
func (s selection) save(w http.ResponseWriter, ctx context.Context, tx pgx.Tx, id pgtype.UUID) bool {
	if s.Kind == "" {
		return true
	}
	_, err := tx.Exec(ctx, `insert into event_locations(event_id,source,venue_id,location_revision) values($1,$2,nullif($3,'')::uuid,nullif($4::int,0))
 on conflict(event_id) do update set source=excluded.source,venue_id=excluded.venue_id,location_revision=excluded.location_revision,revision=event_locations.revision+1
 where (event_locations.source,event_locations.venue_id,event_locations.location_revision) is distinct from (excluded.source,excluded.venue_id,excluded.location_revision)`, id, s.Kind, s.VenueID, s.Revision)
	if err != nil {
		venues.Fail(w, err)
	}
	return err == nil
}

type venueFields struct {
	VenueID           string          `json:"venueId,omitempty"`
	LocationAddress   string          `json:"locationAddress,omitempty"`
	LocationDisputed  bool            `json:"locationDisputed,omitempty"`
	LocationSelection json.RawMessage `json:"locationSelection,omitempty"`
	Association       json.RawMessage `json:"association,omitempty"`
	VenueDesign       json.RawMessage `json:"venueDesign,omitempty"`
}

// Omit the disputed coordinates altogether, including for old clients.
func (e EventResponse) MarshalJSON() ([]byte, error) {
	type plain EventResponse
	if !e.LocationDisputed {
		return json.Marshal(plain(e))
	}
	return json.Marshal(struct {
		plain
		Lat *float64 `json:"latitude,omitempty"`
		Lng *float64 `json:"longitude,omitempty"`
	}{plain: plain(e)})
}
func (h *Handler) hydrate(w http.ResponseWriter, r *http.Request, items []EventResponse, private bool) bool {
	if h.DB == nil || len(items) == 0 {
		return true
	}
	ids := make([]string, len(items))
	index := map[string]int{}
	for i, e := range items {
		ids[i] = e.ID
		index[e.ID] = i
	}
	rows, err := h.DB.Query(r.Context(), `select e.id::text,coalesce(e.location_address,''),venue_location_hidden(e.id),
 case when b.status='confirmed' and not venue_location_hidden(e.id) and v.status='active' and v.location_revision=l.location_revision and e.status='published' and e.end_time>now() then v.id::text else '' end,
 case when $3 and b.status='confirmed' and d.published and d.location_revision=l.location_revision and v.location_revision=l.location_revision and v.status='active' and e.status='published' and e.end_time>now() and not venue_location_hidden(e.id) then `+venues.PublicDesign+` end,
 case when $2 then case l.source
 when 'venue' then jsonb_build_object('kind','venue','venueId',l.venue_id,'expectedLocationRevision',l.location_revision)
 when 'manual' then jsonb_build_object('kind','manual','name',e.location_name,'city',e.city,'latitude',e.latitude,'longitude',e.longitude,'address',e.location_address)
 when 'google' then jsonb_build_object('kind','google','googlePlaceId',e.google_place_id) end end,
 case when $2 and b.id is not null then jsonb_build_object('id',b.id,'eventId',e.id,'venueId',b.venue_id,'venueName',v.profile->>'name','revision',b.revision,
 'origin',b.origin,'reason',coalesce(x.reason,b.reason),'status',case when x.id is not null then 'disputed' when v.location_revision<>l.location_revision or v.status not in ('active','unclaimed') then 'unavailable' else b.status end,
 'reviewRequested',coalesce(x.appeal_reason<>'',false),'appealReason',coalesce(x.appeal_reason,''),
 'canAppeal',x.id is not null and x.appeal_reason='' and not x.refused and v.status='active' and l.location_revision=v.location_revision and e.status='published' and e.end_time>now()) end,
 e.location_name,e.city,e.latitude,e.longitude,e.google_place_id
 from events e left join event_locations l on e.id=l.event_id left join venues v on v.id=l.venue_id left join venue_designs d on d.venue_id=v.id and d.version=v.published_version
 left join event_venue_links b on b.event_id=e.id and b.superseded_at is null and b.venue_id=l.venue_id
 left join venue_blocked_locations x on x.event_id=e.id and x.venue_id=l.venue_id
 where e.id=any($1::uuid[])`, ids, private, venues.Enabled("RENDER") && !strings.HasSuffix(r.URL.Path, "/event-feed"))
	if err != nil {
		venues.Fail(w, err)
		return false
	}
	defer rows.Close()
	for rows.Next() {
		var id, name, city, place string
		var lat, lng float64
		var f venueFields
		if err := rows.Scan(&id, &f.LocationAddress, &f.LocationDisputed, &f.VenueID, &f.VenueDesign, &f.LocationSelection, &f.Association, &name, &city, &lat, &lng, &place); err != nil {
			venues.Fail(w, err)
			return false
		}
		item := &items[index[id]]
		delete(index, id)
		if f.VenueID == "" {
			f.VenueDesign = nil
		}
		if private {
			f.LocationDisputed = false
		}
		if f.LocationDisputed {
			f.VenueID = ""
			f.VenueDesign = nil
			item.IsLive = false
			f.LocationAddress = ""
			name = "Locație în curs de confirmare"
			city = ""
			place = ""
		}
		item.venueFields = f
		item.LocationName, item.City, item.GooglePlaceID, item.Latitude, item.Longitude = name, city, place, lat, lng
	}
	if err = rows.Err(); err != nil {
		venues.Fail(w, err)
		return false
	}
	// A cached row can disappear between the catalog and projection reads.
	// Never return the old, unprojected address in that case.
	if len(index) > 0 {
		venues.Fail(w, pgx.ErrNoRows)
		return false
	}
	if w.Header().Get("Cache-Control") != "no-store" {
		w.Header().Set("Cache-Control", "private, no-store")
	}
	return true
}
func (h *Handler) respondEdition(w http.ResponseWriter, r *http.Request, code int, item EventResponse, private bool) {
	list := []EventResponse{item}
	if h.hydrate(w, r, list, private) {
		router.RespondWithJSON(w, code, list[0])
	}
}
