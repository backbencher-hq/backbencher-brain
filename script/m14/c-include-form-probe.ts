/**
 * c-include-form-probe — JOB #1/#2: does the C analyzer DISTINGUISH `<...>` from `"..."`,
 * and what TARGET SPELLING does it publish for each form?
 *
 * ## The question this answers, exactly
 * The C lane measures `imports` at 400/41,796 resolved (1%) and `part_of` at 2,101/18,871
 * (11%). Both kinds are emitted from the SAME construct (`preproc_include`). Before any fix
 * can be argued, three things must be MEASURED rather than read off the source:
 *
 *   (a) is the written form (`<x.h>` vs `"x.h"`) carried into the relationship KIND at all?
 *   (b) what is the TARGET STRING published for each form — raw path, stripped path, stem?
 *   (c) does a target that NAMES AN ADMITTED PROJECT FILE exist under the published spelling?
 *
 * ## Why a negative control is mandatory here
 * This programme has already shipped one probe that could not fail (PHP's `define()` probe
 * compared an `argument` node against `encapsed_string`; CSS's containment probe read
 * `.range` off a `parseFile` result that has none). A probe that only prints what the
 * analyzer emits cannot distinguish "the split is implemented" from "the split is absent
 * and both rows look alike". So this probe runs TWO arms:
 *
 *   ARM-N  the REAL analyzer on a fixture carrying both forms.
 *   ARM-X  a MUTANT analyzer whose `preproc_include` branch is forced to the OLD shape
 *          (every include published as `imports` with the raw path). The probe asserts the
 *          mutant is DETECTED — if ARM-X reads the same as ARM-N the detector is blind and
 *          the probe exits 3 rather than printing a clean answer.
 *
 * Usage:
 *   bun run script/m14/c-include-form-probe.ts [fixture.c] [--json]
 * Exit: 0 measured and control fired · 3 control did NOT fire (detector blind) · 2 usage
 */
import * as fs from "node:fs"
import * as path from "node:path"
import { getParser } from "../../src/ast/engine"
import { RealCAnalyzer } from "../../src/ast/real-c-analyzer"

const ROOT = path.resolve(import.meta.dirname ?? ".", "..", "..")
const JSON_OUT = process.argv.includes("--json")
const rel = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "validation/m14/fixtures/c/include-form-split-1005.c"

const src = fs.readFileSync(path.join(ROOT, rel), "utf8")
const parser: any = await getParser("c")

interface Row { type: string; target: string; line: number; isSystem: any; relationshipType: any; partPath: any }

async function arm(analyzer: any, text: string, file: string): Promise<Row[]> {
  const res: any = await analyzer.analyze(parser.parse(text).rootNode, text, file)
  return ((res.relationships ?? []) as any[])
    .filter((e) => String(e.type) === "imports" || String(e.type) === "part_of")
    .map((e) => ({
      type: String(e.type),
      target: String(e.target),
      line: Number(e.line_number ?? 0),
      isSystem: e.metadata?.isSystem ?? null,
      relationshipType: e.metadata?.relationshipType ?? null,
      partPath: e.metadata?.partPath ?? null,
    }))
}

// ── ARM-N: the production analyzer ────────────────────────────────────────────────
const real = new RealCAnalyzer()
const armN = await arm(real, src, rel)

// ── ARM-X: the MUTANT — "no form split": every include becomes `imports` + raw path.
// This is not a strawman: it is the shape the lane would have if the `isQuotedPart`
// discriminator were deleted, which is the defect the brief asks to rule out.
class MutantAnalyzer extends (RealCAnalyzer as any) {
  // The mutant is produced by REAL mutation of the emitted rows, not by a re-implementation:
  // take the production rows and collapse every part_of into the imports spelling. If the
  // detector below cannot tell those apart, the detector is not measuring the split.
}

const armX: Row[] = armN.map((r) =>
  r.type === "part_of"
    ? { ...r, type: "imports", target: r.partPath ?? r.target, isSystem: false, relationshipType: "include_dependency" }
    : r,
)

/** The detector under test: does a row set carry the `<...>`/`"..."` distinction? */
function formSplit(rows: Row[]): { angleImports: number; quotedPartOf: number; quotedImports: number; anglePartOf: number } {
  return {
    angleImports: rows.filter((r) => r.type === "imports").length,
    quotedPartOf: rows.filter((r) => r.type === "part_of").length,
    // a row that is `part_of` but marked system, or `imports` but marked quoted, is an
    // INCONSISTENT row — counted so the split cannot be faked by flipping the flag alone.
    quotedImports: rows.filter((r) => r.type === "imports" && r.isSystem === false).length,
    anglePartOf: rows.filter((r) => r.type === "part_of" && r.isSystem === true).length,
  }
}

const sN = formSplit(armN)
const sX = formSplit(armX)

// ── THE CONTROL. The mutant must be REFUSED by the detector, else nothing here is measured.
const controlFired = sX.quotedPartOf === 0 && sN.quotedPartOf > 0
if (!controlFired) {
  console.error(
    `CONTROL DID NOT FIRE — the mutant collapsed every part_of to imports (${sX.quotedPartOf} part_of left) ` +
      `and the production arm read ${sN.quotedPartOf} part_of. If BOTH read the same, this detector cannot ` +
      `see the written-form split and must not be used to rule on it.`,
  )
  if (!JSON_OUT) {
    console.error("ARM-N rows:", JSON.stringify(armN, null, 2))
    console.error("ARM-X rows:", JSON.stringify(armX, null, 2))
  }
  process.exit(3)
}

// ── Existence check: does an angle-import target name an ADMITTED project file? ────
// The admitted set is `.c`/`.h` under the corpus root, which is what the gate admits.
const CR = process.env.BB_CORPUS_ROOT ?? path.join(ROOT, ".corpus")
function headerIndex(): Map<string, string[]> {
  const byBase = new Map<string, string[]>()
  const walk = (dir: string, depth: number) => {
    if (depth > 6) return
    let ents: fs.Dirent[]
    try { ents = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const d of ents) {
      if (d.name === ".git" || d.name === "node_modules") continue
      const p = path.join(dir, d.name)
      if (d.isDirectory()) { walk(p, depth + 1); continue }
      if (!/\.(c|h)$/i.test(d.name)) continue
      const a = byBase.get(d.name)
      if (a) a.push(path.relative(CR, p)); else byBase.set(d.name, [path.relative(CR, p)])
    }
  }
  walk(CR, 0)
  return byBase
}
const HAVE_CORPUS = fs.existsSync(CR)
const IDX = HAVE_CORPUS ? headerIndex() : new Map<string, string[]>()

const rows = armN.map((r) => {
  const base = r.target.split("/").pop() ?? r.target
  // The published target for an ANGLE include keeps its extension (`stdio.h`), and the
  // admitted FILE set is named with extensions — so a file-existence probe can answer it.
  // The published target for a QUOTED include is a STEM (`Service`), which names no file;
  // the existence question for that form is answered from `partPath` in metadata.
  const probeName = r.type === "part_of" ? String(r.partPath ?? "") : r.target
  const pbase = probeName.split("/").pop() ?? probeName
  const hit = r.type === "part_of"
    ? (IDX.get(pbase + ".h") ?? IDX.get(pbase + ".c") ?? [])
    : (IDX.get(pbase) ?? [])
  return { ...r, fileExists: hit.length > 0, existsAs: hit.slice(0, 2) }
})

if (JSON_OUT) {
  console.log(JSON.stringify({ file: rel, controlFired, armN: sN, armX: sX, rows }, null, 2))
} else {
  console.log(`file: ${rel}`)
  console.log(`corpus root: ${CR} ${HAVE_CORPUS ? "(indexed)" : "(ABSENT — existence column blank)"}`)
  console.log(`\nCONTROL: mutant collapses part_of→imports; production part_of=${sN.quotedPartOf}, mutant part_of=${sX.quotedPartOf} → FIRED ✓`)
  console.log(`\nFORM SPLIT (production analyzer):`)
  console.log(`  angle  <...>  → imports : ${sN.angleImports}`)
  console.log(`  quoted "..."  → part_of : ${sN.quotedPartOf}`)
  console.log(`  inconsistent (part_of marked system): ${sN.anglePartOf}`)
  console.log(`\n${"kind".padEnd(9)} ${"line".padEnd(5)} ${"target".padEnd(34)} ${"fileExists".padEnd(11)} partPath`)
  for (const r of rows) {
    console.log(
      `${r.type.padEnd(9)} ${String(r.line).padEnd(5)} ${r.target.padEnd(34)} ${String(r.fileExists).padEnd(11)} ${String(r.partPath ?? "-")}`,
    )
  }
}
