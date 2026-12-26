// A-001: super.m() inside an anonymous class body names the anonymous type's
// own superclass (Base), never the enclosing named class's parent (OuterSuper).
class Base {
    void go() {}
}

class OuterSuper {
    void go() {}
}

class Other extends OuterSuper {
    void make() {
        Base b = new Base() {
            public void run() {
                super.go();
            }
        };
    }
}
