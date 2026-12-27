package p;
class Base { void go() {} }
class OuterSuper { void go() {} }
class Other extends OuterSuper {
  void make() {
    Base b = new Base() {
      public void run() { super.go(); }
    };
  }
}
