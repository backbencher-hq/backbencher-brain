// INHERITED BARE MEMBER READS — a declared member the read pass could not see.
//
// The bare-read arm gated on `membersByOwner.get(enclosing)` — the members the
// ENCLOSING type itself declares. A read of a member its BASE or an APPLIED
// MIXIN declares published NOTHING, although the declaration is in the same
// file: `class Child extends Base { print(count); }` was silent. The right
// target is the DECLARING type — `Base.count` is one symbol, `Child.count`
// names nothing, and the bare `count` is ambiguous by construction (the same
// collision `contains` was fixed for).
//
// The walk runs over the file's own heritage (extends AND implements AND with)
// and then the project index's base graph for a cross-file base; the index's
// owner-scoped member table holds methods/getters/setters/operators but NOT
// fields (its spec's `memberNodes` is a deliberate list), so a cross-file
// inherited FIELD stays bare — the index's declared shape, not a guess.
//
// The enclosing type's OWN member keeps its existing `enclosing` spelling, and
// the 3-deep chain is read transitively.
class Base {
  int count = 0;
  int get total => count;
}

mixin Mix {
  int get mixed => 1;
}

class Child extends Base with Mix {
  int own = 0;

  void go() {
    print(count);
    print(total);
    print(mixed);
    print(own);
  }
}

class Grand extends Child {
  void go2() {
    print(total);
  }
}
