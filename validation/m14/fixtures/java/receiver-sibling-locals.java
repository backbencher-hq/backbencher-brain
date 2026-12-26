// A-011: same-named locals in sibling blocks each keep their own declared type.
class Foo {
    void act() {}
}

class Bar {
    void act() {}
}

class Use {
    void m() {
        {
            Foo a = new Foo();
            a.act();
        }
        {
            Bar a = new Bar();
            a.act();
        }
    }
}
