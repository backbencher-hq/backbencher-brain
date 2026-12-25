/**
 * c-wall-defect-split — THE DEFECT SPLIT for the C lane's WALLS, joined from two honest halves.
 *
 * ## What a "wall" is, and the mistake this instrument's first version made
 * A wall is an edge the arbiter did NOT resolve — a row the gate classified `ambiguous` or
 * `unresolved`. The first version of this instrument counted EVERY edge the analyzer published
 * and asked "does the file declare this target?" — and reported 25% defects. That number was
 * meaningless: an edge whose own file declares the target is exactly the edge that RESOLVES, so
 * it is not a wall at all. Measuring the split over edges instead of over WALLS made the
 * instrument answer a question nobody asked, and it looked like a big finding.
 *
 * So the wall set comes from the GATE'S OWN VERDICT and nothing else:
 *
 *   npx tsx script/m14/incoming-gate.ts c c,h <maxFiles> --dump     (BB_DUMP_LIMIT lifted)
 *
 * `--dump` prints one TSV row per NON-RESOLVED edge — `DUMP · label · outcome · target ·
 * srcFile:line · …`. The gate resolves against BOTH the file's own declarations and the
 * project's, so its wall set is the one the declaration's numbers are about. This instrument is
 * a JOIN over that file, not a second opinion about resolution:
 *
 *   DEFECT          the row's own file declares the target exactly once — the analyzer published
 *                   a target its own file could have bound, and the arbiter still could not. This
 *                   is ours. (The arbiter's own-file tie-break means such a row normally DOES
 *                   resolve, so a defect here is a real disagreement worth naming.)
 *   CLASS-amb-in    the file declares it more than once (two entities under one spelling: a
 *                   prototype beside a definition, a tag reused) — C's namespace, not a bug.
 *   CLASS-cross     the file does not declare it; another file in the project might.
 *   CLASS-none      nothing in the project declares it — a foreign symbol, priced not fixed.
 *
 * `imports`/`part_of` are FILE-shaped (a path is not a declaration), so they are reported as
 * their own line and never fed the "own file declares it" test — that question is a category
 * error for them, and pretending otherwise is how a class gets mislabelled a defect.
 *
 * ## The control (must FIRE or nothing here counts)
 * The dump is synthesized for the control from files whose declarations are known, and the
 * detector must place one planted wall in DEFECT and one in CLASS-none. If it cannot separate
 * them, it exits 3 rather than printing a clean zero.
 *
 * Usage:
 *   export BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories
 *   bun run script/m14/c-wall-defect-split.ts <dump-file> [--json]
 * Exit: 0 measured · 3 control did not fire · 2 usage
 */
import * as fs from "node:fs"
import * as path from "node:path"
import { getParser } from "../../src/ast/engine"
import { RealCAnalyzer } from "../../src/ast/real-c-analyzer"
// THE ROUTER IS THE POPULATION'S, NOT THIS INSTRUMENT'S.
//
// `admitByExtension` admits a `.h` file by EXTENSION, but `parseFile` then hands it to an
// analyzer chosen by CONTENT (`detectLanguageFromPath` + the head sniff): `snappy.h` and
// `assembler_x64.h` are C++, `cholmod.h` is C. The first version of this instrument bypassed
// that and ran `RealCAnalyzer` on every `.h` — so it was reading a C analyzer's guess at C++
// source and then reporting the guess as a C defect. MEASURED, and it is why this import
// exists: the 42 "calls DEFECTs" it reported were all in `assembler_x64.h`, a C++ file whose
// constructor `Address(...)` the C grammar mis-read as a function named `ASSERT`. A defect in
// this instrument, reported as a defect in the lane.
import { detectLanguageFromPath } from "../../src/ast/language-detection"

const ROOT = path.resolve(import.meta.dirname ?? ".", "..", "..")
const JSON_OUT = process.argv.includes("--json")
const DUMP = process.argv.slice(2).find((a) => !a.startsWith("--"))
if (!DUMP || !fs.existsSync(DUMP)) {
  console.error("usage: bun run script/m14/c-wall-defect-split.ts <dump-file> [--json]")
  process.exit(2)
}

const NAME_KINDS = new Set(["calls", "uses", "references", "extends", "implements", "overrides", "instantiates", "exports"])
const FILE_KINDS = new Set(["imports", "part_of"])

interface Wall { kind: string; outcome: string; target: string; file: string; line: number }
const walls: Wall[] = []
let dumpRows = 0
for (const line of fs.readFileSync(DUMP, "utf8").split("\n")) {
  if (!line.startsWith("DUMP\t")) continue
  const p = line.split("\t")
  dumpRows++
  const loc = p[4] ?? ""
  const i = loc.lastIndexOf(":")
  walls.push({
    kind: p[1] ?? "", outcome: p[2] ?? "", target: p[3] ?? "",
    file: i > 0 ? loc.slice(0, i) : loc, line: i > 0 ? Number(loc.slice(i + 1)) : 0,
  })
}

const parser: any = await getParser("c")
const analyzer = new RealCAnalyzer()
/** per-file published symbol counts, computed once per file the dump names */
const declCache = new Map<string, Map<string, number>>()
async function declsOf(absFile: string): Promise<Map<string, number>> {
  const hit = declCache.get(absFile)
  if (hit) return hit
  const counts = new Map<string, number>()
  try {
    const src = fs.readFileSync(absFile, "utf8")
    // ROUTE First: only a file whose CONTENT router answer is `c` is this lane's to judge.
    // A `.h` that sniffs as cpp is the cpp lane's row, and running the C grammar over it
    // manufactures "defects" that belong to nobody (see the header).
    const routed = detectLanguageFromPath(absFile, src)
    if (routed !== "c") { declCache.set(absFile, counts); return counts }
    if (src.length <= 1024 * 1024) {
      const res: any = await analyzer.analyze(parser.parse(src).rootNode, src, absFile)
      for (const s of (res?.symbols ?? []) as any[]) {
        const n = String(s?.name ?? "")
        if (n.length > 0) counts.set(n, (counts.get(n) ?? 0) + 1)
      }
    }
  } catch { /* unreadable: the file answers nothing, which is the CLASS-none reading */ }
  declCache.set(absFile, counts)
  return counts
}

type Row = { walls: number; defect: number; ambInFile: number; cross: number; none: number }
const mk = (): Row => ({ walls: 0, defect: 0, ambInFile: 0, cross: 0, none: 0 })
const byKind = new Map<string, Row>()
const defectSamples: Array<{ kind: string; target: string; file: string; line: number }> = []

function bump(kind: string): Row {
  let r = byKind.get(kind)
  if (!r) { r = mk(); byKind.set(kind, r) }
  return r
}

for (const w of walls) {
  const r = bump(w.kind)
  r.walls++
  if (FILE_KINDS.has(w.kind)) continue   // a path is not a declaration — never a defect here
  const counts = await declsOf(w.file)
  const n = counts.get(w.target) ?? 0
  if (n === 1) {
    r.defect++
    if (defectSamples.length < 30) defectSamples.push({ kind: w.kind, target: w.target, file: w.file, line: w.line })
  } else if (n > 1) r.ambInFile++
  else r.cross++                          // declared elsewhere or nowhere; split below is not this one's to make
}

// ── CONTROL: two synthesized walls, one that the own file declares once, one it does not. ──
{
  const DECL = `static int control_local_once(int x){return x;}\nint control_use(void){return control_local_once(1);}\n`
  const NO_DECL = `int control_use2(void){return control_absent_name(1);}\n`
  const tmp = path.join(ROOT, "tmp", "c-lane3")
  fs.mkdirSync(tmp, { recursive: true })
  const a = path.join(tmp, "ctl-declared.c")
  const b = path.join(tmp, "ctl-absent.c")
  fs.writeFileSync(a, DECL)
  fs.writeFileSync(b, NO_DECL)
  const da = await declsOf(a)
  const db = await declsOf(b)
  const defectArm = (da.get("control_local_once") ?? 0) === 1
  const classArm = (db.get("control_absent_name") ?? 0) === 0
  fs.unlinkSync(a); fs.unlinkSync(b)
  declCache.delete(a); declCache.delete(b)
  if (!defectArm || !classArm) {
    console.error(`CONTROL DID NOT FIRE — own-file-declares arm=${defectArm} (must be true), absent arm=${classArm} (must be true).`)
    process.exit(3)
  }
}

const fmt = (n: number) => n.toLocaleString("en-US")
const pct = (x: number, n: number) => (n === 0 ? "n/a" : `${((x / n) * 100).toFixed(2)}%`)
const order = [...byKind.keys()].sort()

if (JSON_OUT) {
  console.log(JSON.stringify({ dump: DUMP, dumpRows, walls: walls.length, byKind: Object.fromEntries(byKind), defectSamples }, null, 2))
} else {
  const L: string[] = []
  L.push(`dump: ${DUMP}`)
  L.push(`DUMP rows in the file: ${fmt(dumpRows)}  parsed walls: ${fmt(walls.length)}`)
  L.push(`CONTROL: own-file arm fired, absent arm fired → FIRED`)
  if (dumpRows > walls.length) L.push(`WARNING: ${dumpRows - walls.length} row(s) did not parse as DUMP TSV — read the file, not this table.`)
  L.push("")
  L.push("THE WALL SPLIT — of the rows the arbiter did NOT resolve, does the row's own file declare the target?")
  L.push(`${"kind".padEnd(14)} ${"walls".padStart(9)} ${"DEFECT".padStart(9)} ${"defect%".padStart(8)} ${"amb-in-file".padStart(12)} ${"not-in-file".padStart(12)}`)
  let tw = 0, td = 0
  for (const k of order) {
    const r = byKind.get(k)!
    tw += r.walls; td += r.defect
    L.push(`${k.padEnd(14)} ${fmt(r.walls).padStart(9)} ${fmt(r.defect).padStart(9)} ${pct(r.defect, r.walls).padStart(8)} ${fmt(r.ambInFile).padStart(12)} ${fmt(r.cross).padStart(12)}`)
  }
  L.push(`${"TOTAL".padEnd(14)} ${fmt(tw).padStart(9)} ${fmt(td).padStart(9)} ${pct(td, tw).padStart(8)}`)
  L.push("")
  if (defectSamples.length > 0) {
    L.push("DEFECT SAMPLES (own file declares the wall's target exactly once):")
    for (const s of defectSamples) L.push(`  ${s.kind.padEnd(10)} ${s.target.padEnd(34)} @${s.file}:${s.line}`)
  } else L.push("DEFECT SAMPLES: none.")
  console.log(L.join("\n"))
}
