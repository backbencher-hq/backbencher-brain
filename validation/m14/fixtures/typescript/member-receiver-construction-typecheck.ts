// Round-5 fixture (TS-A5-001) — a MEMBER-EXPRESSION constructor / instanceof type is a RECEIVER
// reference, not a bare name. TS parity with the JS lane's JA-065/JA-066.
//
// `new ns.Thing()` and `v instanceof ns.Thing` target the LEAF (`Thing`) by the TSD3 leaf-identity
// contract, but the leaf alone cannot identify WHICH `Thing` is meant: publishing it with no
// receiver evidence lets the store's name pass bind it to an unrelated same-named local. The
// JavaScript twin was fixed for exactly this (JA-065: `new ns.Thing()`; JA-066: `v instanceof
// ns.Thing`) — it stamps `metadata.calleeExpression` + the unresolved-receiver evidence
// (`javascriptUnresolvedReceiver` + `bindReason`), the store's owner withdrawal NULLs the
// name-pass guess, and binding-resolution re-attaches only an IMPORT-proven receiver. The TS
// analyzer emitted `instantiates f -> Thing` with NO receiver evidence, and
// `v instanceof ns.Thing` emitted NOTHING AT ALL (the declared-type walk only handles type nodes,
// and a member_expression is not one).
//
// Contract:
//   - `new ns.Thing()` carries `calleeExpression`, `typescriptUnresolvedReceiver` and
//     `bindReason: "receiver-type-unknown"`;
//   - `v instanceof ns.Thing` emits the `references ... -> Thing (instanceof_check)` row with the
//     same receiver evidence;
//   - a BARE `new Thing()` / `v instanceof Thing` keeps neither marker (the control).

class Thing {
  kind = 'local'
}

function bareNew(): Thing {
  return new Thing()
}

function memberNew(ns: { Thing: typeof Thing }): Thing {
  return new ns.Thing()
}

function bareInstanceof(v: unknown): boolean {
  return v instanceof Thing
}

function memberInstanceof(v: unknown, ns: { Thing: typeof Thing }): boolean {
  return v instanceof ns.Thing
}
