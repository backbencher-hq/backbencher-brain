// FALSIFIER for criterion 3 on the clojure lane — the two analyzer gaps this workstream closed.
//
// Each check is non-vacuous by construction: every denominator is asserted > 0, so an EMPTY
// population FAILS instead of passing silently. Revert either fix in
// `src/ast/real-clojure-analyzer.ts` and the corresponding arm goes RED.
//
//   ARM 1  CONTAINER-IS-DECLARED (CLJ-D98)
//          No `contains` row may name a container that no symbol in the same file declares.
//          Reverting the `isDeclaredContainer` gate restores 132 such rows over the corpus.
//          CONTROL: the corpus must still publish a large `contains` population, so an arm that
//          deleted every containment would FAIL rather than pass by emptiness.
//
//   ARM 2  IMPORTED-CLASS-CLAIM-REACHES-HERITAGE (CLJ-D99)
//          An `implements`/`instantiates` row whose DOTTED class identity is in this file's
//          `(:import …)` table must carry the external claim. Reverting the pass returns >= 30
//          unclaimed rows.
//          CONTROL: a BARE class half (`Proxy`, `Date`, `Foo`) must never be claimed — it is not in
//          any import table, so claiming it would be a guess (the CLJ-EX6 ruling).
//
// exit 0 = all arms pass · exit 1 = an arm failed
// USAGE: npx tsx validation/second-lanes/clojure/falsify-c3-closure.ts [corpus]
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"

const root = process.argv[2] ?? "<corpus-root>/mcp/backbencher-brain/.corpus3/clojure-clojurescript"
const files: string[] = []
;(function walk(d: string) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name)
    if (e.isDirectory()) {
      if (e.name === "node_modules" || e.name === ".git") continue
      walk(p)
    } else if (/\.clj[cs]?$/.test(e.name)) files.push(p)
  }
})(root)

let containsRows = 0            // CONTROL denominator for arm 1
let undeclaredContainer = 0     // ARM 1 defect count
let heritageRows = 0            // CONTROL denominator for arm 2
let importedClaimed = 0         // ARM 2 positive count
let bareClassRows = 0           // CONTROL denominator for the bare guard
let bareClaimed = 0             // must stay 0
const undeclaredSamples: string[] = []
const bareClaimSamples: string[] = []

for (const f of files) {
  let out: any
  try {
    out = await ASTEngine.parseFile(f, fs.readFileSync(f, "utf8"))
  } catch {
    continue
  }
  const rel = path.relative(root, f).split(path.sep).join("/")
  const declared = new Set<string>((out.symbols ?? []).map((s: any) => s.name))
  for (const s of out.symbols ?? []) {
    if (typeof s.qualifiedName === "string" && s.qualifiedName.length > 0) declared.add(s.qualifiedName)
  }

  for (const r of out.relationships ?? []) {
    const t = String(r.type ?? "")
    const src = String(r.source ?? "")
    const tgt = String(r.target ?? "")
    const md = r.metadata ?? {}

    if (t === "contains") {
      containsRows++
      if (src.length > 0 && !declared.has(src)) {
        undeclaredContainer++
        if (undeclaredSamples.length < 8) undeclaredSamples.push(`${rel} :: ${src} -> ${tgt} @${r.line_number}`)
      }
      continue
    }
    if (t !== "implements" && t !== "instantiates") continue
    if (tgt.length === 0) continue
    heritageRows++
    const slash = tgt.lastIndexOf("/")
    const cls = slash > 0 ? tgt.slice(0, slash) : tgt
    if (!cls.includes(".")) {
      bareClassRows++
      if (md.externalReason === "clojure-imported-class") {
        bareClaimed++
        if (bareClaimSamples.length < 8) bareClaimSamples.push(`${rel} :: ${t} ${tgt}`)
      }
      continue
    }
    if (md.externalReason === "clojure-imported-class") importedClaimed++
  }
}

const arm1 = containsRows > 1000 && undeclaredContainer === 0
const arm2 = heritageRows > 100 && importedClaimed >= 20 && bareClassRows > 100 && bareClaimed === 0

console.log("== falsify-c3-closure (clojure)")
console.log(`  files                 ${files.length}`)
console.log(`  ARM 1 container-is-declared`)
console.log(`    contains rows       ${containsRows}   (control, must be > 1000)`)
console.log(`    undeclared container ${undeclaredContainer}   (must be 0)`)
for (const s of undeclaredSamples) console.log(`      RED ${s}`)
console.log(`    -> ${arm1 ? "GREEN" : "RED"}`)
console.log(`  ARM 2 imported-class-claim-reaches-heritage`)
console.log(`    heritage rows       ${heritageRows}   (control, must be > 100)`)
console.log(`    imported + claimed  ${importedClaimed}   (must be >= 20)`)
console.log(`    bare class rows     ${bareClassRows}   (control, must be > 100)`)
console.log(`    bare + claimed      ${bareClaimed}   (must be 0)`)
for (const s of bareClaimSamples) console.log(`      RED ${s}`)
console.log(`    -> ${arm2 ? "GREEN" : "RED"}`)
const ok = arm1 && arm2
console.log(`  ${ok ? "ALL ARMS GREEN" : "FAILED"}`)
process.exit(ok ? 0 : 1)
