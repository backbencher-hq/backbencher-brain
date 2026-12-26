package p;
class Outer {
  static class Helper { void help() {} }
  void m() {
    Outer.Helper h = new Outer.Helper();
    h.help();
    Super s = null;
  }
}
class Base { void go() {} }
class Super extends Base {
  void run() {
    Runnable r = new Runnable() {
      public void run() { go(); }
    };
    super.go();
  }
}
