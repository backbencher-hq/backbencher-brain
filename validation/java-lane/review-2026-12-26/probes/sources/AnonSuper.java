package p;
class Base { void go() {} }
class Other {
  void go() {}
  void make() {
    Base b = new Base() {
      public void run() { super.go(); go(); }
    };
  }
}
