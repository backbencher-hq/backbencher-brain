// fixture: java/pattern-binder-not-bare-read
// A pattern binder (`o instanceof String y`, `case Integer x ->`) is a declaration, not a
// member read, even when a field of the same name exists.
package patterns;

class Binder {
  int x;
  int y;

  void p(Object o) {
    if (o instanceof String y) { System.out.println(y); }
  }

  void q(Object o) {
    switch (o) {
      case Integer x -> System.out.println(x);
      default -> { }
    }
  }
}
