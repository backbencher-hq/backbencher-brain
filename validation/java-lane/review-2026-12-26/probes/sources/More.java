package p;
import java.util.List;
import java.util.ArrayList;
class More {
  void m(List<String> l) {
    List<String> c = new ArrayList<>();
    c.get(0).length();
    Object o = new Object() {
      void z() { More.this.m(null); }
    };
    int[] xs = {1,2};
    xs[0] = 3;
    Runnable r = () -> { More.this.helper(); };
    this.helper();
  }
  void helper() {}
  More() { super(); }
}
