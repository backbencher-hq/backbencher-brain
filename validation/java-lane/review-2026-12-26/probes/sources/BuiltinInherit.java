package p;
class B { public String toString() { return "b"; } public int hashCode() { return 1; } }
class C extends B {
  void m() {
    String s = toString();
    int h = hashCode();
  }
}
