package p;
class Patterns {
  boolean test(Object o) {
    if (o instanceof Widget w) { return true; }
    return o instanceof String s;
  }
}
class Widget {}
