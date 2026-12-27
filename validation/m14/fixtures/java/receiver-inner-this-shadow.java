// A-003: this.x resolves against the innermost enclosing type: Inner.x of type
// Bar shadows Outer.x of type Foo.
class Foo {
    void act() {}
}

class Bar {
    void act() {}
}

class Outer {
    Foo x;

    class Inner {
        Bar x;

        void m() {
            this.x.act();
        }
    }
}
