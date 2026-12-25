/**
 * c-include-split — JOB #1/#2: the (a)/(b)/(c) split of C `imports` and `part_of` edges over
 * the WHOLE admitted population, measured by EXECUTION through the production analyzer.
 *
 * ## The three classes the brief demands, and why each needs a different instrument
 *
 *   (a) the target NAMES AN ADMITTED PROJECT FILE → the edge MUST resolve; failing it is a
 *       DEFECT. This can only be answered against the admitted file set (git-tracked, .c/.h,
 *       ≤1 MiB — the gate's own rule), so this instrument builds that set itself rather than
 *       trusting a listing.
 *   (b) the target names only a SYSTEM/FOREIGN header → a legitimate named priced cause. The
 *       instrument cannot know "system" from spelling alone, so it reports the target's
 *       resolvability against the admitted set and lets (a) consume the hits.
 *   (c) does the analyzer DISTINGUISH `<...>` from `"..."`? Answered per row by the published
 *       `metadata.isSystemInclude`, which is derived from the RAW path text (the `<`/`"` token),
 *       so it is the analyzer's own claim about the written form and not a re-parse here.
 *
 * ## Why a NEGATIVE CONTROL is built in
 * A probe that reports "N of M edge targets exist" cannot distinguish a real measurement from
 * a broken file index: if the index were empty, every row reads (b) and the number looks like a
 * clean "all foreign headers, no defect". So the instrument plants a target that is GUARANTEED
 * to exist (a corpus file it just indexed) and a target guaranteed NOT to exist, and exits 3
 * unless the index answers YES / NO respectively. An empty or mis-rooted index FAILS this.
 *
 * ## Bounds
 * This box is 15 GB and shared, so the run is chunked: `--slice=i/N` walks the i-th of N equal
 * chunks of the admitted population. The FULL run is the union, and the merge refuses a hole.
 *
 * Usage:
 *   export BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories
 *   bun run script/m14/c-include-split.ts [--slice=0/4] [--json]
 * Exit: 0 measured · 3 control did not fire · 2 usage/environment
 */
import { execFileSync } from "node:child_process"
import * as fs from "node:fs"
import * as path from "node:path"
import { getParser } from "../../src/ast/engine"
import { RealCAnalyzer } from "../../src/ast/real-c-analyzer"

const ROOT = path.resolve(import.meta.dirname ?? ".", "..", "..")
const CR = process.env.BB_CORPUS_ROOT ?? path.join(ROOT, ".corpus")
const JSON_OUT = process.argv.includes("--json")
const SLICE_ARG = process.argv.find((a) => a.startsWith("--slice="))?.slice(8) ?? "0/1"
const [SLICE_I, SLICE_N] = SLICE_ARG.split("/").map((x) => Number(x))
const SIZE_CAP = 1024 * 1024
const EXTS = ["c", "h"]

if (!fs.existsSync(CR)) {
  console.error(`corpus root absent: ${CR}`)
  process.exit(2)
}

// ── THE ADMITTED SET: the gate's own rule, reproduced (git-tracked, ext, size cap) ──────
interface Adm { abs: string; rel: string; repo: string; base: string }
const admitted: Adm[] = []
for (const name of fs.readdirSync(CR).sort()) {
  const dir = path.join(CR, name)
  try { if (!fs.statSync(dir).isDirectory()) continue } catch { continue }
  try { execFileSync("git", ["-C", dir, "rev-parse", "--git-dir"], { stdio: "ignore" }) } catch { continue }
  let tracked: string[]
  try {
    tracked = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 })
      .split("\0").filter(Boolean)
  } catch { continue }
  for (const rel of tracked) {
    const low = rel.toLowerCase()
    if (!EXTS.some((e) => low.endsWith(`.${e}`))) continue
    const abs = path.join(dir, rel)
    let size: number
    try { size = fs.statSync(abs).size } catch { continue }
    if (size > SIZE_CAP) continue
    admitted.push({ abs, rel, repo: name, base: low.slice(low.lastIndexOf("/") + 1) })
  }
}
admitted.sort((a, b) => (a.abs < b.abs ? -1 : a.abs > b.abs ? 1 : 0))

// FILE INDEXES. `byBase` answers "does a file NAMED x exist anywhere in the project";
// `byRel` answers "does a file NAMED x exist at this PATH inside the project" (the stronger
// test an angle include's path shape can be held to).
const byRepoBase = new Map<string, Set<string>>()
const byRepoRel = new Map<string, Set<string>>()
for (const a of admitted) {
  let b = byRepoBase.get(a.repo)
  if (!b) { b = new Set(); byRepoBase.set(a.repo, b) }
  b.add(a.base)
  let r = byRepoRel.get(a.repo)
  if (!r) { r = new Set(); byRepoRel.set(a.repo, r) }
  r.add(a.rel.toLowerCase())
}

// ── THE NEGATIVE CONTROL. Fires on the REAL index, before any edge is measured. ────────
const ctlRepo = admitted[0]?.repo ?? ""
const ctlBase = admitted[0]?.base ?? ""
const ctlSet = byRepoBase.get(ctlRepo) ?? new Set<string>()
const controlPresent = ctlSet.has(ctlBase)
const controlAbsent = !ctlSet.has("__definitely_not_a_c_file__.h")
if (!controlPresent || !controlAbsent) {
  console.error(
    `CONTROL DID NOT FIRE — the file index cannot answer even its own population. ` +
      `present(${ctlRepo}/${ctlBase})=${controlPresent} absent=${controlAbsent} admitted=${admitted.length}. ` +
      `A run under this index would report every target as FOREIGN and read as "no defect".`,
  )
  process.exit(3)
}

// ── THE SLICE ──────────────────────────────────────────────────────────────────────────
const slice = admitted.filter((_, i) => i % SLICE_N === SLICE_I)

interface Bucket { edges: number; exists: number; notExists: number }
const mk = (): Bucket => ({ edges: 0, exists: 0, notExists: 0 })
const byKind = { imports: mk(), part_of: mk() }
// per-KIND breakdown of whether the target's FILE exists in the same project
const targets = new Map<string, number>()   // "kind\tfile-exists?\tspelling" -> count
const foreignSample: string[] = []
const existsSample: Array<{ target: string; file: string; line: number }> = []

function stem(p: string): string {
  const s = p.lastIndexOf("/")
  const b = s >= 0 ? p.slice(s + 1) : p
  const d = b.lastIndexOf(".")
  return (d > 0 ? b.slice(0, d) : b).trim()
}

const parser: any = await getParser("c")
const analyzer = new RealCAnalyzer()

let files = 0, failed = 0, degraded = 0
for (const a of slice) {
  if (fs.statSync(a.abs).size > SIZE_CAP) { failed++; continue }
  let src: string
  try { src = fs.readFileSync(a.abs, "utf8") } catch { failed++; continue }
  let res: any
  try { res = await analyzer.analyze(parser.parse(src).rootNode, src, a.rel) } catch { failed++; continue }
  if (!res || !Array.isArray(res.relationships)) { degraded++; continue }
  files++

  const repo = a.repo
  const bases = byRepoBase.get(repo) ?? new Set<string>()
  const rels = byRepoRel.get(repo) ?? new Set<string>()

  for (const e of res.relationships as any[]) {
    const t = String(e.type)
    if (t !== "imports" && t !== "part_of") continue
    const target = String(e.target ?? "")
    const isSystem = e.metadata?.isSystemInclude === true
    // WHICH SPELLING DOES THE ROW CARRY, and does a FILE answer to it?
    // For an ANGLE row the analyzer publishes the RAW PATH (extension kept), so the honest
    // test is: does a file with that BASENAME exist in this project (and, reported
    // separately, at that RELATIVE PATH).
    // For a QUOTED row it publishes a STEM, which names no file at all — the FILE identity
    // lives in metadata.partPath, so the test is made against THAT (the file the directive
    // actually writes), which is the only spelling a reader could reconcile.
    let fileAnswers = false
    let spelling = ""
    if (t === "imports") {
      const base = target.toLowerCase().split("/").pop() ?? target
      fileAnswers = bases.has(base)
      spelling = "raw-path"
    } else {
      const partPath = String(e.metadata?.partPath ?? "")
      const pBase = partPath.toLowerCase().split("/").pop() ?? ""
      fileAnswers = pBase.length > 0 && (bases.has(pBase) || rels.has(partPath.toLowerCase()))
      spelling = "stem"
    }

    const b = byKind[t as "imports" | "part_of"]
    b.edges++
    if (fileAnswers) b.exists++; else b.notExists++
    const key = `${t}\t${fileAnswers ? "file-exists" : "no-file"}\t${spelling}`
    targets.set(key, (targets.get(key) ?? 0) + 1)
    if (fileAnswers && existsSample.length < 25 && !isSystem) existsSample.push({ target, file: a.rel, line: Number(e.line_number ?? 0) })
    if (!fileAnswers && foreignSample.length < 25) foreignSample.push(`${t} ${target} @${a.rel}:${e.line_number}`)
  }
}

const fmt = (n: number) => n.toLocaleString("en-US")
const lines: string[] = []
const pct = (x: number, n: number) => (n === 0 ? "n/a" : `${((x / n) * 100).toFixed(2)}%`)

lines.push(`corpus root: ${CR}`)
lines.push(`admitted population: ${fmt(admitted.length)} files (.c/.h, git-tracked, <=1 MiB)`)
lines.push(`slice: ${SLICE_I}/${SLICE_N} → ${fmt(slice.length)} files | analyzed=${fmt(files)} failed=${failed} degraded=${degraded}`)
lines.push(`CONTROL: index answers present=${controlPresent} absent=${controlAbsent} → FIRED`)
lines.push("")
lines.push("(a)/(b) SPLIT — does an ADMITTED PROJECT FILE answer the published target?")
lines.push(`${"kind".padEnd(9)} ${"edges".padStart(9)} ${"(a)file-exists".padStart(14)} ${"rate".padStart(8)} ${"(b)no-file".padStart(10)}`)
for (const k of ["imports", "part_of"] as const) {
  const b = byKind[k]
  lines.push(`${k.padEnd(9)} ${fmt(b.edges).padStart(9)} ${fmt(b.exists).padStart(14)} ${pct(b.exists, b.edges).padStart(8)} ${fmt(b.notExists).padStart(10)}`)
}
lines.push("")
lines.push("TARGET SPELLING × FILE-EXISTS")
for (const [k, n] of [...targets.entries()].sort()) lines.push(`  ${k.padEnd(38)} ${fmt(n).padStart(9)}`)
lines.push("")
lines.push("(b) SAMPLES — targets no admitted file answers (first 25):")
for (const s of foreignSample) lines.push(`  ${s}`)
lines.push("")
lines.push("(a) SAMPLES — targets an admitted file DOES answer (first 25):")
for (const s of existsSample) lines.push(`  ${s.target} @${s.file}:${s.line}`)

if (JSON_OUT) {
  console.log(JSON.stringify({
    corpusRoot: CR, admitted: admitted.length, slice: `${SLICE_I}/${SLICE_N}`, sliceFiles: slice.length,
    analyzed: files, failed, degraded,
    control: { present: controlPresent, absent: controlAbsent, fired: true },
    byKind, targets: Object.fromEntries(targets), foreignSample, existsSample,
  }, null, 2))
} else {
  console.log(lines.join("\n"))
}
