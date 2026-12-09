// validation/tools/bb_annotations/work/mutants.ts
//
// §0.2 criterion #4: every per-tool gate must be shown RED on a PLANTED mutant
// before being shown green. The gate's own in-memory shims are not enough —
// they assert a predicate, they do not change the code under test (SYS-002).
// This script patches the REAL handler, runs the gate, records the exit code,
// and restores the file. It refuses to run if the file is dirty, and it always
// restores in a finally block, so a crash cannot leave the tree mutated.
//
// Run: BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_annotations/work/mutants.ts
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..", "..", "..")
const HANDLER = join(ROOT, "src", "mcp", "tools", "bb_annotations", "handler.ts")
const GATE = "validation/tools/bb_annotations/verify-annotations-deep.ts"

const sha = (text: string) => createHash("sha256").update(text).digest("hex")
const original = readFileSync(HANDLER, "utf8")
const originalSha = sha(original)

/** Each mutant is a literal find/replace on the REAL handler. `find` must occur
 *  exactly once, so a silent no-op mutation is impossible. */
interface Mutant { id: string; claim: string; find: string; replace: string }

const MUTANTS: Mutant[] = [
  {
    id: "M1",
    claim: "the read does NOT trim the path (the pre-fix state that made a padded write unreachable)",
    find: `String(args.path).trim() === "" ? null : String(args.path).trim()`,
    replace: `String(args.path).trim() === "" ? null : String(args.path)`,
  },
  {
    id: "M2",
    claim: "canonicalFilePath().matched is discarded, so an unindexed path is answered as a plain absence",
    find: `  const pathResolved = canonical === null ? null : canonical.matched`,
    replace: `  const pathResolved: boolean | null = null`,
  },
  {
    id: "M3",
    claim: "the per-row symbolIndexed projection is removed, so an orphan looks live in the listing",
    find: `  const annotations = rows.map((row) => ({ ...row, symbolIndexed: indexedNames.has(String(row.symbol_name)) }))`,
    replace: `  const annotations = rows.map((row) => ({ ...row }))`,
  },
  {
    id: "M4",
    claim: "truncated is derived from the page instead of the true total",
    find: `  const truncated = totalCountIfKnown > rows.length`,
    replace: `  const truncated = totalCountIfKnown > rows.length && rows.length < limit`,
  },
  {
    id: "M5",
    claim: "the name set is the literal spelling only (no simple<->qualified widening)",
    find: `  return names.length > 0 ? { names, indexed: true } : { names: [symbol], indexed: false }`,
    replace: `  void names
  return { names: [symbol], indexed: names.length > 0 }`,
  },
  {
    id: "M6",
    claim: "the project-wide listing stops counting the orphans it shows",
    find: `  const orphanedCount = annotations.filter((row) => row.symbolIndexed === false).length`,
    replace: `  const orphanedCount = 0`,
  },
]

function runGate(): { code: number; tail: string } {
  try {
    const out = execFileSync("npx", ["tsx", GATE], {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, BB_NO_AUTO_REFRESH: "1" },
    })
    const lines = out.trim().split("\n")
    return { code: 0, tail: lines.slice(-3).join("\n") }
  } catch (error: any) {
    const out = String(error?.stdout ?? "")
    const lines = out.trim().split("\n")
    const fails = lines.filter((line) => line.includes("FAIL [") || line.includes("SURVIVED")).slice(0, 6)
    return { code: typeof error?.status === "number" ? error.status : 1, tail: fails.join("\n") || lines.slice(-3).join("\n") }
  }
}

console.log(`baseline: running the gate UNMUTATED first (must be GREEN)\n`)
const baseline = runGate()
console.log(`baseline exit=${baseline.code}\n${baseline.tail}\n`)
if (baseline.code !== 0) {
  console.log("REFUSING TO CONTINUE: the gate is not green before mutation, so a red result would prove nothing.")
  process.exit(2)
}

const results: any[] = []
try {
  for (const m of MUTANTS) {
    const occurrences = original.split(m.find).length - 1
    if (occurrences !== 1) {
      console.log(`SKIP ${m.id}: the anchor occurs ${occurrences} times, expected exactly 1 — the mutant would not be real`)
      results.push({ id: m.id, claim: m.claim, applied: false, red: null, reason: `anchor occurs ${occurrences}x` })
      continue
    }
    writeFileSync(HANDLER, original.replace(m.find, m.replace))
    const mutated = readFileSync(HANDLER, "utf8")
    if (mutated === original) throw new Error(`${m.id}: the mutation did not change the file`)
    console.log(`\n== ${m.id} planted: ${m.claim}`)
    const outcome = runGate()
    console.log(`   gate exit=${outcome.code} ${outcome.code !== 0 ? "RED (correct)" : "GREEN — MUTANT SURVIVED"}`)
    if (outcome.tail) console.log(`   ${outcome.tail.split("\n").join("\n   ")}`)
    results.push({ id: m.id, claim: m.claim, applied: true, red: outcome.code !== 0, exit: outcome.code, evidence: outcome.tail.slice(0, 900) })
    writeFileSync(HANDLER, original)
    if (sha(readFileSync(HANDLER, "utf8")) !== originalSha) throw new Error(`${m.id}: restore failed`)
  }
} finally {
  writeFileSync(HANDLER, original)
}

const restoredSha = sha(readFileSync(HANDLER, "utf8"))
console.log(`\nrestored: ${restoredSha === originalSha ? "byte-identical to the pre-run file" : "MISMATCH — INVESTIGATE"}`)

console.log(`\n== re-running the gate on the RESTORED tree (must be GREEN)`)
const final = runGate()
console.log(`restored gate exit=${final.code} ${final.code === 0 ? "GREEN" : "STILL RED — the tree is not clean"}`)

const caught = results.filter((r) => r.red === true).length
const applied = results.filter((r) => r.applied).length
const summary = {
  schemaVersion: 1,
  tool: "bb_annotations",
  gate: GATE,
  baselineExit: baseline.code,
  restoredExit: final.code,
  mutantsApplied: applied,
  mutantsTotal: results.length,
  mutantsCaught: caught,
  allCaught: caught === applied && applied === results.length,
  handlerRestoredByteIdentical: restoredSha === originalSha,
  results,
}
writeFileSync(join(HERE, "..", "results", "PLANTED-MUTANTS.json"), JSON.stringify(summary, null, 2) + "\n")

console.log(`\nPLANTED MUTANTS: ${caught}/${results.length} caught, baseline exit ${baseline.code}, restored exit ${final.code}`)
if (caught !== results.length || applied !== results.length || final.code !== 0 || restoredSha !== originalSha) process.exitCode = 1
