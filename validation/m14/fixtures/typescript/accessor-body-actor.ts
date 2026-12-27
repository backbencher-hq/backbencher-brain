// Round-2 fixture (TS-A2-004) — a get/set accessor's body is the ACCESSOR's, not the class's.
//
// `extractMethod` classifies a `get x` / `set x` method_definition as a Property symbol (the family
// contract: accessors are properties), but `resolveRelationshipSymbol` went down the METHOD branch,
// looked for a Method-kind symbol named `size`, found none, and fell back to the enclosing class —
// so `class Temp { get celsius() { return this.toF(this._c) } }` published `calls Temp -> toF`
// where the accessor symbol `celsius` exists at the getter's own position. The object-literal form
// fell all the way to `(file)` (`calls (file)->compute`) for the same reason.
//
// Contract:
//   - a call / read inside a getter or setter body is sourced from the ACCESSOR symbol
//     (`celsius -> toF`, `size -> compute`), never from the class and never from `(file)`;
//   - the accessor pair is still ONE property symbol (the existing accessor-pair contract).
//
// The forbid rows pin the pre-fix sources (the class and the module sentinel).

class Temp {
  private _c: number = 0;

  get celsius(): number {
    return this.toF(this._c);
  }

  set celsius(v: number) {
    this._c = this.fromF(v);
  }

  private toF(c: number): number {
    return c * 1.8 + 32;
  }

  private fromF(f: number): number {
    return (f - 32) / 1.8;
  }
}

const view = {
  get size(): number {
    return this.measure();
  },
  measure(): number {
    return 1;
  },
};
