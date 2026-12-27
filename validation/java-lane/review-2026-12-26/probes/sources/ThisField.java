package p;
class Outer {
  Foo x;
  class Inner {
    Bar x;
    void m() { this.x.act(); }
  }
}
class Foo { void act() {} }
class Bar { void act() {} }
