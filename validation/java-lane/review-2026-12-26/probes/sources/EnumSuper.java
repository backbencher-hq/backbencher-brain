package p;
interface I { void x(); }
enum E implements I {
  A { public void x() { super.toString(); } };
  public void x() {}
}
