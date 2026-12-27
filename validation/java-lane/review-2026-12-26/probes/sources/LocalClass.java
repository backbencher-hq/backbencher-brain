package p;
class Host {
  void m() {
    class Local { void f() {} }
    new Local().f();
  }
}
record Rec(int a, String... rest) {
  Rec { }
  Rec(int a) { this(a, "x"); }
  static Rec of(int a) { return new Rec(a); }
}
