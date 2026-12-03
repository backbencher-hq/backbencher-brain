package fixtures

// Shape is anything with an area.
type Shape interface {
	// Area returns the area.
	Area() float64
}

// Named has a name.
type Named interface {
	Name() string
}

// Rectangle embeds Named and implements Shape.
type Rectangle struct {
	Named
	W, H float64
}

// Area implements Shape for Rectangle.
func (r Rectangle) Area() float64 { return r.W * r.H }

// base is an embedded struct.
type base struct{ id int }

// Circle embeds base and implements Shape.
type Circle struct {
	base
	R float64
}

// Area implements Shape for Circle.
func (c Circle) Area() float64 { return 3.14 * c.R * c.R }
