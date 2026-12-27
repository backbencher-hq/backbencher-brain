package p;
class Foo { void act() {} }
class Bar { void act() {} }
class Outer {
  Foo x;
  void m() {
    Bar x = new Bar();
    x.act();
  }
}
