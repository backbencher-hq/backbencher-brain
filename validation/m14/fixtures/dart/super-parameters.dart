// SUPER PARAMETERS — `Child(super.x)` constructs the SUPERCLASS implicitly.
//
// Dart 2.17's super parameters forward to the superclass constructor with no call node to
// read: the parameter list names the base that is being constructed. The lane already
// publishes `instantiates Base` for the explicit `B() : super(1)` initializer, so the same
// fact in the super-parameter spelling published NO construction at all. Measured: 746
// `super_formal_parameter` nodes in ProxiCall/lib alone.
//
// The control at the bottom is the explicit spelling: it must keep its own row, and the two
// spellings must not be confused with `contains` (the parameter is not a member).
class Base {
  Base(int x);
  Base.named(int y);
}

class Child extends Base {
  Child(super.x);
}

class Explicit extends Base {
  Explicit() : super(1);
}
