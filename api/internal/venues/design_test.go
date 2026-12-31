package venues

import (
	"encoding/json"
	"math"
	"os"
	"reflect"
	"slices"
	"testing"
)

func designFixture(t *testing.T) Design {
	t.Helper()
	data, err := os.ReadFile("testdata/venue_v2.json")
	if err != nil {
		t.Fatal(err)
	}
	var d Design
	if err = json.Unmarshal(data, &d); err != nil {
		t.Fatal(err)
	}
	return d
}

func TestDesignContract(t *testing.T) {
	d := designFixture(t)
	if code := d.geometryError(true); code != "" {
		t.Fatal(code)
	}
	if !reflect.DeepEqual(d, designFixture(t)) {
		t.Fatal("server changed canonical geometry")
	}
	for _, tc := range []struct {
		name, code string
		change     func(*Design)
	}{
		{"forged door", "INVALID_ENTRANCE", func(d *Design) { d.Entrance.Point.X += .01 }},
		{"forged normal", "INVALID_ENTRANCE", func(d *Design) { d.Normal.Y = 1 }},
		{"forged coordinates", "INVALID_ENTRANCE", func(d *Design) { d.Entrance.Latitude += .000001 }},
		{"unknown wall", "INVALID_ENTRANCE", func(d *Design) { d.Entrance.Side = 500 }},
		{"no side", "INVALID_ENTRANCE", func(d *Design) { d.Side = -1 }},
		{"narrow wall", "INVALID_ENTRANCE", func(d *Design) { d.Entrance.Width = 13; d.Width = 13 }},
		{"unconfirmed", "CONFIRM_GEOMETRY", func(d *Design) { d.Host.Confirmed = false }},
		{"invalid frame", "INVALID_APPEARANCE", func(d *Design) { d.Appearance.WindowCount = new(101) }},
		{"coordinate cap", "INVALID_HOST", func(d *Design) { d.Host.Polygons[0].Outer[0].X = 501 }},
		{"zero length", "INVALID_HOST", func(d *Design) { d.Host.Polygons[0].Outer[3] = d.Footprint[0] }},
		{"non-finite", "INVALID_HOST", func(d *Design) { d.Host.LevelHeights[1] = math.Inf(1) }},
		{"invalid material", "INVALID_APPEARANCE", func(d *Design) { d.Facade = "bad" }},
		{"level above roof", "INVALID_ZONE", func(d *Design) { d.Zones[0].Level = 3 }},
		{"invalid object", "INVALID_APPEARANCE", func(d *Design) {
			d.Appearance.Objects = []Decoration{{Kind: "bar", ZoneID: "P", Point: Point{22, 10}, Scale: 1}}
		}},
		{"duplicate zone", "INVALID_ZONE", func(d *Design) { d.Zones = append(d.Zones, d.Zones[0]) }},
		{"overlapping host", "INVALID_HOST", func(d *Design) { d.Host.Polygons = append(d.Host.Polygons, d.Host.Polygons[0]) }},
		{"hole on boundary", "INVALID_HOST", func(d *Design) { d.Host.Polygons[0].Holes = [][]Point{d.Zones[0].Polygons[0].Outer} }},
		{"too many points", "DESIGN_TOO_COMPLEX", func(d *Design) { d.Zones[0].Polygons[0].Outer = make([]Point, 769) }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			d := designFixture(t)
			tc.change(&d)
			if got := d.geometryError(true); got != tc.code {
				t.Fatalf("got %q want %q", got, tc.code)
			}
		})
	}
	d.Entrance, d.Door, d.Normal, d.Side, d.Segment = nil, nil, nil, -1, ""
	if d.geometryError(false) != "" || d.geometryError(true) != "ENTRANCE_REQUIRED" {
		t.Fatal("unfinished entrance must remain recoverable")
	}
}

type fixtureRing [][2]float64

func (coordinates fixtureRing) points() []Point {
	points := make([]Point, len(coordinates))
	for i, p := range coordinates {
		points[i] = Point{p[0], p[1]}
	}
	return points
}

func TestGeometryExamples(t *testing.T) {
	data, err := os.ReadFile("testdata/venue_geometry.json")
	if err != nil {
		t.Fatal(err)
	}
	var examples struct {
		Cases []struct {
			ID                      string
			Zone, Holes, Components []fixtureRing
			Outer                   fixtureRing
			WholeLevel              bool
			Level                   any
			Pin                     [2]float64
			Expected                struct {
				Valid                    *bool
				Reason                   string
				Area, UnionArea, Percent float64
			}
		}
	}
	if err = json.Unmarshal(data, &examples); err != nil {
		t.Fatal(err)
	}
	for _, item := range examples.Cases {
		if item.Expected.Valid == nil && item.ID != "G18" && item.ID != "G19" {
			continue
		}
		t.Run(item.ID, func(t *testing.T) {
			d := designFixture(t)
			host := &d.Host.Polygons[0]
			if item.Outer != nil {
				host.Outer = item.Outer.points()
				d.Footprint = host.Outer
			}
			for _, h := range item.Holes {
				host.Holes = append(host.Holes, h.points())
			}
			pin := Point{item.Pin[0], item.Pin[1]}
			if item.ID == "G18" {
				left, right := Polygon{item.Components[0].points(), [][]Point{}}, Polygon{item.Components[1].points(), [][]Point{}}
				if left.contains(pin) || !right.contains(pin) || right.area() != 100 || unionArea([]Polygon{left, right}, nil) != 580 {
					t.Fatal("component join")
				}
				return
			}
			if item.ID == "G19" {
				if host.contains(pin) {
					t.Fatal("courtyard counted")
				}
				return
			}
			z := &d.Zones[0]
			z.Whole = item.WholeLevel
			z.Polygons = []Polygon{}
			for _, ring := range item.Zone {
				z.Polygons = append(z.Polygons, Polygon{ring.points(), [][]Point{}})
			}
			switch item.Level {
			case "roof":
				z.Level, z.Kind = 3, "roof"
			case "outdoor":
				z.Kind = "outdoor"
				d.Host = nil
				d.Footprint = z.Polygons[0].Outer
				d.Entrance, d.Normal, d.Door, d.Segment, d.Side = nil, nil, nil, "", -1
				d.Appearance = nil
			default:
				z.Level = int(item.Level.(float64))
			}
			code := d.geometryError(true)
			if !*item.Expected.Valid {
				expected := "ZONE_OUTSIDE_HOST"
				if item.Expected.Reason == "self-intersection" {
					expected = "INVALID_ZONE"
				}
				if code != expected {
					t.Fatalf("got %q want %q", code, expected)
				}
				return
			}
			if code != "" {
				t.Fatal(code)
			}
			occupied := z.Polygons
			if z.Whole {
				occupied = d.Host.Polygons
			}
			got := unionArea(occupied, nil)
			if math.Abs(got-max(item.Expected.Area, item.Expected.UnionArea)) > areaEpsilon {
				t.Fatalf("area %.4f", got)
			}
			if d.Host != nil && math.Abs(got/host.area()*100-item.Expected.Percent) > areaEpsilon {
				t.Fatal("wrong occupancy percentage")
			}
		})
	}
}

func TestContinuousEntrance(t *testing.T) {
	for _, x := range []float64{2.24, 14} {
		full := []Point{{0, 0}, {28, 0}, {28, 20}, {0, 20}}
		split := []Point{{0, 0}, {14, 0}, {28, 0}, {28, 20}, {0, 20}}
		reverse := slices.Clone(full)
		slices.Reverse(reverse)
		for i, ring := range [][]Point{full, split, reverse} {
			d := designFixture(t)
			d.Footprint, d.Host.Polygons[0].Outer = ring, ring
			d.Appearance = nil
			side := []int{0, 0, 2}[i]
			fraction := []float64{x / 28, x / 14, 1 - x/28}[i]
			d.Segment, d.Fraction, d.Side = wallKey(full, 0), fraction, side
			e := d.Entrance
			e.Segment, e.Fraction, e.Side = d.Segment, fraction, side
			e.Start, e.End = ring[side], ring[side+1]
			e.Point.X, d.Door.X = x, x
			e.Longitude, e.Latitude = d.Anchor.geographic(e.Point)
			if err := d.geometryError(true); err != "" || math.Abs(e.Point.X-x) > .01 {
				t.Fatalf("side %d x %.2f got %s", side, x, err)
			}
			if i == 1 && x == 2.24 {
				e.Fraction, d.Fraction = .08, .08
				if d.geometryError(true) != "INVALID_ENTRANCE" {
					t.Fatal("accepted inconsistent split")
				}
			}
		}
	}
}
