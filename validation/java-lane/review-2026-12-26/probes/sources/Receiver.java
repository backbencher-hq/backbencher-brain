package p;
class Helper {
  static void help() {}
  void inst() {}
}
class Outer {
  static class Inner {
    void innerCall() {}
  }
  static void s() {}
  void m() {
    new Inner().innerCall();
    s();
    Helper h = new Helper();
    h.inst();
  }
}
