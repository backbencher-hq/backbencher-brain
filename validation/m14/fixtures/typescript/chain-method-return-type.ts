// Round-3 fixture (TS-A3-004) — a one-hop METHOD CHAIN is typed by the inner method's return
// annotation, the same proof C5/C11 already uses for a free factory.
//
// `class Chain { b(): Chain { return this } c(){} m(){ this.b().c() } }` emitted the outer call
// `c` with `typescriptUnresolvedReceiver` and NO owner, although the class declares `b(): Chain`
// AND `c` in the same file — the outer call's receiver is the inner method's annotated return
// type. `a.b().c()` on a typed parameter and the cross-class variant `b(): Other` were the same
// gap. (The free-function shape `makeWidget().run()` was already typed with `factory` evidence.)
//
// Contract: the outer call of `this.b().c()` / `a.b().c()` carries `owner: Chain`, `ownerEvidence:
// "factory"`, and NO unresolved marker; a method whose return annotation is absent keeps the
// unresolved marker (the proof bound).

class Chain {
  b(): Chain {
    return this;
  }

  c(): number {
    return 1;
  }

  m(): number {
    return this.b().c();
  }
}

function viaParam(a: Chain): number {
  return a.b().c();
}

class Other {
  c(): number {
    return 2;
  }
}

class Producer {
  make(): Other {
    return new Other();
  }

  viaOther(): number {
    return this.make().c();
  }
}

class Unannotated {
  b() {
    return this;
  }

  c(): number {
    return 3;
  }

  m(): number {
    return this.b().c();
  }
}
