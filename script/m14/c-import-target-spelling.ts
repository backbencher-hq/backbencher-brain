/**
 * c-import-target-spelling — CONFIRM-OR-REFUTE the lead's diagnosis by EXECUTION, on real
 * corpus files: what TARGET STRING does the analyzer publish for an ANGLE include, and for a
 * QUOTED one, in a file that carries both?
 *
 * This is deliberately NOT a fixture. A fixture proves what the analyzer does on input the
 * lane chose; the question is what it does on the CORPUS. So this walks real admitted files,
 * keeps the first ones that carry BOTH forms, and prints every include row verbatim — target,
 * kind, the raw written form, and whether a project file answers to the published target
 * under each of the two plausible spellings (raw path, stem).
 *
 * WHY A CONTROL: the whole argument turns on "a path is not in the symbol-name space". If
 * this instrument could not find ANY angle include it would print zero rows and read as
 * "no defect". So it asserts that it found both forms, and that at least one angle target
 * carries a slash or an extension; otherwise it exits 3.
 *
 * Usage: export BB_CORPUS_ROOT=... ; bun run script/m14/c-import-target-spelling.ts [--files=6]
 */
import { execFileSync } from "node:child_process"
import * as fs from "node:fs"
import * as path from "node:path"
import { getParser } from "../../src/ast/engine"
import { RealCAnalyzer } from "../../src/ast/real-c-analyzer"

const ROOT = path.resolve(import.meta.dirname ?? ".", "..", "..")
const CR = process.env.BB_CORPUS_ROOT ?? path.join(ROOT, ".corpus")
const NFILES = Number(process.argv.find((a) => a.startsWith("--files="))?.slice(8) ?? 6)
const EXTS = ["c", "h"]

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
    try { if (fs.statSync(abs).size > 1024 * 1024) continue } catch { continue }
    admitted.push({ abs, rel, repo: name, base: low.slice(low.lastIndexOf("/") + 1) })
  }
}

/** the PROJECT's own published symbol names: what the arbiter actually matches targets against */
function projectSymbols(repo: string): Set<string> {
  const dir = path.join(CR, repo)
  const names = new Set<string>()
  const bases = new Set<string>()
  // A cheap, honest approximation of "symbols the project publishes": the STEMS of every
  // admitted file in the project, which is exactly the name a `util/service.h` include would
  // be reduced to. If an angle target equals a stem it would bind; if it is a path it cannot.
  for (const a of admitted) if (a.repo === repo) bases.add(a.base.replace(/\.(c|h)$/, ""))
  return bases
}

const byRepo = new Map<string, Set<string>>()
for (const a of admitted) {
  let s = byRepo.get(a.repo)
  if (!s) { s = new Set(); byRepo.set(a.repo, s) }
  s.add(a.base.replace(/\.(c|h)$/, ""))
}

const parser: any = await getParser("c")
const analyzer = new RealCAnalyzer()

let inspected = 0
let angleRows = 0, quotedRows = 0, angleWithSlash = 0, angleWithExt = 0
let angleTargetIsPath = 0, angleTargetIsStem = 0
let angleBindsAsPath = 0, angleBindsAsStem = 0
const shown: string[] = []

for (const a of admitted) {
  if (inspected >= NFILES) break
  let src: string
  try { src = fs.readFileSync(a.abs, "utf8") } catch { continue }
  const res: any = await analyzer.analyze(parser.parse(src).rootNode, src, a.rel)
  const rels = (res.relationships ?? []) as any[]
  const inc = rels.filter((e) => String(e.type) === "imports" || String(e.type) === "part_of")
  if (inc.length === 0) continue
  // only files carrying BOTH forms: that is the comparison the question needs
  const hasAngle = inc.some((e) => String(e.type) === "imports")
  const hasQuoted = inc.some((e) => String(e.type) === "part_of")
  if (!(hasAngle && hasQuoted)) continue
  inspected++
  const stems = byRepo.get(a.repo) ?? new Set<string>()
  shown.push(`\n── ${a.repo}/${a.rel}  (${inc.length} include rows)`)
  for (const e of inc) {
    const t = String(e.type)
    const target = String(e.target)
    const isSystem = e.metadata?.isSystemInclude === true
    const partPath = String(e.metadata?.partPath ?? "-")
    let note = ""
    if (t === "imports") {
      angleRows++
      if (target.includes("/")) angleWithSlash++
      if (/\.[A-Za-z]+$/.test(target)) angleWithExt++
      if (target.includes("/") || /\.[A-Za-z]+$/.test(target)) angleTargetIsPath++
      const base = target.toLowerCase().split("/").pop() ?? target
      const stem = base.replace(/\.[^.]+$/, "")
      if (stems.has(stem)) { angleBindsAsStem++; note += " | STEM names a project file" }
      if (target.includes("/") && stems.has(target.replace(/\.[^.]+$/, ""))) { angleBindsAsPath++; note += " | PATH names a project file" }
    } else {
      quotedRows++
      const pBase = partPath.toLowerCase().split("/").pop() ?? ""
      const stem = pBase.replace(/\.[^.]+$/, "")
      if (stems.has(stem)) note += " | partPath STEM names a project file"
    }
    shown.push(
      `   ${t.padEnd(8)} target=${JSON.stringify(target).padEnd(30)} isSystem=${String(isSystem).padEnd(5)} ` +
      `partPath=${JSON.stringify(partPath).padEnd(28)}${note}`,
    )
  }
}

// ── CONTROL: both forms present, and the angle form carries path syntax. ──────────────
const fired = angleRows > 0 && quotedRows > 0 && angleTargetIsPath > 0
console.log(shown.join("\n"))
console.log(`\nfiles inspected (carrying BOTH forms): ${inspected}`)
console.log(`angle  rows=${angleRows}  with-slash=${angleWithSlash}  with-extension=${angleWithExt}  → path-shaped=${angleTargetIsPath}`)
console.log(`quoted rows=${quotedRows}`)
console.log(`angle targets whose STEM names a project file: ${angleBindsAsStem}`)
console.log(`angle targets whose PATH names a project file: ${angleBindsAsPath}`)
console.log(`\nCONTROL (both forms found AND angle targets are path-shaped): ${fired ? "FIRED ✓" : "DID NOT FIRE ✗"}`)
if (!fired) {
  console.log("The instrument found no path-shaped angle target, so it cannot testify about the")
  console.log("diagnosis. This is NOT evidence that the targets are stems.")
  process.exit(3)
}
