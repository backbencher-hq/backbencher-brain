package p;
@interface Ann {
  String value() default "x";
  int list();
}
class C {
  @Ann("v")
  void m() {}
}
