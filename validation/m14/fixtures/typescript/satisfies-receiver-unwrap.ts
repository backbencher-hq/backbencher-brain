// Round-3 fixture (TS-A3-007) — `satisfies` is a check, not a type assertion, so a receiver
// wrapped in it is typed by its OPERAND.
//
// `(o satisfies C).run()` where `o: C` emitted `calls -> run` with `typescriptUnresolvedReceiver`
// and no owner. Unlike `as`, `satisfies` does NOT change the expression's type: `x satisfies T`
// has the type of `x`. So the wrapper must be stripped and the operand's own type derived
// (`o: C` -> owner C, evidence `param`). The `as` form keeps its cast evidence (the control).
//
// Contract: `(o satisfies C).run()` where `o: C` carries `owner: C`, `ownerEvidence: "param"`,
// no marker; `(o as C).run()` keeps `ownerEvidence: "cast"`. `(x satisfies C).run()` where `x`
// is untyped stays unresolved: `satisfies` states no type for `x`.

interface Runnable {
  run(): void;
}

function viaSatisfiesOperand(o: Runnable): void {
  (o satisfies Runnable).run();
}

function viaAsCast(o: unknown): void {
  (o as Runnable).run();
}

function viaSatisfiesUntyped(x: unknown): void {
  (x satisfies Runnable).run();
}
