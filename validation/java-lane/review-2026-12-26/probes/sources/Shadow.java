package p;
class Foo { void act() {} }
class Bar { void act() {} }
class Outer {
  Foo x;
  class Inner {
    Bar x;
    void m() { this.x.act(); }
  }
  void n() { this.x.act(); }
}
