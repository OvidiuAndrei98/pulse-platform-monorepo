package venues

import (
	"math"
	"slices"
)

// These limits and the slab method match app-core/maps/venuePolygons.ts.
const (
	maxGeometryPoints = 768
	areaEpsilon       = 1e-5
	epsilon           = 1e-9
)

type Polygon struct {
	Outer []Point   `json:"outer"`
	Holes [][]Point `json:"holes"`
}

func signedArea(p []Point) float64 {
	area := 0.
	for i, a := range p {
		b := p[(i+1)%len(p)]
		area += a.X*b.Y - b.X*a.Y
	}
	return area / 2
}

func (p Polygon) area() float64 {
	result := math.Abs(signedArea(p.Outer))
	for _, h := range p.Holes {
		result -= math.Abs(signedArea(h))
	}
	return result
}

func distance(a, b Point) float64 { return math.Hypot(a.X-b.X, a.Y-b.Y) }
func position(a, b, p Point) float64 {
	x, y := b.X-a.X, b.Y-a.Y
	return ((p.X-a.X)*x + (p.Y-a.Y)*y) / (x*x + y*y)
}

func turn(a, b, p Point) float64 {
	v := cross(a, b, p)
	if math.Abs(v) < epsilon {
		return 0
	}
	return math.Copysign(1, v)
}

func intersects(a, b, c, d Point) bool {
	return max(min(a.X, b.X), min(c.X, d.X)) <= min(max(a.X, b.X), max(c.X, d.X))+epsilon &&
		max(min(a.Y, b.Y), min(c.Y, d.Y)) <= min(max(a.Y, b.Y), max(c.Y, d.Y))+epsilon &&
		turn(a, b, c)*turn(a, b, d) <= 0 && turn(c, d, a)*turn(c, d, b) <= 0
}

func pointLocation(ring []Point, p Point) int {
	in := false
	for i, a := range ring {
		b := ring[(i+1)%len(ring)]
		if intersects(a, b, p, p) {
			return 0
		}
		if (a.Y > p.Y) != (b.Y > p.Y) && a.X+(b.X-a.X)*(p.Y-a.Y)/(b.Y-a.Y) > p.X {
			in = !in
		}
	}
	if in {
		return 1
	}
	return -1
}

func (p Polygon) contains(point Point) bool {
	if pointLocation(p.Outer, point) != 1 {
		return false
	}
	for _, h := range p.Holes {
		if pointLocation(h, point) >= 0 {
			return false
		}
	}
	return true
}

func validRing(ring []Point, minimum float64) bool {
	n := len(ring)
	if n < 3 || n > 256 || math.Abs(signedArea(ring)) < minimum {
		return false
	}
	for i, a := range ring {
		b, c := ring[(i+1)%n], ring[(i+2)%n]
		if !(math.Hypot(a.X, a.Y) <= 500) || distance(a, b) < 0.02 || math.Abs(cross(a, b, c)) < epsilon && position(a, b, c) < 1 {
			return false
		}
		for j := i + 2; j < n; j++ {
			if (i != 0 || j != n-1) && intersects(a, b, ring[j], ring[(j+1)%n]) {
				return false
			}
		}
	}
	return true
}

func ringsTouch(a, b []Point) bool {
	for i, p := range a {
		for j, q := range b {
			if intersects(p, a[(i+1)%len(a)], q, b[(j+1)%len(b)]) {
				return true
			}
		}
	}
	return false
}

func (p Polygon) valid() bool {
	if !validRing(p.Outer, 1) || p.Holes == nil || len(p.Holes) > 32 {
		return false
	}
	for i, h := range p.Holes {
		if !validRing(h, 0.04) || pointLocation(p.Outer, h[0]) != 1 || ringsTouch(p.Outer, h) {
			return false
		}
		for _, other := range p.Holes[:i] {
			if ringsTouch(other, h) || pointLocation(other, h[0]) >= 0 || pointLocation(h, other[0]) >= 0 {
				return false
			}
		}
	}
	return p.area() >= 1
}

type edge struct {
	a, b Point
	id   int
}

type crossing struct {
	y  float64
	id int
}

// Split only at vertices and proper edge crossings. In each open slab the
// length of the vertical cross section is linear. Midpoint integration gives
// the union area minus the excluded union, independent of ring direction.
func unionArea(polygons, subtract []Polygon) float64 {
	all := slices.Concat(polygons, subtract)
	cuts := make(map[float64]struct{})
	var edges []edge
	total := 0
	for id, p := range all {
		for _, ring := range append([][]Point{p.Outer}, p.Holes...) {
			total += len(ring)
			if total > maxGeometryPoints {
				return math.NaN()
			}
			for i, a := range ring {
				b := ring[(i+1)%len(ring)]
				cuts[a.X] = struct{}{}
				if a.X == b.X {
					continue
				}
				for _, e := range edges {
					if e.id == id {
						continue
					}
					c, d := cross(a, b, e.a), cross(a, b, e.b)
					if c*d < 0 && cross(e.a, e.b, a)*cross(e.a, e.b, b) < 0 {
						cuts[e.a.X+(e.b.X-e.a.X)*(c/(c-d))] = struct{}{}
						if len(cuts) > 2048 {
							return math.NaN()
						}
					}
				}
				edges = append(edges, edge{a, b, id})
			}
		}
	}
	xs := make([]float64, 0, len(cuts))
	for x := range cuts {
		xs = append(xs, x)
	}
	slices.Sort(xs)
	inside := make([]bool, len(all))
	hits := make([]crossing, 0, len(edges))
	area := 0.
	for i := 1; i < len(xs); i++ {
		l, r := xs[i-1], xs[i]
		if r-l < epsilon {
			continue
		}
		x := (l + r) / 2
		hits = hits[:0]
		for _, e := range edges {
			a, b := e.a, e.b
			if (a.X < x) != (b.X < x) {
				hits = append(hits, crossing{a.Y + (b.Y-a.Y)*((x-a.X)/(b.X-a.X)), e.id})
			}
		}
		slices.SortFunc(hits, func(a, b crossing) int {
			if a.y < b.y {
				return -1
			}
			if a.y > b.y {
				return 1
			}
			return 0
		})
		include, exclude := 0, 0
		last := 0.
		for _, hit := range hits {
			if include > 0 && exclude == 0 {
				area += (r - l) * (hit.y - last)
			}
			last = hit.y
			inside[hit.id] = !inside[hit.id]
			delta := -1
			if inside[hit.id] {
				delta = 1
			}
			if hit.id < len(polygons) {
				include += delta
			} else {
				exclude += delta
			}
		}
	}
	return area
}
