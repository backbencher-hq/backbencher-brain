// EXTENSION/MIXIN `this` IS THE ON TYPE.
//
// `extension X on A { void go() { this.run(); print(this.size); } }` — `this` inside an
// extension is an A, so the members are A's. The extension's published owner is X, and
// `qualifiedTarget("X", …)` correctly finds no declaration on X: the receiver resolution
// walked only heritage bases, and the `on` clause is a `references` row (a bound, not
// inheritance). The result was a bare `run`/`size` although A is named in the clause.
//
// The same shape applies to a MIXIN's `on` clause (`mixin M on Api`), and to an UNNAMED
// extension, whose published name is the synthesized `unnamed_extension_<OnType>`.
class A {
  int size = 0;
  void run() {}
}

extension X on A {
  void go() {
    this.run();
    print(this.size);
  }
}

extension on A {
  void goUnnamed() {
    this.run();
  }
}

class Api {
  int total = 0;
  void load() {}
}

mixin M on Api {
  void goMixin() {
    this.load();
    print(this.total);
  }
}
