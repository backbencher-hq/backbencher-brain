// A-009/A-010: Outer.this emits no `uses -> this`; package-qualified chains
// keep the resolved type leaf and drop package segments.
class Outer {
    void m() {}

    void run() {
        Object o = new Object() {
            void z() {
                Outer.this.m();
            }
        };
    }

    void platform() {
        java.util.List<String> xs = java.util.List.of("a");
    }
}
