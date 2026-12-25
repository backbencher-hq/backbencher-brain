/**
 * c-import-false-bind — THE SAFETY MEASUREMENT FOR JOB #1's FIX.
 *
 * ## The question, and why it must be asked BEFORE the number is quoted
 * The fix replaces an angle include's RAW PATH target (`sys/types.h`, unbindable) with its STEM
 * (`types`, bindable). That buys resolution, and it can also buy WRONG resolution: a system header
 * whose stem collides with a real project declaration would now bind to that declaration.
 *
 * `part_of` has shipped that shape since before this wave, and the whole-population gate measured
 * the exact consequence: **1 EXTERNAL CLAIM REFUTED**, `part_of -> snappy_version`, where a project
 * file `snappy_version.h` exists and the resolved declaration is the FUNCTION `snappy_version` that
 * `snappy.h` declares. That is a spine match, not a symbol match, and it is the risk this instrument
 * exists to size for the `imports` rows the fix creates.
 *
 * ## The measurement
 * For every `imports` row, ask three project facts, in this order:
 *   1. does the written PATH name an admitted file?  -> the claim is TRUE, no false-binding risk
 *      (the row was right to be a dependency; the arbiter just cannot see a file).
 *   2. does the STEM name an admitted file?          -> the stem is file-shaped, same reasoning.
 *   3. does the STEM name a PUBLISHED SYMBOL, with no file answering? -> THIS IS THE RISK. Count it.
 * A row in class 3 is the `snappy_version` shape and is reported, with its target, so the number is
 * inspected rather than assumed.
 *
 * ## Control
 * The instrument asserts it can see at least one row of each of the three classes over the files it
 * reads; if a class is empty it says so instead of reporting a clean zero.
 *
 * Usage: export BB_CORPUS_ROOT=... ; bun run script/m14/c-import-false-bind.ts [--files=400]
 */
import { execFileSync } from "node:child_process"
import * as fs from "node:fs"
import * as path from "node:path"
import { getParser } from "../../src/ast/engine"
import { RealCAnalyzer } from "../../src/ast/real-c-analyzer"

const ROOT = path.resolve(import.meta.dirname ?? ".", "..", "..")
const CR = process.env.BB_CORPUS_ROOT ?? path.join(ROOT, ".corpus")
const NFILES = Number(process.argv.find((a) => a.startsWith("--files="))?.slice(8) ?? 400)
const EXTS = ["c", "h"]
const SIZE_CAP = 1024 * 1024
const SYMBOL_FILES_PER_REPO = 60

interface Adm { abs: string; rel: string; repo: string; base: string }
const admitted: Adm[] = []
for (const name of fs.readdirSync(CR).sort()) {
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

// PER-PROJECT FILE STEMS (a file answers the stem)
const filesByRepo = new Map<string, Set<string>>()
for (const a of admitted) {
  let s = filesByRepo.get(a.repo)
  if (!s) { s = new Set(); filesByRepo.set(a.repo, s) }
  s.add(a.base.replace(/\.(c|h)$/, ""))
}

// PER-PROJECT PUBLISHED SYMBOL NAMES — the names an arbiter can bind a stem to.
//
// BUILT LAZILY, PER PROJECT, AND ONLY FOR THE PROJECTS THE ROW LOOP ACTUALLY READS. The first
// version of this instrument pre-parsed 120 files of EVERY repository before measuring a single
// row: 199 repos × 120 files is a second whole-population run paid before the first number, and on
// this box (15 GB, shared) it was killed rather than waited for. A measurement may be expensive;
// it may not be expensive IN THE WRONG PLACE.
const symsByRepo = new Map<string, Set<string>>()
const symsPromise = new Map<string, Promise<Set<string>>>()
async function symbolsFor(repo: string): Promise<Set<string>> {
  const hit = symsByRepo.get(repo)
  if (hit) return hit
  const pending = symsPromise.get(repo)
  if (pending) return pending
  const p = (async () => {
    const parser: any = await getParser("c")
    const analyzer = new RealCAnalyzer()
    const set = new Set<string>()
    let n = 0
    for (const a of admitted) {
      if (a.repo !== repo) continue
      if (n++ >= SYMBOL_FILES_PER_REPO) break
      let src: string
      try { src = fs.readFileSync(a.abs, "utf8") } catch { continue }
      let res: any
      try { res = analyzer.analyze(parser.parse(src).rootNode, src, a.rel) } catch { continue }
      for (const s of (res?.symbols ?? []) as any[]) if (s?.name) set.add(String(s.name))
    }
    symsByRepo.set(repo, set)
    return set
  })()
  symsPromise.set(repo, p)
  return p
}

const parser: any = await getParser("c")
const analyzer = new RealCAnalyzer()

const cls = { pathIsFile: 0, stemIsFile: 0, stemIsSymbolOnly: 0, nothing: 0 }
const risky: Array<{ target: string; path: string; line: number }> = []
let rows = 0, files = 0
const stem = (p: string) => {
  const b = p.split("/").pop() ?? p
  const d = b.lastIndexOf(".")
  return (d > 0 ? b.slice(0, d) : b).trim()
}

for (const a of admitted) {
  if (files >= NFILES) break
  let src: string
  try { src = fs.readFileSync(a.abs, "utf8") } catch { continue }
  let res: any
  try { res = analyzer.analyze(parser.parse(src).rootNode, src, a.rel) } catch { continue }
  files++
  const stems = filesByRepo.get(a.repo) ?? new Set<string>()
  const syms = await symbolsFor(a.repo)
  for (const e of (res.relationships ?? []) as any[]) {
    if (String(e.type) !== "imports") continue
    rows++
    const written = String(e.metadata?.module ?? e.target ?? "")
    const st = stem(written)
    const writtenBase = written.split("/").pop() ?? written
    const writtenStem = stem(writtenBase)
    if (stems.has(writtenStem)) { cls.pathIsFile++; continue }
    if (stems.has(st)) { cls.stemIsFile++; continue }
    if (syms.has(st)) {
      cls.stemIsSymbolOnly++
      if (risky.length < 25) risky.push({ target: st, path: madeRel(a), line: Number(e.line_number ?? 0) })
      continue
    }
    cls.nothing++
  }
}
function madeRel(a: Adm) { return `${a.repo}/${a.rel}` }

const pct = (x: number, n: number) => (n === 0 ? "n/a" : `${((x / n) * 100).toFixed(2)}%`)
console.log(`corpus: ${CR}`)
console.log(`files analyzed: ${files}  imports rows: ${rows}`)
console.log("")
console.log(`${"class".padEnd(46)} ${"rows".padStart(9)} ${"share".padStart(8)}`)
console.log(`${"1 written PATH names an admitted file".padEnd(46)} ${String(cls.pathIsFile).padStart(9)} ${pct(cls.pathIsFile, rows).padStart(8)}`)
console.log(`${"2 STEM names an admitted file".padEnd(46)} ${String(cls.stemIsFile).padStart(9)} ${pct(cls.stemIsFile, rows).padStart(8)}`)
console.log(`${"3 STEM names a SYMBOL, no file  <-- RISK".padEnd(46)} ${String(cls.stemIsSymbolOnly).padStart(9)} ${pct(cls.stemIsSymbolOnly, rows).padStart(8)}`)
console.log(`${"4 names nothing in this project".padEnd(46)} ${String(cls.nothing).padStart(9)} ${pct(cls.nothing, rows).padStart(8)}`)
console.log("")
if (risky.length > 0) {
  console.log("CLASS 3 SAMPLES — a stem that only a DECLARATION answers (the snappy_version shape):")
  for (const r of risky) console.log(`  ${r.target.padEnd(34)} @${r.path}:${r.line}`)
} else {
  console.log("CLASS 3: none observed in this sample.")
}
console.log("")
console.log(`CONTROL: each class observable? 1=${cls.pathIsFile > 0} 2=${cls.stemIsFile > 0} 3=${cls.stemIsSymbolOnly > 0} 4=${cls.nothing > 0}`)
