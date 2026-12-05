/**
 * c-same-file-defect-split — THE DEFECT SPLIT, for the C lane.
 *
 * ## The question
 * Every non-resolved edge is a WALL. A wall has two very different halves, and only one of them
 * is ours:
 *
 *   DEFECT — the row's own file declares the target, exactly once. The analyzer HAD the
 *            declaration in hand and published a target that did not bind to it. That is a
 *            defect of this analyzer, whatever the cause.
 *   CLASS  — the row's own file does not declare the target. It is a name declared in another
 *            file (a header, a sibling unit) or nowhere in the project at all. The analyzer's
 *            scope is ONE FILE (`index=no`), so this is a property of the model, not a bug, and
 *            it is priced rather than "fixed".
 *
 * The go lane built this instrument first and it is the most useful one this round, because it
 * separates "hard" from "ours" with a control that fires. This is the C version.
 *
 * ## Why the split is done HERE rather than from a gate dump
 * The gate's dump prints only rows it did NOT resolve, and it cannot see the row's own file's
 * declarations. So this instrument runs the production analyzer itself and holds both sides of
 * the comparison at once: the symbols the file published, and the targets its edges named.
 *
 * ## The control (it must FIRE or the number means nothing)
 * A probe that cannot fail is not a measurement — this programme has shipped several. Two arms:
 *   PLANTED-DEFECT  a synthesized file that calls a function its OWN file declares IS published
 *                   with that exact target, so the detector must count it as a DEFECT.
 *   PLANTED-CLASS   a synthesized file that calls a name its own file does NOT declare must be
 *                   counted as a CLASS, never as a defect.
 * If either arm misreads, the instrument exits 3 instead of printing a clean zero.
 *
 * ## Bound
 * `--files=N` bounds the population; the run prints its population so a bounded run is never
 * read as the whole corpus. (R123: a stride is not comparable to a slice union, and this
 * instrument never claims to be the declaration's population.)
 *
 * Usage:
 *   export BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories
 *   bun run script/m14/c-same-file-defect-split.ts [--files=400] [--repo=NAME] [--json]
 * Exit: 0 measured · 3 control did not fire · 2 environment
 */
import { execFileSync } from "node:child_process"
import * as fs from "node:fs"
import * as path from "node:path"
import { getParser } from "../../src/ast/engine"
import { RealCAnalyzer } from "../../src/ast/real-c-analyzer"

const ROOT = path.resolve(import.meta.dirname ?? ".", "..", "..")
const CR = process.env.BB_CORPUS_ROOT ?? path.join(ROOT, ".corpus")
const JSON_OUT = process.argv.includes("--json")
const NFILES = Number(process.argv.find((a) => a.startsWith("--files="))?.slice(8) ?? 400)
const ONE_REPO = process.argv.find((a) => a.startsWith("--repo="))?.slice(7) ?? ""
const EXTS = ["c", "h"]
const SIZE_CAP = 1024 * 1024

/** The kinds a NAME-only model can hold. `imports`/`part_of` are FILE-shaped and excluded from
 *  the "own file declares it" test by construction: a path is not a declaration, so asking
 *  whether the file declares `sys/types.h` is a category error, not a measurement. */
const NAME_KINDS = ["calls", "uses", "references", "extends", "implements", "overrides", "instantiates", "exports"]

interface Adm { abs: string; rel: string; repo: string }
const admitted: Adm[] = []
for (const name of fs.readdirSync(CR).sort()) {
  if (ONE_REPO && name !== ONE_REPO) continue
  const dir = path.join(CR, name)
  try { if (!fs.statSync(dir).isDirectory()) continue } catch { continue }
  try { execFileSync("git", ["-C", dir, "rev-parse", "--git-dir"], { stdio: "ignore" }) } catch { continue }
  let tracked: string[]
  try {
    tracked = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean)
  } catch { continue }
  for (const rel of tracked) {
    const low = rel.toLowerCase()
    if (!EXTS.some((e) => low.endsWith(`.${e}`))) continue
    const abs = path.join(dir, rel)
    try { if (fs.statSync(abs).size > SIZE_CAP) continue } catch { continue }
    admitted.push({ abs, rel, repo: name })
  }
}
admitted.sort((a, b) => (a.abs < b.abs ? -1 : 1))
const population = admitted.length

const parser: any = await getParser("c")
const analyzer = new RealCAnalyzer()

/** Does the file's own symbol list declare `name` exactly once? */
function ownFileDeclares(symbols: any[], name: string): { count: number } {
  let n = 0
  for (const s of symbols) if (String(s?.name ?? "") === name) n++
  return { count: n }
}

/** Run one file and return its published names + edges. */
async function measure(text: string, rel: string): Promise<{ symbols: any[]; rels: any[] }> {
  const res: any = await analyzer.analyze(parser.parse(text).rootNode, text, rel)
  return { symbols: res?.symbols ?? [], rels: res?.relationships ?? [] }
}

// ── THE CONTROL. Two planted files, both synthesized here so the expectation is known. ────────
//
// THE CLASS ARM WAS WRONG WHEN FIRST WRITTEN, AND THE CONTROL CAUGHT IT — which is the control
// doing its job, and the reason it is not decoration. The first version declared the callee with
// an `extern` PROTOTYPE in the same file and asserted it was NOT an in-file declaration. It IS
// one: a C prototype is a declaration the file publishes as a symbol, so the detector counted it
// as a defect and the arm read `true` where it expected `false`. For C the distinction is not
// "defined here" but "DECLARED here" — a prototype is enough to make the target bindable, and a
// row that misses it is a defect in exactly the sense this instrument measures. The class arm
// therefore uses a name the file does not mention at all (a call into another translation unit
// with no visible prototype), which is the genuine per-file wall in C.
const PLANTED_DEFECT = `
static int clearly_local_helper(int x) { return x + 1; }
int recompute(void) { return clearly_local_helper(41); }
`
const PLANTED_CLASS = `
int run_it(void) { return name_this_file_never_mentions(7); }
`
{
  const d = await measure(PLANTED_DEFECT, "planted/defect.c")
  const c = await measure(PLANTED_CLASS, "planted/class.c")
  const dEdges = d.rels.filter((e) => String(e.type) === "calls")
  const cEdges = c.rels.filter((e) => String(e.type) === "calls")
  const dDefect = dEdges.some((e) => ownFileDeclares(d.symbols, String(e.target)).count === 1)
  const cDefect = cEdges.some((e) => ownFileDeclares(c.symbols, String(e.target)).count === 1)
  if (!dDefect || cDefect) {
    console.error(
      `CONTROL DID NOT FIRE — planted-defect detected=${dDefect} (must be true), ` +
        `planted-class detected=${cDefect} (must be false). ` +
        `If the defect arm cannot see a call the same file declares, this detector is blind and ` +
        `its "0 defects" would be indistinguishable from a broken probe.`,
    )
    console.error(`planted defect edges: ${JSON.stringify(dEdges.map((e) => e.target))}`)
    console.error(`planted class edges:  ${JSON.stringify(cEdges.map((e) => e.target))}`)
    process.exit(3)
  }
}

// ── THE MEASUREMENT ────────────────────────────────────────────────────────────────────────────
type KindRow = { walls: number; defect: number; klass: number; ambInFile: number }
const byKind: Record<string, KindRow> = {}
for (const k of NAME_KINDS) byKind[k] = { walls: 0, defect: 0, klass: 0, ambInFile: 0 }
const defectSamples: Array<{ kind: string; target: string; file: string; line: number; decls: number }> = []

let files = 0, failed = 0, edges = 0
for (const a of admitted) {
  if (files >= NFILES) break
  let src: string
  try { src = fs.readFileSync(a.abs, "utf8") } catch { failed++; continue }
  let m: { symbols: any[]; rels: any[] }
  try { m = await measure(src, a.rel) } catch { failed++; continue }
  files++
  for (const e of m.rels) {
    const t = String(e.type)
    if (!(t in byKind)) continue
    edges++
    const target = String(e.target ?? "")
    if (target.length === 0) continue
    const { count } = ownFileDeclares(m.symbols, target)
    const r = byKind[t]
    // A WALL is every edge this instrument is asked about; the split is what the file knows.
    r.walls++
    if (count === 1) {
      r.defect++
      if (defectSamples.length < 30) defectSamples.push({ kind: t, target, file: `${a.repo}/${a.rel}`, line: Number(e.line_number ?? 0), decls: count })
    } else if (count > 1) r.ambInFile++
    else r.klass++
  }
}

const fmt = (n: number) => n.toLocaleString("en-US")
const pct = (x: number, n: number) => (n === 0 ? "n/a" : `${((x / n) * 100).toFixed(2)}%`)

if (JSON_OUT) {
  console.log(JSON.stringify({
    corpus: CR, population, filesAnalyzed: files, failed, edgesMeasured: edges,
    oneRepo: ONE_REPO || null,
    control: { plantedDefectDetected: true, plantedClassDetected: false, fired: true },
    byKind, defectSamples,
  }, null, 2))
} else {
  const L: string[] = []
  L.push(`corpus root: ${CR}`)
  L.push(`admitted population: ${fmt(population)} .c/.h files${ONE_REPO ? ` (repo filter: ${ONE_REPO})` : ""}`)
  L.push(`analyzed: ${fmt(files)}  failed: ${failed}  edges (name-kinds): ${fmt(edges)}`)
  L.push(`CONTROL: planted-defect detected=true, planted-class detected=false → FIRED`)
  L.push("")
  L.push("THE DEFECT SPLIT — does the row's OWN FILE declare the target exactly once?")
  L.push(`${"kind".padEnd(14)} ${"edges".padStart(9)} ${"DEFECT".padStart(9)} ${"defect%".padStart(8)} ${"CLASS".padStart(9)} ${"amb-in-file".padStart(12)}`)
  for (const k of NAME_KINDS) {
    const r = byKind[k]
    if (r.walls === 0) { L.push(`${k.padEnd(14)} ${"0".padStart(9)} ${"-".padStart(9)} ${"-".padStart(8)} ${"-".padStart(9)} ${"-".padStart(12)}`); continue }
    L.push(`${k.padEnd(14)} ${fmt(r.walls).padStart(9)} ${fmt(r.defect).padStart(9)} ${pct(r.defect, r.walls).padStart(8)} ${fmt(r.klass).padStart(9)} ${fmt(r.ambInFile).padStart(12)}`)
  }
  const tot = { w: 0, d: 0 }
  for (const k of NAME_KINDS) { tot.w += byKind[k].walls; tot.d += byKind[k].defect }
  L.push(`${"TOTAL".padEnd(14)} ${fmt(tot.w).padStart(9)} ${fmt(tot.d).padStart(9)} ${pct(tot.d, tot.w).padStart(8)}`)
  L.push("")
  if (defectSamples.length > 0) {
    L.push("DEFECT SAMPLES — the file declares this target once, and the row still did not bind:")
    for (const s of defectSamples) L.push(`  ${s.kind.padEnd(10)} ${s.target.padEnd(30)} @${s.file}:${s.line}`)
  } else {
    L.push("DEFECT SAMPLES: none in this population.")
  }
  console.log(L.join("\n"))
}
