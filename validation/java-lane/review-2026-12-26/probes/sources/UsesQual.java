package p;
class UsesQual {
  void m() {
    String s = java.util.List.of("a").get(0);
    int n = p.Const.Value;
    java.lang.System.out.println("x");
  }
}
