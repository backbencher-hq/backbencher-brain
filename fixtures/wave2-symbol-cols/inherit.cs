namespace Fixtures;

/// <summary>Anything with an area.</summary>
public interface IShape {
    /// <summary>Compute the area.</summary>
    double Area();
}

/// <summary>A rectangle implementing IShape.</summary>
public class Rect : IShape {
    public double W { get; set; }
    public double H { get; set; }

    /// <summary>Rectangle area.</summary>
    public double Area() => W * H;
}
