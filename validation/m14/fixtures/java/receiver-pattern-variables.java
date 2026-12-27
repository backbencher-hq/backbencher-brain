// A-006: pattern variables (instanceof and switch type patterns) are typed by
// their declared pattern type.
class Box {
    void act() {}
}

class B {
    void act() {}
}

class Use {
    void work(Object o) {
        if (o instanceof Box b) {
            b.act();
        }
    }

    void sw(Object o) {
        switch (o) {
            case B b -> b.act();
            default -> { }
        }
    }
}
