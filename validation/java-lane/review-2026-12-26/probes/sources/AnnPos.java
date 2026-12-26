package p;
class AnnPos {
  @Deprecated
  void m() {
    @SuppressWarnings("unchecked") int x = 1;
    java.util.List<String> l = (java.util.List<String>) null;
    java.util.function.Function<String, String> f = (@SuppressWarnings("x") String s) -> s;
  }
}
