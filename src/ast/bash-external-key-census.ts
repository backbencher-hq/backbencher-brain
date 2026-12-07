/**
 * BASH LANE — THE EXTERNAL-CLAIM CENSUS, MEASURED, BEFORE AND AFTER.
 *
 * WHY THIS EXISTS. The bash lane's residual is 2,202 unresolved referential edges with ZERO
 * external claims, and two DIFFERENT things produce that one number:
 *
 *   1. THE KEY-SPELLING DEFECT. `real-bash-analyzer.ts` publishes an external proof on the key
 *      `isExternal` (lands at `externalCommandEvidence`, `externalShellVariableEvidence`), which
 *      is the key BD12's own pinned fixture asserts. The STORE's census predicate reads
 *      `metadata.isExternalTarget` — `brain_relationship.target_basis` is a generated column
 *      over exactly that path, and `parallel-indexer.ts` statement 2b rewrites exactly that
 *      path. A row carrying only `isExternal` is therefore a PROVEN external dependency that
 *      the store still counts as unresolved: the defect class statement 2b was written to
 *      close, one spelling to the left.
 *
 *   2. THE GENUINE RESIDUAL. An unqualified command word (`grep`, `sed`, `git`) is NOT claimable
 *      by a single-file analyzer, and BD12's pinned fixture FORBIDS the claim on it by name
 *      (`validation/m14/fixtures/bash/incoming-external-marker-bd12.expectation.json`,
 *      `forbidRelationships` `grep`/`sed`). Those rows are CORRECT as unresolved. This probe
 *      reports them as a named residual instead of laundering the number.
 *
 * The probe is READ-ONLY: it parses files and counts. It writes nothing, reindexes nothing and
 * touches no store.
 *
 * Usage: npx tsx src/ast/bash-external-key-census.ts [--json] [--max=N]
 */
import { readFileSync } from "node:fs"
import { execSync } from "node:child_process"
import { RealBashAnalyzer } from "./real-bash-analyzer.js"
import { getParser } from "./engine.js"

const ROOT = new URL("../../", import.meta.url).pathname
const JSON_MODE = process.argv.includes("--json")
const MAX_ARG = process.argv.find((a) => a.startsWith("--max="))
const MAX = MAX_ARG ? Number(MAX_ARG.slice("--max=".length)) : 0

interface Totals {
  files: number
  parsed: number
  failed: number
  edges: number
  /** edges carrying an external proof under EITHER spelling */
  claimed: number
  /** proved on `isExternal` — the key BD12's fixture pins */
  proofIsExternal: number
  /** proved on `isExternalTarget` — the key the STORE's census reads */
  proofIsExternalTarget: number
  /** THE DEFECT: proved external, yet invisible to the store's own predicate */
  storeInvisible: number
  /** no external proof at all — the honest residual */
  noProof: number
}

const totals: Totals = {
  files: 0, parsed: 0, failed: 0, edges: 0, claimed: 0,
  proofIsExternal: 0, proofIsExternalTarget: 0, storeInvisible: 0, noProof: 0,
}

/** per-evidence proof bucket, split by which key carries it */
const byEvidence: Record<string, { edges: number; invisible: number; storeVisible: number }> = {}
const residualNames = new Map<string, number>()

let files: string[] = []
try {
  files = execSync("git ls-files '*.sh' '*.bash' '*.zsh'", { cwd: ROOT, encoding: "utf8" })
    .split("\n").filter(Boolean)
} catch {
  console.error("cannot enumerate the corpus (git ls-files)")
  process.exit(2)
}
if (MAX > 0) files = files.slice(0, MAX)

const parser: any = await getParser("bash")

for (const rel of files) {
  totals.files++
  let code = ""
  try {
    code = readFileSync(ROOT + rel, "utf8")
  } catch {
    totals.failed++
    continue
  }
  let result: any
  try {
    result = new RealBashAnalyzer().analyze(parser.parse(code).rootNode, code, rel)
    totals.parsed++
  } catch {
    totals.failed++
    continue
  }
  for (const r of result.relationships) {
    // The two referential labels that can leave the project.
    if (r.type !== "calls" && r.type !== "uses") continue
    totals.edges++
    const md: Record<string, unknown> = r.metadata ?? {}
    const isExternal = md.isExternal === true
    const isExternalTarget = md.isExternalTarget === true
    if (isExternal) totals.proofIsExternal++
    if (isExternalTarget) totals.proofIsExternalTarget++
    if (!isExternal && !isExternalTarget) {
      totals.noProof++
      residualNames.set(String(r.target), (residualNames.get(String(r.target)) ?? 0) + 1)
      continue
    }
    totals.claimed++
    const ev = typeof md.externalEvidence === "string" ? md.externalEvidence : "(none)"
    const bucket = (byEvidence[ev] ??= { edges: 0, invisible: 0, storeVisible: 0 })
    bucket.edges++
    // The store sees a claim ONLY through `isExternalTarget`.
    if (isExternalTarget) bucket.storeVisible++
    else { bucket.invisible++; totals.storeInvisible++ }
  }
}

const report = {
  totals,
  byEvidence,
  topResidualNames: [...residualNames.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30),
}

if (JSON_MODE) {
  console.log(JSON.stringify(report, null, 1))
} else {
  const t = totals
  console.log("bash corpus:", t.files, "files · parsed", t.parsed, "· failed", t.failed)
  console.log("referential edges (calls+uses):", t.edges)
  console.log("  carrying an external proof      :", t.claimed)
  console.log("    keyed `isExternal`            :", t.proofIsExternal)
  console.log("    keyed `isExternalTarget`      :", t.proofIsExternalTarget)
  console.log("    STORE-INVISIBLE (the defect)  :", t.storeInvisible)
  console.log("  carrying NO external proof      :", t.noProof)
  console.log()
  console.log("by evidence:")
  for (const [ev, b] of Object.entries(byEvidence).sort((a, b) => b[1].edges - a[1].edges)) {
    console.log(
      `  ${ev.padEnd(26)} edges=${String(b.edges).padStart(5)} storeVisible=${b.storeVisible} invisible=${b.invisible}`,
    )
  }
  console.log()
  console.log("top residual names (no proof — correctly unresolved):")
  console.log("  " + report.topResidualNames.map(([n, c]) => `${n}:${c}`).join(", "))
}
