package p;
class A {
  void helper() {}
  void run() {
    Runnable r = new Runnable() {
      void helper() {}
      public void run() { helper(); }
    };
  }
}
