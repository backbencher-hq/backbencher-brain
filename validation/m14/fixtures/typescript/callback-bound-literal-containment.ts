// Round-4 fixture (TS-R-050) — an object literal bound inside a CALL-ARGUMENT callback body is a
// container; a plain function-local literal is not.
//
// `it("x", () => { const App = { setup(){ return 1 } } })` derives `contains App -> setup` in the
// containment oracle (`typescript-contains.ts`, `ctx === "callback"` — a callback body is
// declaration-level entry-point work) and in the JavaScript twin. The TS analyzer published no
// `contains` row: its containment pass needs an owner SYMBOL in `symbols`, and a callback local is
// not a symbol (round-3 TS-A3-003). The plain function-local literal (`function f(){ const App =
// { setup(){} } }`) derives NO edge in the oracle, so it must stay edge-less (the control).
//
// Contract: the callback-bound literal emits `contains <binding> -> <method>` (nested callbacks
// too); the function-local and arrow-bound literals emit none; a callback local that is not an
// object literal stays a non-symbol.

function plainLocal(): void {
  const local = { setup() { return 1 } }
  void local
}

describe('suite', () => {
  it('callback literal', () => {
    const App = { setup() { return 1 } }
    void App
  })
})

run(function () {
  const handler = { run() { return 1 } }
  void handler
})
