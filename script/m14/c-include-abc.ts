/**
 * c-include-abc — the PROJECT-SCOPED A/B/C split of the C lane's `imports`/`part_of` rows.
 *
 * ## Why PROJECT-scoped, and the 10x mistake this file exists to avoid
 * The first attempt at this split on the cpp lane was REPO-GLOBAL: it asked "does a file with this
 * name exist anywhere in the corpus repository". That reads every project's files as if they
 * shared one namespace, so a header named `util.h` in project X made `#include "util.h"` in
 * project Y look resolved. Measured consequence: class B read 62% repo-globally and 6.3%
 * project-scoped — wrong by ~10x, in the direction that looks like a finding.
 *
 * A C `#include "x.h"` is resolved by the COMPILER, in the including file's own project. So every
 * question below is asked of the ROW'S OWN PROJECT and nothing else — the same scope
 * `incoming-gate.ts` resolves in (`WHERE s.project_id = ?`, the file's own checkout).
 *
 * ## The classes
 *   A_STEM_SYMBOL  the stem names a DECLARATION the project publishes (the target can bind)
 *   B_FILE_ONLY    the stem names a FILE the project admits, but no declaration (file-shaped)
 *   C_FOREIGN      neither — a system/third-party header (the legitimate priced wall)
 * reported BY WRITTEN FORM, because the two forms are not the same claim: an angle include names
 * another module's interface (and is usually a system header), a quoted one names the unit's own
 * fragment (and is usually in the project).
 *
 * ## The control
 * A/B/C must each be OBSERVABLE, or the split is not a split: the instrument plants one row of
 * each class into a temporary project and asserts the classifier answers A, B, C respectively.
 * If any arm misreads it exits 3 — an all-C reading is exactly what a broken index produces.
 *
 * Usage:
 *   export BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories
 *   bun run script/m14/c-include-abc.ts [--files=600] [--repo=NAME] [--json]
 */
import { execFileSync } from "node:child_process"
import * as fs from "node:fs"
import * as path from "node:path"
import { getParser } from "../../src/ast/engine"
import { RealCAnalyzer } from "../../src/ast/real-c-analyzer"
import { detectLanguageFromPath } from "../../src/ast/language-detection"

const ROOT = path.resolve(import.meta.dirname ?? ".", "..", "..")
const CR = process.env.BB_CORPUS_ROOT ?? path.join(ROOT, ".corpus")
const JSON_OUT = process.argv.includes("--json")
const NFILES = Number(process.argv.find((a) => a.startsWith("--files="))?.slice(8) ?? 600)
const ONE_REPO = process.argv.find((a) => a.startsWith("--repo="))?.slice(7) ?? ""
const EXTS = ["c", "h"]
const SIZE_CAP = 1024 * 1024

interface Adm { abs: string; rel: string; repo: string; base: string }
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
    admitted.push({ abs, rel, repo: name, base: low.slice(low.lastIndexOf("/") + 1) })
  }
}

/** PROJECT SCOPE: per-repo file stems and per-repo published declarations. */
const filesByRepo = new Map<string, Set<string>>()
for (const a of admitted) {
  let s = filesByRepo.get(a.repo)
  if (!s) { s = new Set(); filesByRepo.set(a.repo, s) }
  s.add(a.base.replace(/\.(c|h)$/, ""))
}

const parser: any = await getParser("c")
const analyzer = new RealCAnalyzer()

/** The project's published DECLARATIONS, built lazily and only for projects under measurement. */
const symCache = new Map<string, Promise<Set<string>>>()
function symbolsOf(repo: string): Promise<Set<string>> {
  const hit = symCache.get(repo)
  if (hit) return hit
  const p = (async () => {
    const set = new Set<string>()
    let n = 0
    for (const a of admitted) {
      if (a.repo !== repo) continue
      if (n++ >= 250) break // bounded per project; the split is a rate, and the cap is stated below
      let src: string
      try { src = fs.readFileSync(a.abs, "utf8") } catch { continue }
      if (detectLanguageFromPath(a.abs, src) !== "c") continue
      try {
        const r: any = analyzer.analyze(parser.parse(src).rootNode, src, a.rel)
        for (const s of (r?.symbols ?? []) as any[]) if (s?.name) set.add(String(s.name))
      } catch { /* one file's failure is not the project's */ }
    }
    return set
  })()
  symCache.set(repo, p)
  return p
}

type Cls = "A_STEM_SYMBOL" | "B_FILE_ONLY" | "C_FOREIGN"
const stemOf = (p: string): string => {
  const b = p.split("/").pop() ?? p
  const d = b.lastIndexOf(".")
  return (d > 0 ? b.slice(0, d) : b).trim()
}

/** THE CLASSIFIER — one function, used by both the control and the measurement. */
function classify(repo: string, written: string, syms: Set<string>): Cls {
  const st = stemOf(written)
  if (st.length === 0) return "C_FOREIGN"
  if (syms.has(st)) return "A_STEM_SYMBOL"
  const files = filesByRepo.get(repo) ?? new Set<string>()
  if (files.has(st)) return "B_FILE_ONLY"
  return "C_FOREIGN"
}

// ── CONTROL: plant one row of each class against a real project's own facts. ─────────────────
{
  const repo = admitted[0]?.repo ?? ""
  const files = filesByRepo.get(repo) ?? new Set<string>()
  const syms = await symbolsOf(repo)
  const aSym = [...syms][0] ?? ""
  const bFile = [...files].find((f) => !syms.has(f)) ?? ""
  const cName = "__definitely_absent_header__"
  const arms: Array<[Cls, string, boolean]> = [
    ["A_STEM_SYMBOL", aSym, syms.has(stemOf(aSym))],
    ["B_FILE_ONLY", bFile, files.has(stemOf(bFile)) && !syms.has(stemOf(bFile))],
    ["C_FOREIGN", cName, true],
  ]
  const bad = arms.filter(([want, written, ok]) => !ok || classify(repo, written, syms) !== want)
  if (bad.length > 0) {
    console.error(`CONTROL DID NOT FIRE — ${bad.map(([w, s]) => `${w}(written=${s})`).join(", ")}`)
    console.error(`project=${repo} symbols=${syms.size} files=${files.size}`)
    console.error("An all-C reading is what a broken symbol/file index produces, so this run would be uninterpretable.")
    process.exit(3)
  }
}

// ── MEASUREMENT, per WRITTEN FORM ────────────────────────────────────────────────────────────
type Tally = { rows: number; A: number; B: number; C: number }
const mk = (): Tally => ({ rows: 0, A: 0, B: 0, C: 0 })
const byForm: Record<string, Tally> = { angle: mk(), quoted: mk() }
const cSamples: Array<{ form: string; target: string; file: string }> = []

let filesRead = 0, failed = 0
for (const a of admitted) {
  if (filesRead >= NFILES) break
  let src: string
  try { src = fs.readFileSync(a.abs, "utf8") } catch { failed++; continue }
  if (detectLanguageFromPath(a.abs, src) !== "c") continue
  let res: any
  try { res = analyzer.analyze(parser.parse(src).rootNode, src, a.rel, { projectRoot: path.join(CR, a.repo) } as any) } catch { failed++; continue }
  filesRead++
  const syms = await symbolsOf(a.repo)
  for (const e of (res.relationships ?? []) as any[]) {
    const t = String(e.type)
    if (t !== "imports" && t !== "part_of") continue
    const written = String(e.metadata?.module ?? e.target ?? "")
    if (written.length === 0) continue
    const form = t === "imports" ? "angle" : "quoted"
    const c = classify(a.repo, written, syms)
    const tal = byForm[form]
    tal.rows++
    if (c === "A_STEM_SYMBOL") tal.A++
    else if (c === "B_FILE_ONLY") tal.B++
    else {
      tal.C++
      if (cSamples.length < 15) cSamples.push({ form, target: written, file: `${a.repo}/${a.rel}` })
    }
  }
}

const pct = (x: number, n: number) => (n === 0 ? "n/a" : `${((x / n) * 100).toFixed(2)}%`)
const L: string[] = []
L.push(`corpus root: ${CR}`)
L.push(`admitted: ${admitted.length} .c/.h files${ONE_REPO ? ` (repo ${ONE_REPO})` : ""}`)
L.push(`files measured (routed to C): ${filesRead}  failed: ${failed}`)
L.push(`CONTROL: A, B and C arms all fired → FIRED`)
L.push("")
L.push("PROJECT-SCOPED A/B/C — resolved against the ROW'S OWN PROJECT only")
L.push(`${"form".padEnd(8)} ${"rows".padStart(8)} ${"A_STEM_SYMBOL".padStart(15)} ${"B_FILE_ONLY".padStart(13)} ${"C_FOREIGN".padStart(12)}`)
for (const f of ["angle", "quoted"]) {
  const t = byForm[f]
  L.push(`${f.padEnd(8)} ${String(t.rows).padStart(8)} ${(t.A + " " + pct(t.A, t.rows)).padStart(15)} ${(t.B + " " + pct(t.B, t.rows)).padStart(13)} ${(t.C + " " + pct(t.C, t.rows)).padStart(12)}`)
}
const all = mk()
for (const f of ["angle", "quoted"]) { all.rows += byForm[f].rows; all.A += byForm[f].A; all.B += byForm[f].B; all.C += byForm[f].C }
L.push(`${"TOTAL".padEnd(8)} ${String(all.rows).padStart(8)} ${(all.A + " " + pct(all.A, all.rows)).padStart(15)} ${(all.B + " " + pct(all.B, all.rows)).padStart(13)} ${(all.C + " " + pct(all.C, all.rows)).padStart(12)}`)
L.push("")
if (cSamples.length > 0) {
  L.push("C_FOREIGN samples (headers this project does not ship — the priced wall):")
  for (const s of cSamples) L.push(`  ${s.form.padEnd(7)} ${s.target.padEnd(34)} @${s.file}`)
}
if (JSON_OUT) console.log(JSON.stringify({ corpus: CR, admitted: admitted.length, filesRead, failed, byForm, cSamples }, null, 2))
else console.log(L.join("\n"))
