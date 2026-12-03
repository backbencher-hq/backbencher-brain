package fixtures;

/** A shape with an area. */
public abstract class Shape {
    /** Compute this shape's area. */
    public abstract double area();

    /** A short label. */
    public String label() { return "shape"; }
}

/** A rectangle extending Shape. */
public class Rectangle extends Shape implements Comparable<Rectangle> {
    private final double w;
    private final double h;

    public Rectangle(double w, double h) { this.w = w; this.h = h; }

    /** Rectangle area. */
    @Override
    public double area() { return w * h; }

    @Override
    public int compareTo(Rectangle o) { return Double.compare(area(), o.area()); }
}
