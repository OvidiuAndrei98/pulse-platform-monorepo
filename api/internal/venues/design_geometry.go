package venues

import (
	"fmt"
	"math"
	"regexp"
	"slices"
	"unicode/utf8"
)

type Anchor struct {
	Longitude        float64 `json:"longitude"`
	Latitude         float64 `json:"latitude"`
	LocationRevision int     `json:"locationRevision"`
	Axes             string  `json:"axes"`
	Units            string  `json:"units"`
}
type Host struct {
	Polygons     []Polygon `json:"polygons"`
	Source       string    `json:"source"`
	Revision     int       `json:"revision"`
	LevelHeights []float64 `json:"levelHeights"`
	Base         float64   `json:"base"`
	Confirmed    bool      `json:"confirmed"`
	ID           string    `json:"id,omitempty"`
	Reference    string    `json:"reference,omitempty"`
	Estimated    *bool     `json:"estimated,omitempty"`
	SlopedRoof   *bool     `json:"slopedRoof,omitempty"`
}
type Zone struct {
	Spaces   []Space   `json:"spaces,omitempty"`
	ID       string    `json:"id"`
	Kind     string    `json:"kind"`
	Level    int       `json:"level"`
	Whole    bool      `json:"whole"`
	Polygons []Polygon `json:"polygons"`
}
type Entrance struct {
	Point     Point   `json:"point"`
	Normal    Point   `json:"normal"`
	Start     Point   `json:"start"`
	End       Point   `json:"end"`
	Segment   string  `json:"segment"`
	Polygon   int     `json:"polygon"`
	ZoneID    string  `json:"zoneId,omitempty"`
	Side      int     `json:"side"`
	Fraction  float64 `json:"fraction"`
	Width     float64 `json:"width"`
	Longitude float64 `json:"longitude"`
	Latitude  float64 `json:"latitude"`
}
type Appearance struct {
	Frame        string       `json:"frame,omitempty"`
	SignSegment  string       `json:"signSegment,omitempty"`
	Faces        []Face       `json:"faces,omitzero"`
	Objects      []Decoration `json:"objects,omitzero"`
	WindowCount  *int         `json:"windowCount,omitempty"`
	SignBack     *bool        `json:"signBack,omitempty"`
	SignFont     string       `json:"signFont,omitempty"`
	SignLit      *bool        `json:"signLit,omitempty"`
	SignPanel    *bool        `json:"signPanel,omitempty"`
	LogoEventID  string       `json:"logoEventId,omitempty"`
	EntryWidth   *float64     `json:"entryWidth,omitempty"`
	Layout       *int         `json:"layout,omitempty"`
	LightSides   []int        `json:"lightSides,omitzero"`
	Instructions string       `json:"instructions,omitempty"`
	Shared       *bool        `json:"shared,omitempty"`
}
type Face struct {
	Segment string `json:"segment"`
	Windows *bool  `json:"windows,omitempty"`
	Lights  *bool  `json:"lights,omitempty"`
	Facade  string `json:"facade,omitempty"`
}
type Decoration struct {
	ID       string  `json:"id,omitempty"`
	Locked   bool    `json:"locked,omitempty"`
	GroupID  string  `json:"groupId,omitempty"`
	Finish   string  `json:"finish,omitempty"`
	Bar      string  `json:"bar,omitempty"`
	Stools   *int    `json:"stools,omitempty"`
	Lit      *bool   `json:"lit,omitempty"`
	Kind     string  `json:"kind"`
	ZoneID   string  `json:"zoneId"`
	Point    Point   `json:"point"`
	Rotation float64 `json:"rotation"`
	Scale    float64 `json:"scale"`
}

var geometryID = regexp.MustCompile("^[a-zA-Z0-9._:-]{1,96}$")
var decor = []string{"canopy", "plants", "steps", "bar", "tables", "pool", "dj", "rail", "carpet", "ropes", "pergola", "lounge", "palms", "umbrellas", "chairs", "lamps", "skylight", "stage", "fence"}

func between(n, min, max float64) bool { return n >= min && n <= max }
func validIndex(i, n int) bool         { return i >= 0 && i < n }

func (d *Design) geometryError(publish bool) string {
	a, h := d.Anchor, d.Host
	if a == nil || a.Axes != "ENU" || a.Units != "m" || a.LocationRevision < 1 || !between(a.Latitude, -85, 85) || !between(a.Longitude, -180, 180) {
		return "LOCATION_CHANGED"
	}
	if d.Zones == nil || len(d.Zones) > 72 || d.Levels < 1 || d.Levels > 60 || !validIndex(d.Level, d.Levels) || !between(d.Height, 2.5, 8) {
		return "INVALID_ZONE"
	}
	total := 0
	check := func(polygons []Polygon) string {
		for _, p := range polygons {
			total += len(p.Outer)
			for _, hole := range p.Holes {
				total += len(hole)
			}
			if total > maxGeometryPoints {
				return "DESIGN_TOO_COMPLEX"
			}
			if !p.valid() {
				return "INVALID_FOOTPRINT"
			}
		}
		return ""
	}
	if h != nil {
		if len(h.Polygons) < 1 || len(h.Polygons) > 32 || len(h.LevelHeights) != d.Levels || !between(h.Base, 0, 100) || h.Revision < 1 ||
			!slices.Contains([]string{"legacy", "manual", "map"}, h.Source) || h.ID != "" && !geometryID.MatchString(h.ID) || len(h.Reference) > 200 {
			return "INVALID_HOST"
		}
		for _, height := range h.LevelHeights {
			if !between(height, 2.5, 8) {
				return "INVALID_HOST"
			}
		}
		if code := check(h.Polygons); code != "" {
			if code == "INVALID_FOOTPRINT" {
				return "INVALID_HOST"
			}
			return code
		}
		sum := 0.
		for _, p := range h.Polygons {
			sum += p.area()
		}
		if !(math.Abs(unionArea(h.Polygons, nil)-sum) <= areaEpsilon) {
			return "INVALID_HOST"
		}
	}
	zones := make(map[string]Zone)
	for _, z := range d.Zones {
		if _, seen := zones[z.ID]; seen || !geometryID.MatchString(z.ID) || z.Polygons == nil || z.Whole != (len(z.Polygons) == 0) {
			return "INVALID_ZONE"
		}
		switch z.Kind {
		case "indoor":
			if h == nil || !validIndex(z.Level, d.Levels) {
				return "INVALID_ZONE"
			}
		case "roof":
			if h == nil || z.Level != d.Levels || z.Whole && h.SlopedRoof != nil && *h.SlopedRoof {
				return "INVALID_ZONE"
			}
		case "outdoor":
			if z.Whole || z.Level != 0 {
				return "INVALID_ZONE"
			}
		default:
			return "INVALID_ZONE"
		}
		if code := check(z.Polygons); code != "" {
			if code == "INVALID_FOOTPRINT" {
				return "INVALID_ZONE"
			}
			return code
		}
		if z.Kind != "outdoor" && !z.Whole {
			outside := unionArea(z.Polygons, h.Polygons)
			if math.IsNaN(outside) {
				return "DESIGN_TOO_COMPLEX"
			}
			if outside > areaEpsilon {
				return "ZONE_OUTSIDE_HOST"
			}
		}
		zones[z.ID] = z
		if len(z.Spaces) > 24 || (d.SchemaVersion != 3 && len(z.Spaces) > 0) {
			return "INVALID_SPACE"
		}
		for _, room := range z.Spaces {
			if len(room.Footprint.Holes) != 0 || check([]Polygon{room.Footprint}) != "" {
				return "INVALID_SPACE"
			}
		}
	}
	if publish && (!d.Confirmed || h != nil && !h.Confirmed) {
		return "CONFIRM_GEOMETRY"
	}
	if publish && len(zones) == 0 {
		return "INVALID_ZONE"
	}
	if code := d.entranceError(publish, zones); code != "" {
		return code
	}
	if !d.validAppearance(publish, zones) {
		return "INVALID_APPEARANCE"
	}
	return d.layoutError(zones, publish)
}

func (d *Design) validAppearance(publish bool, zones map[string]Zone) bool {
	if !color.MatchString(d.Light) || !color.MatchString(d.Roof) || !color.MatchString(d.Facade) || !between(d.Intensity, 0, 1) || !between(d.SignSize, 0.5, 4) ||
		utf8.RuneCountInString(d.Sign) > 64 || !slices.Contains([]string{"whole", "upper", "top", "roof", "ground", "outdoor"}, d.Placement) ||
		d.Decor == nil || len(d.Decor) > 20 || len(d.Material) > 32 || len(d.Style) > 32 || len(d.Footprint) > 0 && !validIndex(d.SignSide, len(d.Footprint)) {
		return false
	}
	for _, kind := range d.Decor {
		if !slices.Contains(decor, kind) {
			return false
		}
	}
	a := d.Appearance
	if a == nil {
		return true
	}
	if utf8.RuneCountInString(a.Instructions) > 600 || len(a.Frame) > 32 || len(a.SignFont) > 48 || a.WindowCount != nil && !validIndex(*a.WindowCount, 101) ||
		a.Layout != nil && !validIndex(*a.Layout, 101) || a.EntryWidth != nil && !between(*a.EntryWidth, 0.5, 30) || a.LogoEventID != "" && !uuid.MatchString(a.LogoEventID) ||
		len(a.LightSides) > 256 || len(a.Faces) > 256 || len(a.Objects) > 128 {
		return false
	}
	for _, side := range a.LightSides {
		if !validIndex(side, len(d.Footprint)) {
			return false
		}
	}
	if a.SignSegment != "" && (len(d.Footprint) == 0 || a.SignSegment != wallKey(d.Footprint, d.SignSide)) {
		return false
	}
	if len(a.Faces) > 0 {
		keys := make(map[string]bool)
		for i := range d.Footprint {
			keys[wallKey(d.Footprint, i)] = true
		}
		for _, face := range a.Faces {
			if !keys[face.Segment] || face.Facade != "" && !color.MatchString(face.Facade) {
				return false
			}
		}
	}
	for _, o := range a.Objects {
		z, ok := zones[o.ZoneID]
		if !ok || (!slices.Contains(decor, o.Kind) && o.Kind != "floorTiles" && o.Kind != "stool") || !between(o.Scale, 0.1, 10) || !between(o.Rotation, -360, 360) || !(math.Hypot(o.Point.X, o.Point.Y) <= 500) {
			return false
		}
		if publish {
			polygons := z.Polygons
			if z.Whole {
				polygons = d.Host.Polygons
			}
			if !slices.ContainsFunc(polygons, func(p Polygon) bool { return p.contains(o.Point) }) {
				return false
			}
		}
	}
	return true
}

func wallEnds(ring []Point, side int) (Point, Point) {
	n := len(ring)
	l, r := side, (side+1)%n
	a, b := ring[l], ring[r]
	collinear := func(p Point) bool { return math.Abs(cross(a, b, p)) <= 1e-7*distance(a, b) }
	for range n - 2 {
		prev := (l + n - 1) % n
		if !collinear(ring[prev]) || position(a, b, ring[prev]) >= position(a, b, ring[l]) {
			break
		}
		l = prev
	}
	for range n - 2 {
		next := (r + 1) % n
		if !collinear(ring[next]) || position(a, b, ring[next]) <= position(a, b, ring[r]) {
			break
		}
		r = next
	}
	return ring[l], ring[r]
}

func wallKey(ring []Point, side int) string {
	key := func(p Point) string {
		return fmt.Sprintf("%d,%d", int(math.Floor(p.X*1000+0.5)), int(math.Floor(p.Y*1000+0.5)))
	}
	a, b := wallEnds(ring, side)
	x, y := key(a), key(b)
	return min(x, y) + ":" + max(x, y)
}

func (a *Anchor) geographic(p Point) (float64, float64) {
	const rad = math.Pi / 180
	const e2 = 0.0066943799901413165
	phi := a.Latitude * rad
	delta := 1 - e2*math.Pow(math.Sin(phi), 2)
	n := 6378137 * rad / math.Sqrt(delta)
	lon, lat := a.Longitude+p.X/(n*math.Cos(phi)), a.Latitude+p.Y/(n*(1-e2)/delta)
	if lon > 180 {
		lon -= 360
	} else if lon < -180 {
		lon += 360
	}
	return lon, lat
}

func (d *Design) entranceError(publish bool, zones map[string]Zone) string {
	var polygons []Polygon
	e := d.Entrance
	index := 0
	if e != nil {
		index = e.Polygon
	}
	switch {
	case e != nil && e.ZoneID != "":
		z, ok := zones[e.ZoneID]
		if !ok || z.Kind != "outdoor" {
			return "INVALID_ENTRANCE"
		}
		polygons = z.Polygons
	case d.Host != nil:
		polygons = d.Host.Polygons
	case e != nil:
		return "INVALID_ENTRANCE"
	default:
		for _, z := range d.Zones {
			if z.Kind == "outdoor" {
				polygons = z.Polygons
				break
			}
		}
	}
	var ring []Point
	if validIndex(index, len(polygons)) {
		ring = polygons[index].Outer
	} else if e != nil {
		return "INVALID_ENTRANCE"
	}
	if d.Footprint == nil || !slices.EqualFunc(ring, d.Footprint, func(a, b Point) bool { return distance(a, b) < 1e-8 }) {
		return "INVALID_FOOTPRINT"
	}
	if e == nil {
		if publish && d.Host != nil {
			return "ENTRANCE_REQUIRED"
		}
		if d.Side != -1 || d.Door != nil || d.Normal != nil || d.Segment != "" {
			return "INVALID_ENTRANCE"
		}
		return ""
	}
	if !validIndex(e.Side, len(ring)) || !between(e.Width, 1, 12) || !between(e.Fraction, 0, 1) ||
		e.Width != d.Width || e.Side != d.Side || e.Fraction != d.Fraction || d.Door == nil || d.Normal == nil {
		return "INVALID_ENTRANCE"
	}
	a, b := ring[e.Side], ring[(e.Side+1)%len(ring)]
	l := distance(a, b)
	start, end := wallEnds(ring, e.Side)
	margin := (e.Width/2 + 0.5) / l
	lo, hi := max(0., position(a, b, start)+margin), min(1., position(a, b, end)-margin)
	if lo > hi+epsilon {
		return "EDGE_TOO_SHORT"
	}
	t := max(0., min(hi, max(lo, e.Fraction)))
	point := Point{a.X + (b.X-a.X)*t, a.Y + (b.Y-a.Y)*t}
	normal := Point{(b.Y - a.Y) / math.Copysign(l, signedArea(ring)), (a.X - b.X) / math.Copysign(l, signedArea(ring))}
	lon, lat := d.Anchor.geographic(point)
	if math.Abs(e.Fraction-t) > 1e-8 || distance(e.Point, point) > 1e-6 || distance(e.Normal, normal) > 1e-6 ||
		distance(*d.Door, point) > 1e-6 || distance(*d.Normal, normal) > 1e-6 || distance(e.Start, a) > 1e-6 || distance(e.End, b) > 1e-6 ||
		e.Segment != wallKey(ring, e.Side) || d.Segment != e.Segment || math.Abs(e.Longitude-lon) > 1e-8 || math.Abs(e.Latitude-lat) > 1e-8 {
		return "INVALID_ENTRANCE"
	}
	e.Start, e.End, e.Point, e.Normal, e.Fraction, e.Longitude, e.Latitude = a, b, point, normal, t, lon, lat
	d.Door, d.Normal, d.Fraction = &point, &normal, t
	return ""
}
