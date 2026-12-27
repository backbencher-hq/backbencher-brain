// A-005: an argument of an anonymous-class creation is evaluated in the
// enclosing method; it is never sourced at the anonymous type.
class Sink {
    Sink(int value) {}
}

class A {
    int helper() {
        return 1;
    }

    void m() {
        Sink s = new Sink(helper()) {
        };
    }
}
