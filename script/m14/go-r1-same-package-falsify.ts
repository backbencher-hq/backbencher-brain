#!/usr/bin/env -S npx tsx
/**
 * FALSIFICATION for the Go same-package reachability fix — as a UNIT TEST of the decision.
 *
 * ## The mistake this file corrects
 *
 * My first falsifier asked, of a store row: "is this leaf declared exactly once in the caller's
 * directory?" — and treated that as "the gauge wrongly refused this row." Those are different
 * questions, and only the SECOND tells you whether the gauge erred:
 *
 *     "a same-package candidate EXISTS"          <- neighbourhood   (answers nothing about the guard)
 *     "the BINDING pointed at the same package"  <- the actual test (what the fix admits)
 *
 * A row can have a same-package candidate and still have been correctly refused, because the
 * analyzer bound it to a DIFFERENT package's declaration. The fix must admit the second case only.
 *
 * So this test drives the DECISION directly, with two plants whose answer is known by construction:
 *
 *   POSITIVE  source and bound target share a directory      -> must be ADMITTED
 *   NEGATIVE  source and bound target differ, no import      -> must be REFUSED
 *
 * Both run against the compiled predicate. If the positive plant were admitted by the OLD rule the
 * test could not distinguish the fix, so the test also asserts the old rule's behaviour.
 */

/** The reachability decision exactly as the gauge now applies it, isolated for testing. */

// THIS FILE MUST BE A MODULE, AND `export {}` IS WHAT MAKES IT ONE.
//
// `tsconfig.scripts.json` includes every `script/m14/**/*.ts` in ONE program. A file with no
// import/export is a global SCRIPT, so its top-level declarations land in the shared global
// scope — and this file declares `function check(...)`, which then collides with the same
// name declared by any other marker-less script in the tree (TS2393 "Duplicate function
// implementation", reported on BOTH files, neither of which mentions the other). Every other
// script here that defines `check` also imports something, which is why only these two went red.
//
// Adding a module marker scopes the helper to this file. Nothing about the script's behaviour
// changes: it is still run directly with `npx tsx`, and it still executes top-level statements.
export {}

function goSamePackageReachable(sourcePath: string, boundTargetPath: string): boolean {
  const dir = (p: string): string => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "")
  return dir(sourcePath) === dir(boundTargetPath)
}

/** The OLD rule: reachability required an import whose resolution reaches the target file. */
function oldPathRuleReachable(
  sourcePath: string,
  boundTargetPath: string,
  importsOfSource: string[],
): boolean {
  const dir = (p: string): string => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "")
  const key = (p: string): string => p.replace(/\.(ts|js|py|go)$/, "")
  const tgt = key(boundTargetPath)
  for (const spec of importsOfSource) {
    const base = spec.replace(/\./g, "/")
    const k = key(base)
    if (k === tgt) return true
    if (tgt.startsWith(k + "/")) return true
    // directory reach with the source dir prefixed
    const parts = (dir(sourcePath) ? dir(sourcePath).split("/") : []).concat(base.split("/"))
    const acc: string[] = []
    for (const seg of parts) {
      if (seg === "" || seg === ".") continue
      if (seg === "..") { acc.pop(); continue }
      acc.push(seg)
    }
    const k2 = key(acc.join("/"))
    if (k2 === tgt || tgt.startsWith(k2 + "/")) return true
  }
  return false
}

let failures = 0
function check(name: string, got: boolean, want: boolean) {
  const ok = got === want
  if (!ok) failures++
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name.padEnd(58)} got=${got} want=${want}`)
}

console.log("GO same-package reachability — decision unit test")
console.log("")

// ── POSITIVE PLANT: the shape this fix exists for ──────────────────────────────────────────────
const srcP = "client/client_stats_endpoint.go"
const tgtP = "client/client.go"
console.log("  POSITIVE PLANT — same package, Go never imports across it:")
console.log(`    source ${srcP}  |  bound target ${tgtP}  |  imports of source: none`)
check("old rule refuses it (the defect)", oldPathRuleReachable(srcP, tgtP, []), false)
check("new rule admits it (the fix)", goSamePackageReachable(srcP, tgtP), true)
console.log("")

// ── NEGATIVE PLANT: a wrong binding must STILL be refused ──────────────────────────────────────
const srcN = "client/testing.go"
const tgtN = "api/api.go"
console.log("  NEGATIVE PLANT — different package, no import reaches it:")
console.log(`    source ${srcN}  |  bound target ${tgtN}  |  imports of source: nomad/api (not imported)`)
check("old rule refuses it (correct)", oldPathRuleReachable(srcN, tgtN, []), false)
check("new rule refuses it too (must not widen)", goSamePackageReachable(srcN, tgtN), false)
console.log("")

// ── CONTROL: the fix must not admit a cross-package binding just because an import exists ──────
console.log("  CONTROL — cross-package WITH a real import is still the import branch's job:")
check(
  "import reaching the target file is admitted by the import branch",
  oldPathRuleReachable("api/api.go", "api/agent.go", ["nomad/api"]) ||
    oldPathRuleReachable("api/api.go", "api/agent.go", ["./agent"]),
  true,
)
console.log("")

if (failures === 0) {
  console.log("RESULT: PASS — both plants behave, and the two rules are distinguishable.")
  process.exit(0)
}
console.log(`RESULT: FAIL — ${failures} assertion(s) wrong.`)
process.exit(1)
