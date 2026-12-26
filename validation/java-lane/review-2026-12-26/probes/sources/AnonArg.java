package p;
class A {
  void helper() {}
  void m() {
    Object o = new java.util.ArrayList<String>(java.util.List.of(helper())) { };
    Runnable r = new Runnable() {
      public void run() { helper(); }
    };
  }
}
