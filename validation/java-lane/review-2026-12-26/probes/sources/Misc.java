package p;
import java.util.function.Function;
class Misc {
  static <T> T id(T t) { return t; }
  void m() {
    Function<String, String> f = (String s) -> s.trim();
    Function<String, String> g = s -> s.trim();
    String[] arr = {"a"};
    String x = f.apply("y");
    String y = id("z");
    java.util.List<String> l = java.util.List.of("a", "b");
    java.util.Map<String, Integer> mm = new java.util.HashMap<>();
    for (String s : arr) { s.length(); }
    boolean b = x != null && y != null ? true : false;
  }
}
