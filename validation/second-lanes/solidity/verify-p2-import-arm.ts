// FALSIFIER for the solidity file-dependency import arm (R7: a check that cannot go red is decoration).
//
// Proves, with no DB and no I/O, that `planImportResolutions`:
//   1. BINDS a colon-free row only when the analyzer claimed a project file AND that file
//      declares exactly one `module` symbol;
//   2. REFUSES when the claimed file is not in the index (never invents an id);
//   3. REFUSES when the file has no module symbol;
//   4. REFUSES when the file has SEVERAL module symbols (no arbitrary pick among peers);
//   5. is UNCHANGED for a colon-bearing row with no claim (the other lanes' shape);
//   6. the pre-fix behaviour is reproduced by removing the claim -> 0 bindings (the mutant).
//
// npx tsx validation/second-lanes/solidity/verify-p2-import-arm.ts      (exit 0 = all pass)
import { planImportResolutions } from "../../../src/ast/import-resolution"

type Row = Parameters<typeof planImportResolutions>[0][number]
type Idx = Parameters<typeof planImportResolutions>[1]

const PATH = "contracts/utils/math/Math.sol"
const fileId = "p:file:" + PATH

function mkIndex(over: Partial<Idx> = {}): Idx {
  return {
    pathTargets: new Map(),
    filePath: new Map([[fileId, PATH]]),
    fileIdByPath: new Map([[PATH, fileId]]),
    symbolsByFile: new Map([[fileId, new Map([["Math.sol", [fileId + ":module:1"]]])]]),
    fileDependencySymbols: new Map([[fileId, [fileId + ":module:1"]]]),
    fileByTail: new Map(),
    exportsByFile: new Map(),
    defaultExportByFile: new Map(),
    languageByFile: new Map([[fileId, "solidity"]]),
    ...over,
  } as Idx
}

function row(md: Record<string, unknown>, target = "../../utils/math/Math.sol"): Row {
  return { id: "r1", target_external: target, source_external: null, metadata: md } as Row
}

let failed = 0
const check = (name: string, cond: boolean, detail = "") => {
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`)
  if (!cond) failed++
}

// 1. binds when the claim names an indexed file with exactly one module symbol
{
  const plan = planImportResolutions([row({ importProjectFile: PATH })], mkIndex())
  check("1 binds a claimed project file", plan.length === 1 && plan[0]!.via === "analyzer-claimed-project-file", JSON.stringify(plan))
}
// 2. refuses when the claimed file is not indexed
{
  const plan = planImportResolutions([row({ importProjectFile: "contracts/nope.sol" })], mkIndex())
  check("2 refuses an unindexed claim", plan.length === 0, JSON.stringify(plan))
}
// 3. refuses when the target file declares no module symbol
{
  const idx = mkIndex({ fileDependencySymbols: new Map() as any })
  const plan = planImportResolutions([row({ importProjectFile: PATH })], idx)
  check("3 refuses a file with no module symbol", plan.length === 0, JSON.stringify(plan))
}
// 4. refuses when the file declares SEVERAL module symbols
{
  const idx = mkIndex({ fileDependencySymbols: new Map([[fileId, [fileId + ":m:1", fileId + ":m:2"]]]) as any })
  const plan = planImportResolutions([row({ importProjectFile: PATH })], idx)
  check("4 refuses an ambiguous module set", plan.length === 0, JSON.stringify(plan))
}
// 5. a colon-bearing row with NO claim is untouched by this branch
{
  const target = "./thing:item"
  const plan = planImportResolutions([row({}, target)], mkIndex())
  check("5 colon-bearing row never reaches the new branch", plan.every((p) => p.via !== "analyzer-claimed-project-file"), JSON.stringify(plan))
}
// 5b. a `namespace`-level file-dependency symbol binds when there is no `module` (protobuf's shape)
{
  const idx = mkIndex({ fileDependencySymbols: new Map([[fileId, [fileId + ":ns:1"]]]) as any })
  const plan = planImportResolutions([row({ importProjectFile: PATH })], idx)
  check("5b binds a file that declares only a namespace symbol (protobuf)", plan.length === 1, JSON.stringify(plan))
}
// 6. MUTANT: without the claim (the pre-fix row shape) nothing binds
{
  const plan = planImportResolutions([row({})], mkIndex())
  check("6 MUTANT without the claim: 0 bindings (pre-fix behaviour)", plan.length === 0, JSON.stringify(plan))
}

console.log(failed === 0 ? `\nPASS (7/7)` : `\nFAIL (${failed}/7)`)
process.exit(failed === 0 ? 0 : 1)
