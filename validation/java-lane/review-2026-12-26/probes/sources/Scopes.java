package p;
class Foo { void act() {} }
class Scopes {
  void m(int n) {
    switch (n) {
      case 1 -> { Foo a = new Foo(); a.act(); }
      case 2 -> { Foo b = new Foo(); b.act(); }
      default -> { }
    }
    try (Foo c = new Foo()) { c.act(); }
    catch (Exception e) { }
  }
}
