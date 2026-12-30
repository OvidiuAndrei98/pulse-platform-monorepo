package venues

import (
	"fmt"
	"math"
	"regexp"
	"slices"
)

type Point struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}
type Design struct {
	SchemaVersion    int      `json:"schemaVersion"`
	Footprint        []Point  `json:"footprint"`
	Placement        string   `json:"placement"`
	Levels           int      `json:"levels"`
	Level            int      `json:"level"`
	Height           float64  `json:"height"`
	Side             int      `json:"side"`
	Fraction         float64  `json:"fraction"`
	Width            float64  `json:"width"`
	Style            string   `json:"style"`
	Facade           string   `json:"facade"`
	Roof             string   `json:"roof"`
	Light            string   `json:"light"`
	Material         string   `json:"material"`
	Windows          bool     `json:"windows"`
	Lights           bool     `json:"lights"`
	Intensity        float64  `json:"intensity"`
	Sign             string   `json:"sign"`
	SignSize         float64  `json:"signSize"`
	SignSide         int      `json:"signSide"`
	Decor            []string `json:"decor"`
	Confirmed        bool     `json:"confirmed"`
	Segment          string   `json:"segment"`
	Door             Point    `json:"door"`
	Normal           Point    `json:"normal"`
	GeometryRevision int      `json:"geometryRevision"`
}

var color = regexp.MustCompile("^#[a-fA-F0-9]{6}$")

func cross(a, b, c Point) float64 { return (b.X-a.X)*(c.Y-a.Y) - (b.Y-a.Y)*(c.X-a.X) }
func (d *Design) valid(publish bool) bool {
	if d == nil || d.SchemaVersion != 1 || publish && !d.Confirmed || !color.MatchString(d.Facade) || !color.MatchString(d.Light) || !color.MatchString(d.Roof) || d.Levels < 1 || d.Levels > 60 || d.Level < 0 || d.Level >= d.Levels || d.Height < 2.5 || d.Height > 8 || d.Intensity < 0 || d.Intensity > 1 || d.SignSize < 0.5 || d.SignSize > 4 || len([]rune(d.Sign)) > 32 || len(d.Decor) > 10 || len(d.Material) > 32 || len(d.Style) > 32 || !slices.Contains([]string{"whole", "ground", "upper", "top", "roof", "outdoor"}, d.Placement) {
		return false
	}
	for _, item := range d.Decor {
		if !slices.Contains([]string{"plants", "canopy", "steps", "tables", "bar", "pool", "dj", "rail"}, item) {
			return false
		}
	}
	p := d.Footprint
	n := len(p)
	if n < 3 || n > 32 || d.Side < 0 || d.Side >= n || d.SignSide < 0 || d.SignSide >= n || d.Width < 1 || d.Width > 12 {
		return false
	}
	area := 0.
	for i, a := range p {
		b := p[(i+1)%n]
		if math.Hypot(a.X, a.Y) > 150 || math.Hypot(a.X-b.X, a.Y-b.Y) < 1 {
			return false
		}
		area += a.X*b.Y - b.X*a.Y
		for j := i + 2; j < n; j++ {
			if i == 0 && j == n-1 {
				continue
			}
			u, v := p[j], p[(j+1)%n]
			if cross(a, b, u)*cross(a, b, v) <= 0 && cross(u, v, a)*cross(u, v, b) <= 0 && math.Max(math.Min(a.X, b.X), math.Min(u.X, v.X)) <= math.Min(math.Max(a.X, b.X), math.Max(u.X, v.X)) && math.Max(math.Min(a.Y, b.Y), math.Min(u.Y, v.Y)) <= math.Min(math.Max(a.Y, b.Y), math.Max(u.Y, v.Y)) {
				return false
			}
		}
	}
	if math.Abs(area) < 32 || math.Abs(area) > 30000 {
		return false
	}
	a, b := p[d.Side], p[(d.Side+1)%n]
	dx, dy := b.X-a.X, b.Y-a.Y
	length := math.Hypot(dx, dy)
	if math.Min(d.Fraction, 1-d.Fraction)*length+1e-6 < d.Width/2+0.5 {
		return false
	}
	d.Segment = fmt.Sprintf("%.4f,%.4f:%.4f,%.4f", a.X, a.Y, b.X, b.Y)
	d.Door = Point{a.X + dx*d.Fraction, a.Y + dy*d.Fraction}
	d.Normal = Point{dy / math.Copysign(length, area), -dx / math.Copysign(length, area)}
	return true
}
func (c *change) design() error {
	if c.Revision != c.designRev {
		return fault{409, "DESIGN_VERSION_CONFLICT"}
	}
	if c.Action == "restore" {
		if err := c.row("select spec from venue_designs where venue_id=$1 and version=$2 and published and location_revision=$3", c.VenueId, c.Version, c.locRev).Scan(&c.Design); err != nil {
			return err
		}
	}
	published := c.Action != "draft"
	if !c.Design.valid(published) {
		return fault{400, "INVALID_FOOTPRINT"}
	}
	c.Design.GeometryRevision = c.out.Revision
	c.out.ID = c.VenueId
	if err := c.exec(`insert into venue_designs(venue_id,version,location_revision,spec,author,published) values($1,$2,$3,$4,$5,$6)`, c.VenueId, c.out.Revision, c.locRev, c.Design, c.user, published); err != nil {
		return err
	}
	return c.update("update venues set design_revision=$2,published_version=case when $3 then $2 else published_version end where id=$1", c.VenueId, c.out.Revision, published)
}
