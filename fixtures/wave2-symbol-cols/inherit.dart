/// Anything with an area.
abstract class Shape {
  /// Compute the area.
  double area();
}

/// Has a display name.
abstract class Named {
  /// The name to show.
  String get name;
}

/// A drawable mixin.
mixin Drawable on Shape {
  /// Draw the shape.
  void draw() {}
}

/// A rectangle implementing Shape.
class Rect extends Shape implements Named {
  @override
  final double w;
  @override
  final double h;
  Rect(this.w, this.h);

  @override
  double area() => w * h;

  @override
  String get name => "rect";
}

/// A square reusing Rect and applying Drawable.
class Square = Rect with Drawable;
