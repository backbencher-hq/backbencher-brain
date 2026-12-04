/**
 * SCALA WHOLE-POPULATION DRIVER — attributable, gapless, per-slice.
 *
 * WHY THIS EXISTS AND WHY IT IS NOT `chunked-incoming.cjs`. The shared runner sums the 14 COUNTERS
 * of each repo's TABLE 1 TOTAL row, which answers "how many edges, how many unclassified". It does
 * NOT carry the per-type row, so it cannot answer the question this lane actually has to rule on:
 * WHICH of the 14 kinds holds the residual. Re-running the gate's `--json` by hand per repo would
 * attribute the numbers to a command nobody else can reproduce; this driver makes the invocation,
 * the slice bounds and the sum all explicit and checkable.
 *
 * TWO PROPERTIES IT MUST KEEP, AND BOTH ARE CHECKED RATHER THAN INTENDED:
 *
 *  1. THE POPULATION IS THE DECLARED ONE — `index=no`. Every slice is invoked WITHOUT `--index`,
 *     because `validation/m14/instruments/scala/incoming-declaration.json` declares
 *     `index=no` and an indexed run is a DIFFERENT population (clause 3 refuses it).
 *
 *  2. THE SLICES TILE THE POPULATION — each invocation passes BOTH `maxFiles` AND `--offset=`,
 *     which the gate treats as a contiguous slice (`discoverFiles`: `found.slice(offset, offset+n)`,
 *     NOT a stride). A stride leaves gaps and a gap makes the sum a sample wearing a population's
 *     clothes. The driver asserts `parsed == admitted` per repo, so a lossy tile is REFUSED rather
 *     than summed.
 *
 * Usage: node script/m14/tmp/scala-whole-run.mjs <outFile> [--width N]
 */
import { execFileSync } from "node:child_process"
import { readdirSync, existsSync, writeFileSync } from "node:fs"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname, "..", "..", "..")
const CR = process.env.BB_CORPUS_ROOT
if (!CR) { console.error("BB_CORPUS_ROOT is not set — refusing to guess a corpus"); process.exit(2) }
const outFile = process.argv[2]
const widthArg = process.argv.indexOf("--width")
const WIDTH = widthArg >= 0 ? Number(process.argv[widthArg + 1]) : 1000
if (!outFile) { console.error("usage: scala-whole-run.mjs <outFile> [--width N]"); process.exit(2) }
if (!Number.isInteger(WIDTH) || WIDTH < 100) { console.error("width must be an integer >= 100"); process.exit(2) }

const EXTS = ["scala", "sbt", "sc"]
const LANG = "scala"
// THE 14 KINDS IN TABLE 1's OWN ORDER — the gate prints one row per type, and this parser reads the
// row by its label, never by its position, so a column reorder breaks the parse instead of the meaning.
const TYPES = ["calls", "uses", "contains", "imports", "references", "exports", "extends",
  "implements", "overrides", "instantiates", "decorates", "renders", "mixes_in", "part_of"]
const COLS = ["edges", "resolved", "collRes", "amb", "ambKind", "unres", "extOK", "extQ", "extFAIL",
  "bindOK", "bindQ", "bindFAIL", "causeOK", "causeFAIL"]

const repos = []
for (const name of readdirSync(CR).sort()) {
  const dir = path.join(CR, name)
  if (!existsSync(path.join(dir, ".git"))) continue
  let files = []
  try {
    files = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 })
      .split("\0").filter(Boolean)
  } catch { continue }
  const n = files.filter((f) => EXTS.some((e) => f.toLowerCase().endsWith("." + e))).length
  if (n > 0) repos.push({ name, files: n })
}

const slices = []
const failures = []
for (const r of repos) {
  const offsets = []
  for (let off = 0; off < Math.max(r.files, 1); off += WIDTH) offsets.push(off)
  let repoParsed = 0, repoSampled = 0, repoCorpusTotal = 0, repoDegraded = 0
  const rows = Object.fromEntries(TYPES.map((t) => [t, Object.fromEntries(COLS.map((c) => [c, 0]))]))
  let repoEdgeSum = 0
  for (const off of offsets) {
    const args = ["tsx", "script/m14/incoming-gate.ts", LANG, EXTS.join(","), String(WIDTH),
      `--repo=${r.name}`, `--offset=${off}`]
    let out = ""
    try {
      out = execFileSync("npx", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 512 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] })
    } catch (e) {
      out = typeof e?.stdout === "string" ? e.stdout : ""
      const err = typeof e?.stderr === "string" ? e.stderr : ""
      if (!out.includes("TABLE 1")) { failures.push({ repo: r.name, offset: off, why: "no TABLE 1", err: err.slice(-400) }); continue }
    }
    // THE DEGRADED LINE IS THE RUN'S OWN SENTENCE, read from the same stdout the table came from.
    const deg = out.match(/degraded \(regex fallback\):\s*(\d+)/)
    const parsedM = out.match(/parse failures:\s*(\d+)\s+degraded/)
    // `population: <parsed> parsed of <sampled> sampled (corpus has <total> .<exts> files across <n> repos; ...)`
    const popM = out.match(/population:\s*(\d+) parsed of\s*(\d+) sampled \(corpus has\s*(\d+)/)
    if (deg) repoDegraded += Number(deg[1])
    const sliceRows = {}
    for (const line of out.split("\n")) {
      const t = line.trim().split(/\s+/)
      if (t.length !== COLS.length + 1) continue
      if (!TYPES.includes(t[0])) continue
      const nums = t.slice(1).map((x) => Number(x.replace(/,/g, "")))
      if (nums.some((n) => !Number.isFinite(n))) continue
      sliceRows[t[0]] = Object.fromEntries(COLS.map((c, i) => [c, nums[i]]))
    }
    // TABLE 1's own TOTAL row is the cross-check on the per-type sum.
    const totLine = out.split("\n").map((l) => l.trim()).find((l) => l.startsWith("TOTAL") && l.split(/\s+/).length === 15)
    let sliceTotalEdges = null
    if (totLine) sliceTotalEdges = Number(totLine.split(/\s+/)[1].replace(/,/g, ""))
    for (const [t, row] of Object.entries(sliceRows)) for (const c of COLS) rows[t][c] += row[c]
    const sum = Object.values(sliceRows).reduce((a, row) => a + row.edges, 0)
    if (sliceTotalEdges !== null && sliceTotalEdges !== sum) {
      failures.push({ repo: r.name, offset: off, why: `per-type edges ${sum} != TOTAL row ${sliceTotalEdges}` })
    }
    repoEdgeSum += sliceTotalEdges ?? sum
    slices.push({
      repo: r.name, offset: off, width: WIDTH,
      parsed: popM ? Number(popM[1]) : null, sampled: popM ? Number(popM[2]) : null,
      corpusTotal: popM ? Number(popM[3]) : null,
      degraded: deg ? Number(deg[1]) : null, parseFailures: parsedM ? Number(parsedM[1]) : null,
      totalEdges: sliceTotalEdges, types: sliceRows,
    })
    if (popM) { repoParsed += Number(popM[1]); repoSampled += Number(popM[2]); repoCorpusTotal = Number(popM[3]) }
  }
  const typeSum = Object.values(rows).reduce((a, row) => a + row.edges, 0)
  if (typeSum !== repoEdgeSum) failures.push({ repo: r.name, why: `repo per-type sum ${typeSum} != TOTAL-row sum ${repoEdgeSum}` })
  // THE TILING CHECK — a slice path that dropped or repeated files would show up here and NOWHERE else.
  if (repoCorpusTotal > 0 && repoSampled !== repoCorpusTotal) failures.push({ repo: r.name, why: `slices sampled ${repoSampled} != the repo's admitted ${repoCorpusTotal} — the slices do NOT tile the population` })
  if (repoParsed !== repoSampled) failures.push({ repo: r.name, why: `parsed ${repoParsed} != sampled ${repoSampled} — a file did not parse` })
  const all = Object.fromEntries(COLS.map((c) => [c, Object.values(rows).reduce((a, row) => a + row[c], 0)]))
  slices.push({ repo: r.name, __repoSummary: true, files: r.files, slices: offsets.length, parsed: repoParsed, sampled: repoSampled, corpusTotal: repoCorpusTotal, degraded: repoDegraded, types: rows, totals: all })
}

const perType = {}
for (const t of TYPES) {
  perType[t] = Object.fromEntries(COLS.map((c) => [c, slices.filter((s) => !s.__repoSummary).reduce((a, s) => a + (s.types?.[t]?.[c] ?? 0), 0)]))
}
const totals = Object.fromEntries(COLS.map((c) => [c, Object.values(perType).reduce((a, row) => a + row[c], 0)]))
const residual = totals.amb + totals.unres
const degradedTotal = slices.filter((s) => !s.__repoSummary).reduce((a, s) => a + (s.degraded ?? 0), 0)
const parsedTotal = slices.filter((s) => s.__repoSummary).reduce((a, s) => a + s.parsed, 0)
const admittedTotal = slices.filter((s) => s.__repoSummary).reduce((a, s) => a + s.corpusTotal, 0)

const result = {
  instrument: "script/m14/tmp/scala-whole-run.mjs",
  lang: LANG, exts: EXTS.join(","), width: WIDTH,
  arm: "index=no (the declaration's own population)",
  corpusRoot: "BB_CORPUS_ROOT",
  repos: repos.length, slices: slices.filter((s) => !s.__repoSummary).length,
  parsed: parsedTotal, admitted: admittedTotal,
  degraded: degradedTotal,
  totals, residual,
  perType, failures, slices,
}
writeFileSync(outFile, JSON.stringify(result, null, 2))
console.log(`${LANG}: ${repos.length} repo(s), ${result.slices} slice(s), parsed ${parsedTotal}/${admittedTotal}, degraded ${degradedTotal}`)
console.log(`edges ${totals.edges}  resolved ${totals.resolved}  amb ${totals.amb}  unres ${totals.unres}  residual ${residual}  extFAIL ${totals.extFAIL}  causeOK ${totals.causeOK}  causeFAIL ${totals.causeFAIL}`)
for (const t of TYPES) {
  const r = perType[t]
  console.log(`  ${t.padEnd(13)} edges ${String(r.edges).padStart(7)}  resolved ${String(r.resolved).padStart(7)}  amb ${String(r.amb).padStart(6)}  unres ${String(r.unres).padStart(6)}  extOK ${String(r.extOK).padStart(5)} ext? ${r.extQ} extFAIL ${r.extFAIL}`)
}
if (failures.length) { console.log(`FAILURES ${failures.length}`); for (const f of failures.slice(0, 10)) console.log("  ", JSON.stringify(f)); process.exit(1) }
process.exit(degradedTotal > 0 ? 3 : 0)
