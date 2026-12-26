package p;
interface I { void a(); }
class Base { void x() {} }
class Outer {
  static class Inner extends Base implements I { public void a() {} }
  static class Other extends Base implements I { public void a() {} }
}
enum E implements I { A; public void a() {} }
