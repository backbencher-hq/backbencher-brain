// Round-3 fixture (TS-A3-006) — a subclass GET/SET accessor overrides the base class's accessor
// even without the optional `override` keyword.
//
// `class B { get x(){ return 1 } } class C extends B { get x(){ return 2 } }` emitted NO
// `overrides` edge: the class-side member set admitted only Method-kind symbols, while an accessor
// is a Property symbol (isAccessor) per the family contract. The override oracle's member set
// already derives accessors as overridable methods (J10), and the `override`-keyword arm fired
// only when the keyword was written — though the keyword is optional in TypeScript. A class FIELD
// stays out (the oracle excludes it and the lockstep rule forbids field pairing by name).
//
// Contract: `C.x -> B.x` and `C.y -> B.y` are emitted structurally for accessor overrides (with
// and without `override`); a plain field re-declaration and a non-base member emit nothing.

class Base {
  get x(): number {
    return 1;
  }

  set y(v: number) {
    void v;
  }

  plainField = 1;

  baseOnly(): number {
    return 0;
  }
}

class Sub extends Base {
  get x(): number {
    return 2;
  }

  set y(v: number) {
    void v;
  }

  plainField = 2;

  other(): number {
    return 3;
  }
}
