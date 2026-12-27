package p;
class Base { void go() {} }
class Sub extends Base {
  void run() {
    Runnable r = new Runnable() {
      public void run() { Sub.super.go(); }
    };
  }
}
