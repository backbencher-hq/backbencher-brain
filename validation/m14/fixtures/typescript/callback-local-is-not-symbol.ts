// Round-3 fixture (TS-A3-003) — a LOCAL inside an anonymous callback is not a module symbol.
//
// The symbol walker reached an anonymous callback (`run(() => { const hidden = 1 })`), an IIFE,
// or a function expression passed as an argument without bumping `insideFunctionDepth` — none goes
// through `extractFunction`/`extractVariables`. So the callback's local declarators were extracted
// as MODULE-LEVEL symbols (`constant:hidden`), and a module-level symbol then became a reference
// target for every function in the file: `function usesShared(){ return shared }` published
// `references usesShared -> shared` against a callback's private `const shared` (probe
// r3-sym-leak3.ts). The JavaScript twin publishes no symbol for any of these.
//
// Contract: a local declared inside an arrow/function-expression callback, an IIFE, or a function
// expression argument is NOT a symbol, and no function in the file references it. A top-level
// `const`/`let`/`function` declared at module scope IS a symbol (the control).

test('callback locals', () => {
  const shared = 1
  const hiddenArrow = () => 2
  return shared + hiddenArrow()
})

run(() => {
  const hidden = 1
  void hidden
})

run(function () {
  const hiddenInFn = 1
  void hiddenInFn
})

const shared = 10

export function moduleScopeReader(): number {
  return shared
}
