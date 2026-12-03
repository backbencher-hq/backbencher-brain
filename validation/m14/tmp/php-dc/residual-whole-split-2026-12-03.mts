/**
 * THE FULL RESIDUAL, SPLIT — over THE GATE'S OWN DUMP, both columns.
 *
 * WHY THIS EXISTS. `php-cause-census.ts` splits only the `unresolved` column. The gate's clause 3
 * residual is `amb(decl) + unresolved`, so a census that stops at `unresolved` leaves the ambiguous
 * column UNRULED while reading as a complete disposition of the walls — the same "a number that is
 * true about a population you are not reporting on" shape the lane's five rulings already carry.
 *
 * THE CLASSES ARE SHAPE-BASED, by the TARGET's spelling, one rule per shape. A shape class is a
 * claim about the SPELLING, never about resolvability — nothing here decides whether a row should
 * have resolved, it only says what the target IS.
 *
 * THE REPO SPREAD IS THE EXTERNAL-EVIDENCE MEASURE and it is per (label, target), not per row: a
 * target unresolved from >= 2 repositories that NEITHER declares is the fleet's external-evidence
 * shape; a target reported from exactly ONE repository cannot distinguish an external name from a
 * publication miss and is counted as the honest remainder.
 *
 * USAGE
 *   BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories npx tsx validation/m14/tmp/php-dc/residual-whole-split-2026-12-03.mts <gate-dump.txt>
 *
 * EXIT: 0 measured · 2 usage · 4 the dump is TRUNCATED or its classes do not sum to the residual.
 */
import { readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"

const FROM = process.argv[2]
const CR = process.env.BB_CORPUS_ROOT ?? "<corpus-root>/bb_tests/repositories"
if (!FROM) { console.error("usage: … <gate-dump.txt>"); process.exit(2) }
const text = readFileSync(FROM, "utf8")
if (/DUMP TRUNCATED/.test(text)) { console.error("REFUSED — the dump is TRUNCATED; a census over a truncated set under-counts and reads complete"); process.exit(4) }

const repoNames = (() => { try { return readdirSync(CR).filter((n) => !n.startsWith(".")) } catch { return [] } })()
const repoOf = (f: string) => { for (const n of repoNames) if (f.includes(`/${n}/`) || f.endsWith(`/${n}`)) return n; return "?" }

/** A PATH, for the classifier's purposes, is a spelling that cannot be a declared name: a magic
 *  constant, a stream scheme, or a directory separator in it. `.php` ALONE decides nothing — this
 *  lane has MEMBER names that are literally `php` (`Configuration.php` = owner + member `php`). */
const PATHISH = (t: string) => t.startsWith("__DIR__") || t.startsWith("__FILE__") || t.startsWith("FILE_PREFIX") || t.includes("/") || /^[a-z][a-z0-9+.-]*:\/\//i.test(t)
const shapeOf = (label: string, t: string) =>
  label === "part_of" ? "partOfPath" : PATHISH(t) ? "pathShaped" : t.includes("\\") ? "qualifiedName" : t.includes(".") ? "memberTarget" : "bareName"

const RESID = new Set(["unresolved", "ambBoth", "ambDeclOnly"])
type Row = { label: string; outcome: string; target: string; src: string; line: string; repo: string }
const rows: Row[] = []
let tableUnresolved = -1, tableAmb = -1
for (const line of text.split("\n")) {
  // THE FIRST TOTAL ROW ONLY. The gate prints THREE tables and each has its own TOTAL with its own
  // columns (TABLE 1 closure, TABLE 2 pooled, BINDING INTENT). A loop that overwrites reads the LAST
  // and calls a different taxonomy's column the residual — measured 2026-12-03: that parse read
  // ambiguous 152,757 (binding intent's arbitraryTwin) where TABLE 1 says 30,493.
  if (tableUnresolved < 0 && /^TOTAL\s+\d/.test(line.trim())) {
    const n = line.trim().split(/\s+/).slice(1).map(Number)
    if (n.length >= 6) { tableUnresolved = n[5]!; tableAmb = n[3]! }
  }
  if (!line.startsWith("DUMP\t")) continue
  const f = line.split("\t")
  if (f.length < 6 || f[1] === "BOUND") continue
  rows.push({ label: f[1]!, outcome: f[2]!, target: f[3]!, src: f[4]!.replace(/:\d+$/, ""), line: (f[4]!.match(/:(\d+)$/) ?? [])[1] ?? "-", repo: repoOf(f[4]!) })
}

const reposByTarget = new Map<string, Set<string>>()
for (const r of rows) {
  if (!RESID.has(r.outcome) || !r.target) continue
  const k = `${r.label}\u0000${r.target}`
  const s = reposByTarget.get(k) ?? new Set<string>(); s.add(r.repo); reposByTarget.set(k, s)
}

type Bucket = { rows: number; targets: Set<string>; repos: Set<string>; multi: number; single: number; byOutcome: Map<string, number>; samples: string[] }
const mk = (): Bucket => ({ rows: 0, targets: new Set(), repos: new Set(), multi: 0, single: 0, byOutcome: new Map(), samples: [] })

/** BY SHAPE AND COLUMN — the two axes the rulings are written over. */
const byShape = new Map<string, Bucket>()
const byShapeOutcome = new Map<string, Bucket>()
/** BY (label, shape) — where a ruling is per-TYPE rather than per-shape. */
const byLabelShape = new Map<string, Map<string, number>>()
let residual = 0, unresolved = 0, ambiguous = 0
for (const r of rows) {
  if (!RESID.has(r.outcome)) continue
  residual++
  if (r.outcome === "unresolved") unresolved++; else ambiguous++
  const c = shapeOf(r.label, r.target)
  const add = (b: Bucket) => {
    b.rows++; b.targets.add(r.target); b.repos.add(r.repo)
    b.byOutcome.set(r.outcome, (b.byOutcome.get(r.outcome) ?? 0) + 1)
    const n = reposByTarget.get(`${r.label}\u0000${r.target}`)?.size ?? 0
    if (n >= 2) b.multi++; else b.single++
    if (b.samples.length < 12) b.samples.push(`${r.label} ${r.repo} ${r.src.split("/").slice(-2).join("/")}:${r.line} -> ${r.target.slice(0, 100)}`)
  }
  const b1 = byShape.get(c) ?? mk(); byShape.set(c, b1); add(b1)
  const k2 = `${c}|${r.outcome}`
  const b2 = byShapeOutcome.get(k2) ?? mk(); byShapeOutcome.set(k2, b2); add(b2)
  const lb = byLabelShape.get(r.label) ?? new Map<string, number>()
  byLabelShape.set(r.label, lb); lb.set(c, (lb.get(c) ?? 0) + 1)
}

const failures: string[] = []
const classSum = [...byShape.values()].reduce((a, b) => a + b.rows, 0)
if (classSum !== residual) failures.push(`the shape classes sum to ${classSum} but the residual is ${residual}`)
if (tableUnresolved >= 0 && unresolved !== tableUnresolved) failures.push(`the dump's unresolved ${unresolved} disagrees with TABLE 1's ${tableUnresolved}`)
if (tableAmb >= 0 && ambiguous !== tableAmb) failures.push(`the dump's ambiguous ${ambiguous} disagrees with TABLE 1's ${tableAmb}`)
if (residual !== unresolved + ambiguous) failures.push(`residual ${residual} != unresolved ${unresolved} + ambiguous ${ambiguous}`)

const say = (n: number) => n.toLocaleString()
console.log(`PHP FULL RESIDUAL SPLIT — ${FROM}`)
console.log(`residual ${say(residual)} = unresolved ${say(unresolved)} + ambiguous ${say(ambiguous)}  (TABLE 1: ${say(tableUnresolved)} + ${say(tableAmb)})`)
console.log(`control: ${failures.length === 0 ? "EXACT — classes sum to the residual, columns match TABLE 1" : "*** REFUSED ***"}`)
for (const f of failures) console.error(`  · ${f}`)
console.log("")
console.log("BY SHAPE (rows · targets · repos · multiRepo / singleRepo · by outcome):")
for (const [c, b] of [...byShape].sort((a, b) => b[1].rows - a[1].rows))
  console.log(`  ${c.padEnd(14)} ${say(b.rows).padStart(7)} · ${say(b.targets.size).padStart(5)} · ${String(b.repos.size).padStart(2)} · ${say(b.multi).padStart(6)} / ${say(b.single).padStart(6)} · ${JSON.stringify(Object.fromEntries(b.byOutcome))}`)
console.log("")
console.log("BY SHAPE AND COLUMN:")
for (const [k, b] of [...byShapeOutcome].sort((a, b) => b[1].rows - a[1].rows))
  console.log(`  ${k.padEnd(26)} ${say(b.rows).padStart(7)} · targets ${say(b.targets.size).padStart(5)} · repos ${String(b.repos.size).padStart(2)} · multi ${say(b.multi).padStart(6)} / single ${say(b.single).padStart(6)}`)
console.log("")
console.log("BY LABEL (shape splits):")
for (const [l, m] of [...byLabelShape].sort())
  console.log(`  ${l.padEnd(12)} ${[...m].sort((a, b) => b[1] - a[1]).map(([c, n]) => `${c} ${n}`).join(" · ")}`)
console.log("")
console.log("SAMPLES BY SHAPE:")
for (const [c, b] of byShape) for (const s of b.samples.slice(0, 4)) console.log(`  [${c}] ${s}`)

if (failures.length > 0) process.exit(4)
