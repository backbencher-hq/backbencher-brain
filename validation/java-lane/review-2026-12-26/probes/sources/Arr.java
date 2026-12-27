package p;
class Foo {}
class Arr {
  void m() {
    Foo[] a = new Foo[2];
    Object o = "x" + helper();
    int[] p = {1};
  }
  String helper() { return ""; }
}
