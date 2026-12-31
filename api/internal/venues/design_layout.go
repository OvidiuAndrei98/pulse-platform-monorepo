package venues

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"math"
	"slices"
)

//go:embed venueCatalog.json
var catalogJSON []byte

// Width, depth and occupied height in metres. The contract test compares this
// embedded copy with the app-core catalog so it cannot drift between releases.
var dimensions = func() map[string][3]float64 {
	var result map[string][3]float64
	if err := json.Unmarshal(catalogJSON, &result); err != nil {
		panic(err)
	}
	return result
}()

type Space struct {
	ID          string     `json:"id"`
	Footprint   Polygon    `json:"footprint"`
	Enclosure   string     `json:"enclosure"`
	ClearHeight float64    `json:"clearHeight"`
	Roof        string     `json:"roof"`
	Walls       []RoomWall `json:"walls"`
	Door        *RoomDoor  `json:"door,omitempty"`
}
type RoomWall struct {
	Segment string `json:"segment"`
	Finish  string `json:"finish"`
}
type RoomDoor struct {
	Segment  string  `json:"segment"`
	Fraction float64 `json:"fraction"`
	Width    float64 `json:"width"`
	Type     string  `json:"type"`
}

func (d *Design) support(z Zone) []Polygon {
	if z.Whole {
		return d.Host.Polygons
	}
	return z.Polygons
}
func orientedBox(p Point, angle, w, h float64) Polygon {
	s, c := math.Sincos(angle)
	ring := make([]Point, 0, 4)
	for _, v := range []Point{{-1, -1}, {1, -1}, {1, 1}, {-1, 1}} {
		x, y := v.X*w/2, v.Y*h/2
		ring = append(ring, Point{p.X + c*x - s*y, p.Y + s*x + c*y})
	}
	return Polygon{Outer: ring, Holes: [][]Point{}}
}
func roomKey(a, b Point) string {
	key := func(p Point) string {
		return fmt.Sprintf("%d,%d", int(math.Floor(p.X*1000+.5)), int(math.Floor(p.Y*1000+.5)))
	}
	x, y := key(a), key(b)
	return min(x, y) + ":" + max(x, y)
}
func (r Space) opening() (Polygon, bool) {
	door := r.Door
	if door == nil || !between(door.Width, .9, 4) || !slices.Contains([]string{"single", "double", "sliding"}, door.Type) {
		return Polygon{}, false
	}
	for i, a := range r.Footprint.Outer {
		b := r.Footprint.Outer[(i+1)%len(r.Footprint.Outer)]
		if roomKey(a, b) != door.Segment {
			continue
		}
		if a.X > b.X || a.X == b.X && a.Y > b.Y {
			a, b = b, a
		}
		if !(min(door.Fraction, 1-door.Fraction)*distance(a, b) >= door.Width/2+.0999) {
			return Polygon{}, false
		}
		p := Point{a.X + (b.X-a.X)*door.Fraction, a.Y + (b.Y-a.Y)*door.Fraction}
		return orientedBox(p, math.Atan2(b.Y-a.Y, b.X-a.X), door.Width, 1.6), true
	}
	return Polygon{}, false
}
func containsShape(p Polygon, support []Polygon) bool {
	return unionArea([]Polygon{p}, support) <= areaEpsilon
}
func disjoint(p Polygon, other []Polygon) bool {
	return math.Abs(p.area()-unionArea([]Polygon{p}, other)) <= areaEpsilon
}
func (d *Design) roomError(z Zone, ids map[string]bool, publish bool) string {
	shapes := []Polygon{}
	total := 0.
	for _, r := range z.Spaces {
		limit := 6.
		if z.Kind == "indoor" {
			limit = d.Host.LevelHeights[z.Level] - .1
		}
		if !geometryID.MatchString(r.ID) || ids[r.ID] || !between(r.ClearHeight, 2.4, limit) || !slices.Contains([]string{"open", "covered", "closed"}, r.Enclosure) || !slices.Contains([]string{"solid", "skylight"}, r.Roof) || !containsShape(r.Footprint, d.support(z)) || r.Walls == nil {
			return "INVALID_SPACE"
		}
		ids[r.ID] = true
		keys := map[string]bool{}
		for i, a := range r.Footprint.Outer {
			keys[roomKey(a, r.Footprint.Outer[(i+1)%len(r.Footprint.Outer)])] = true
		}
		for _, wall := range r.Walls {
			if !keys[wall.Segment] || !slices.Contains([]string{"glass", "solid", "open", "sill"}, wall.Finish) {
				return "INVALID_SPACE"
			}
			delete(keys, wall.Segment)
		}
		shapes = append(shapes, r.Footprint)
		total += r.Footprint.area()
		if r.Door == nil {
			if publish && r.Enclosure == "closed" {
				return "ROOM_ACCESS"
			}
			continue
		}
		gap, ok := r.opening()
		if !ok || !containsShape(gap, d.support(z)) {
			return "ROOM_ACCESS"
		}
		for _, other := range z.Spaces {
			if other.ID != r.ID && other.Enclosure == "closed" && !disjoint(gap, []Polygon{other.Footprint}) {
				return "ROOM_ACCESS"
			}
		}
	}
	if len(shapes) > 1 && !(math.Abs(total-unionArea(shapes, nil)) <= areaEpsilon) {
		return "SPACE_OVERLAP"
	}
	return ""
}
func (d *Design) directEntry() bool {
	e := d.Entrance
	if e == nil || e.ZoneID != "" || d.Host == nil {
		return true
	}
	margin := e.Width / 2 / distance(e.Start, e.End)
	span := func(p Polygon, neighbor bool) bool {
		for i, a := range p.Outer {
			b := p.Outer[(i+1)%len(p.Outer)]
			if max(math.Abs(cross(e.Start, e.End, a)), math.Abs(cross(e.Start, e.End, b))) > distance(e.Start, e.End)*.001 {
				continue
			}
			x, y := position(e.Start, e.End, a), position(e.Start, e.End, b)
			if neighbor && min(x, y) < e.Fraction+margin && max(x, y) > e.Fraction-margin {
				return true
			}
			if !neighbor && min(x, y) <= e.Fraction-margin+epsilon && max(x, y) >= e.Fraction+margin-epsilon {
				return true
			}
		}
		return false
	}
	for i, p := range d.Host.Polygons {
		if i != e.Polygon && span(p, true) {
			return false
		}
	}
	if d.Appearance != nil && d.Appearance.Shared != nil && *d.Appearance.Shared {
		return true
	}
	ground := false
	for _, z := range d.Zones {
		if z.Kind != "indoor" || z.Level != 0 {
			continue
		}
		ground = true
		for _, p := range d.support(z) {
			if span(p, false) {
				return true
			}
		}
	}
	return !ground
}
func (d *Design) layoutError(zones map[string]Zone, publish bool) string {
	if d.SchemaVersion == 3 {
		if d.Appearance == nil || d.Appearance.Objects == nil {
			return "INVALID_OBJECT"
		}
		if publish && !d.directEntry() {
			return "ENTRY_OUTSIDE"
		}
	}
	ids := map[string]bool{}
	for _, z := range d.Zones {
		if code := d.roomError(z, ids, publish); code != "" {
			return code
		}
	}
	if d.Appearance == nil || d.SchemaVersion != 3 && !publish {
		return ""
	}
	objects := d.Appearance.Objects
	boxes := make([]Polygon, len(objects))
	for i, o := range objects {
		z := zones[o.ZoneID]
		size, ok := dimensions[o.Kind]
		if !ok || !between(o.Scale, .4, 2) || o.Kind == "bar" && o.Scale < .7 || o.GroupID != "" && !geometryID.MatchString(o.GroupID) ||
			!slices.Contains([]string{"", "wood", "stone", "brass"}, o.Finish) || o.Bar != "" && (o.Kind != "bar" || !slices.Contains([]string{"island", "oval", "straight", "u"}, o.Bar)) ||
			o.Stools != nil && (o.Kind != "bar" || !validIndex(*o.Stools, 11)) {
			return "INVALID_OBJECT"
		}
		angle := o.Rotation * math.Pi / 180
		if d.SchemaVersion == 3 {
			if !geometryID.MatchString(o.ID) || ids[o.ID] {
				return "INVALID_OBJECT"
			}
			ids[o.ID] = true
		} else {
			for _, p := range d.support(z) {
				if p.contains(o.Point) {
					a, b := p.Outer[0], p.Outer[1]
					angle += math.Atan2(b.Y-a.Y, b.X-a.X)
					break
				}
			}
		}
		box := orientedBox(o.Point, angle, size[0]*o.Scale, size[1]*o.Scale)
		boxes[i] = box
		if !containsShape(box, d.support(z)) {
			return "OBJECT_OUTSIDE"
		}
		if z.Kind == "indoor" && (size[2]*o.Scale > d.Host.LevelHeights[z.Level] || slices.Contains([]string{"pool", "palms", "pergola"}, o.Kind)) {
			return "OBJECT_HEIGHT"
		}
		for _, r := range z.Spaces {
			if r.Enclosure == "open" {
				continue
			}
			if gap, ok := r.opening(); ok && r.Enclosure == "closed" && !disjoint(box, []Polygon{gap}) {
				return "BLOCKED_DOOR"
			}
			if !disjoint(box, []Polygon{r.Footprint}) {
				if !containsShape(box, []Polygon{r.Footprint}) {
					return "OBJECT_WALL"
				}
				if size[2]*o.Scale > r.ClearHeight || o.Kind == "pergola" || o.Kind == "pool" {
					return "OBJECT_HEIGHT"
				}
			}
		}
		for j, other := range objects[:i] {
			v := zones[other.ZoneID]
			if v.Kind != z.Kind || v.Level != z.Level {
				continue
			}
			m := dimensions[other.Kind]
			if distance(o.Point, other.Point) > (math.Hypot(size[0], size[1])*o.Scale+math.Hypot(m[0], m[1])*other.Scale)/2 {
				continue
			}
			if !disjoint(box, []Polygon{boxes[j]}) {
				return "OBJECT_COLLISION"
			}
		}
	}
	return ""
}
