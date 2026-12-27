// Round-2 fixture (TS-R-031) — a MODULE-LEVEL read has no actor; the (file) sentinel is for MODULE
// dependencies and module-level CALLS only.
//
// Measured (round-2 differential, diff-samples.json vs diff-baseline-96cae.json): the wave-2
// `(file)` fallback in extractUsageRelationships published 162 new UNEXPLAINED `references/uses
// (file)->name` rows on vue-core and 27 on element-plus — every one an initializer read at module
// scope (`const x = f`, `const e = E.A`, `const b = props.a`) — while the TS differential oracle
// deliberately does not model module-level reads (script/m14/oracles/typescript-{uses,references}.ts
// `insideNamedDeclaration`). The oracle's boundary is the contract this fixture pins:
//
//   - a module-level READ of a declared symbol publishes NOTHING (no `uses`/`references (file)->f`);
//   - a module-level CALL still publishes `calls (file)->h` (the calls pass keeps its own fallback
//     and the oracle DOES derive that row);
//   - a read inside a FUNCTION still publishes its edge (`fn -> helper`), so the fix is a scope
//     boundary and not a blanket suppression.
//
// Authored before the fix; the forbidden rows are the pre-fix `(file)` shapes.

function helper(): number {
  return 1;
}

const readAtModule = helper
const callAtModule = helper()

function reader(): number {
  return helper
}
const functionRead = reader
