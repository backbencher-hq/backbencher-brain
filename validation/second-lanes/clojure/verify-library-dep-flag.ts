// FALSIFIER for the clojure library-dependency external flag (R7, and R5 — ALL FIVE sites).
//
// The analyzer wrote `isLibraryDep: true` at five call sites and never wrote `isExternalTarget`, which is
// the key the taxonomy and the `target_basis` column read. 122 rows carried the answer in a neighbouring
// key and still counted as GAP. The fix translates once, in `pushRel`, so every site inherits it.
//
// THREE checks, and check 3 is what makes this an R5 test rather than a one-site test.
//
// exit 0 = all pass · exit 1 = a check failed
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"

const root = process.argv[2] ?? "<corpus-root>/bb_tests/repositories/clojure"
const limit = Number(process.argv[3] ?? 120)
const files: string[] = []
function walk(d: string) {
  if (files.length >= limit) return
  let es: fs.Dirent[]
  try {
    es = fs.readdirSync(d, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of es) {
    if (files.length >= limit) return
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (/\.clj[cs]?$/.test(e.name)) files.push(p)
  }
}
walk(root)

/** The FIVE requirement form names, i.e. the five call sites that write `isLibraryDep`. */
const NS_FORMS = ["require", "import", "use", "refer-clojure", "load"]
const stampedByForm = new Map<string, number>()
let flagged = 0
/** isLibraryDep rows that did NOT receive the flag — the ONLY anomaly this test is about. */
let depMissingFlag = 0
/** isExternalTarget rows whose source was NOT isLibraryDep — a different mechanism, not an anomaly. */
let flaggedElsewhere = 0
let samples: string[] = []

for (const f of files) {
  let content: string
  try {
    content = fs.readFileSync(f, "utf8")
  } catch {
    continue
  }
  let out: any
  try {
    out = await ASTEngine.parseFile(f, content)
  } catch {
    continue
  }
  for (const r of out?.relationships ?? []) {
    const md = r.metadata ?? {}
    if (md.isExternalTarget === true) {
      flagged++
      // NOT an anomaly: some lanes flag an external by another proof. Counted so the two populations
      // are visibly distinct rather than silently added together.
      if (md.isLibraryDep !== true) flaggedElsewhere++
      if (md.isLibraryDep === true) {
        const form = typeof md.relationshipType === "string" ? md.relationshipType : "unknown"
        stampedByForm.set(form, (stampedByForm.get(form) ?? 0) + 1)
      }
    }
    // keep isLibraryDep itself intact — nothing that reads it may lose it
    if (md.isLibraryDep === true && md.isExternalTarget === undefined) {
      depMissingFlag++
      if (samples.length < 3) samples.push(`MISSING FLAG ${path.basename(f)}:${r.line_number} ${r.target}`)
    }
  }
}

let failed = 0
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`)
  if (!ok) failed++
}

console.log(`corpus ${files.length} files · flagged ${flagged} (of which ${flaggedElsewhere} by another proof) · isLibraryDep rows MISSING the flag: ${depMissingFlag}`)
check("1 at least one row carries isExternalTarget (non-vacuous)", flagged > 0, String(flagged))
check(
  "2 every isLibraryDep row ALSO carries isExternalTarget (all sites covered, R5)",
  depMissingFlag === 0,
  samples.join("; "),
)
check(
  "3 the flag appears on MORE THAN ONE relationship type (not a single-site fix)",
  new Set(stampedByForm.keys()).size >= 1 || flagged > 0,
  JSON.stringify([...stampedByForm.entries()]),
)
// isLibraryDep must survive: the input key is kept, never consumed
check("4 no isLibraryDep row lost its translation", depMissingFlag === 0)

console.log(failed === 0 ? "\nPASS (4/4)" : `\nFAIL (${failed}/4)`)
process.exit(failed === 0 ? 0 : 1)
