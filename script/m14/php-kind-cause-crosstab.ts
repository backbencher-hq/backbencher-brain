/**
 * PHP — THE KIND x CAUSE CROSS-TAB, and why the lane needs ONE key space rather than two.
 *
 * ## The defect this instrument exists to avoid
 *
 * Clause 3 (`clause3Check`) sums EVERY ruling in the declaration whose `population` equals this run's
 * fingerprint. Clause 6 (`clause6Check`) reads the rulings whose KEY begins with a syntactic kind and
 * a separator (`calls_…`, `calls·…`, `calls:…`). A lane that writes BOTH an 8-cause map AND a 14-kind
 * map therefore has its residual counted TWICE: the predecessor measured 163,226 "declared ruled"
 * against an 81,613 residual — 2.00x — and **clause 3's `<` test PASSED it**. A guard whose numerator
 * it never bounded is a guard that fails OPEN, and that is the fleet's recurring defect.
 *
 * ## The fix: the key IS both facts
 *
 * Every non-resolved edge has a KIND (calls/uses/…) and a CAUSE (why it did not resolve). The key
 * `kind\u00b7cause` carries both, so:
 *   · clause 3 sums the cells                -> exactly the residual, no double count;
 *   · clause 6 reads the `kind\u00b7` prefix -> exactly that kind's residual, no extra entry;
 *   · and the partition is checkable in BOTH directions by this instrument before a ruling is written.
 *
 * The census's own two controls (unresolved / ambiguous / bindingVerified / externalVerified against
 * TABLE 1) are re-checked here, because a cross-tab over a dump that disagrees with TABLE 1 is a
 * partition of the wrong set.
 *
 * ## Usage
 *   BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories \
 *     bun run script/m14/php-kind-cause-crosstab.ts --from <gate-log-with-dump> \
 *       [--json <out>]
 *
 * EXIT: 0 measured and EXACT · 3 the partition does not close · 4 truncated dump / TABLE 1 disagreement
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"

const ROOT = resolve(import.meta.dir, "../..")
const argv = process.argv.slice(2)
const argOf = (name: string): string => {
  const hit = argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`))
  if (!hit) return ""
  return hit.includes("=") ? hit.slice(hit.indexOf("=") + 1) : (argv[argv.indexOf(hit) + 1] ?? "")
}
const FROM = argOf("from")
const JSON_OUT = argOf("json")
const CORPUS = process.env.BB_CORPUS_ROOT ?? resolve(process.cwd(), ".corpus")
if (!FROM) { console.error("usage: bun run script/m14/php-kind-cause-crosstab.ts --from <gate-log> [--json <out>]"); process.exit(2) }
if (!existsSync(resolve(ROOT, FROM))) { console.error(`php-kind-cause-crosstab: no such log: ${FROM}`); process.exit(2) }

/** TABLE 1's column order, read for the controls only. */
const ARM_COLUMNS = ["edges", "resolved", "collRes", "ambDecl", "ambKind", "unresolved", "extOK", "ext?", "extFAIL", "bindOK", "bind?", "bindFAIL", "causeOK", "causeFAIL"] as const

const text = readFileSync(resolve(ROOT, FROM), "utf8")

if (/DUMP TRUNCATED/.test(text)) {
  const m = text.match(/DUMP TRUNCATED[^\n]*?(\d[\d,]*) eligible row/)
  console.error(`php-kind-cause-crosstab: REFUSED — the dump is TRUNCATED${m ? ` (${m[1]} eligible rows NOT dumped)` : ""}. A cross-tab over a truncated dump partitions a subset and reads exact.`)
  process.exit(4)
}

// ── TABLE 1, per kind AND the TOTAL row ──────────────────────────────────────
interface ArmRow { edges: number; resolved: number; ambDecl: number; ambKind: number; unresolved: number; extOK: number; bindOK: number }
const armByKind = new Map<string, ArmRow>()
const total: Record<string, number> = {}
{
  for (const raw of text.split("\n")) {
    const l = raw.trim()
    const m = l.match(/^([a-z_]+)\s+(\d[\d\s]*)$/)
    if (m && ARM_COLUMNS.every((_, i) => true)) {
      const nums = l.split(/\s+/).slice(1).map(Number)
      if (nums.length >= ARM_COLUMNS.length && nums.every((n) => !Number.isNaN(n))) {
        const get = (k: string) => nums[ARM_COLUMNS.indexOf(k as typeof ARM_COLUMNS[number])]!
        armByKind.set(m[1]!, {
          edges: get("edges"), resolved: get("resolved"), ambDecl: get("ambDecl"),
          ambKind: get("ambKind"), unresolved: get("unresolved"), extOK: get("extOK"), bindOK: get("bindOK"),
        })
      }
    }
    if (/^TOTAL\s+\d/.test(l)) {
      const nums = l.split(/\s+/).slice(1).map(Number)
      if (nums.length >= ARM_COLUMNS.length) for (let i = 0; i < ARM_COLUMNS.length; i++) total[ARM_COLUMNS[i]!] = nums[i]!
    }
  }
}

/**
 * THE POPULATION STRING, READ OFF THE ARM'S OWN OUTPUT. Clause 3 judges a ruling on `population ===
 * this run's fingerprint`, so a writer that composes the string itself can drift from what the gate
 * computes. This reads the arm's two lines and rebuilds the fingerprint from the SAME quantities the
 * gate uses (`parsed/files.length`, `total`, `admittedExts`, `index`), and REFUSES when either line is
 * missing rather than emitting a guessed string.
 */
const population: string = (() => {
  const pop = text.match(/population:\s*([0-9]+) parsed of ([0-9]+) sampled/)
  const ext = text.match(/population: admitted extensions = ([^\n(]+?)\s*\(SOURCE/)
  const idx = /project index: NOT USED/.test(text) ? "no" : /project index: USED/.test(text) ? "yes" : ""
  if (!pop || !ext || !idx) {
    console.error("php-kind-cause-crosstab: REFUSED — could not read the arm's population/fingerprint lines, and a guessed population string makes every ruling unreadable to clause 3.")
    process.exit(4)
  }
  const exts = ext[1]!.split(",").map((e) => e.trim().replace(/^\./, "")).filter(Boolean).join(",")
  return `parsed=${pop[1]}/${pop[2]} admitted=${pop[1]} exts=${exts} index=${idx}`
})()

// ── the dump rows ───────────────────────────────────────────────────────────
interface DumpRow { label: string; outcome: string; target: string; srcFile: string; line: string; claimKind: string }
const rows: DumpRow[] = []
for (const line of text.split("\n")) {
  if (!line.startsWith("DUMP\t")) continue
  const f = line.split("\t")
  if (f.length < 6) continue
  if (f[1] === "BOUND") continue
  rows.push({ label: f[1]!, outcome: f[2]!, target: f[3]!, srcFile: f[4]!.replace(/:\d+$/, ""), line: (f[4]!.match(/:(\d+)$/) ?? [])[1] ?? "-", claimKind: f[5] ?? "-" })
}

// ── repo names (for the repo-spread cause), names only ──────────────────────
const repoNames: string[] = (() => { try { return readdirSync(CORPUS).filter((n) => !n.startsWith(".")) } catch { return [] } })()
const repoOf = (srcFile: string): string => {
  for (const n of repoNames) if (srcFile.includes(`/${n}/`) || srcFile.endsWith(`/${n}`)) return n
  return "?"
}

const PATHISH = (t: string): boolean =>
  t.startsWith("__DIR__") || t.startsWith("__FILE__") || t.startsWith("FILE_PREFIX") ||
  t.includes("/") || /^[a-z][a-z0-9+.-]*:\/\//i.test(t)

/**
 * THE CAUSE OF A NON-RESOLVED EDGE, as a function of its OWN row. Each branch is a statement about
 * what the row's TARGET is and what the analyzer can know, which is what makes it checkable by a
 * second reader:
 *   · `ambiguous`            — the target IS declared in the project, more than once (TABLE 1's amb(decl))
 *   · `ambiguousMember`      — a dotted member target with >1 candidate owner
 *   · `bareNameMultiRepo`    — a bare name unresolved from >=2 repositories that neither declares
 *   · `bareNameSingleRepo`   — the honest remainder: one repository reports it, externality unprovable
 *   · `qualifiedNameNowhere` — a backslash-qualified name naming no declaration in the project
 *   · `memberReceiverUnknown`— a dotted member target whose receiver TYPE one file cannot state
 *   · `partOfPathUnclaimed`  — a `part_of` path with no file claim the project can confirm
 */
type Cause = "ambiguous" | "ambiguousMember" | "bareNameMultiRepo" | "bareNameSingleRepo" | "qualifiedNameNowhere" | "memberReceiverUnknown" | "partOfPathUnclaimed"

const reposByTarget = new Map<string, Set<string>>()
for (const r of rows) {
  if (r.outcome !== "unresolved") continue
  if (!reposByTarget.has(r.target)) reposByTarget.set(r.target, new Set())
  reposByTarget.get(r.target)!.add(repoOf(r.srcFile))
}

function causeOf(r: DumpRow): Cause {
  if (r.outcome.startsWith("amb")) {
    const t = r.target
    if (t.includes(".") && !PATHISH(t)) return "ambiguousMember"
    return "ambiguous"
  }
  const t = r.target
  if (r.label === "part_of") return "partOfPathUnclaimed"
  if (PATHISH(t)) return "partOfPathUnclaimed"
  if (t.includes("\\")) return "qualifiedNameNowhere"
  if (t.includes(".")) return "memberReceiverUnknown"
  const repos = reposByTarget.get(t)
  return (repos && repos.size >= 2) ? "bareNameMultiRepo" : "bareNameSingleRepo"
}

// ── the cross-tab ───────────────────────────────────────────────────────────
const cells = new Map<string, number>()          // `kind<cause>` -> rows
const byKind = new Map<string, number>()
const byCause = new Map<string, number>()
let residual = 0
for (const r of rows) {
  if (r.outcome === "bindingVerified" || r.outcome === "externalVerified") continue
  const c = causeOf(r)
  const k = `${r.label}\u00b7${c}`
  cells.set(k, (cells.get(k) ?? 0) + 1)
  byKind.set(r.label, (byKind.get(r.label) ?? 0) + 1)
  byCause.set(c, (byCause.get(c) ?? 0) + 1)
  residual++
}

// ── CONTROLS — a cross-tab that cannot disagree with TABLE 1 is not evidence ─
const problems: string[] = []
const controls: Record<string, unknown> = {}
const tableResidual = (total.unresolved ?? -1) + (total.ambDecl ?? -1)
controls["residual"] = { crossTab: residual, table1: tableResidual, exact: residual === tableResidual }
if (residual !== tableResidual) problems.push(`residual ${residual} != TABLE 1's unresolved+amb(decl) ${tableResidual}`)

// every kind's residual must equal its OWN TABLE 1 cell, exactly
const kindChecks: Array<{ kind: string; crossTab: number; table1: number; exact: boolean }> = []
for (const [kind, n] of [...byKind].sort((a, b) => b[1] - a[1])) {
  const a = armByKind.get(kind)
  const want = a ? a.unresolved + a.ambDecl : -1
  const exact = want === n
  kindChecks.push({ kind, crossTab: n, table1: want, exact })
  if (!exact) problems.push(`kind ${kind}: cross-tab ${n} != TABLE 1 unresolved+amb ${want}`)
}
// a kind with ZERO residual must still be PRESENT in TABLE 1 (0 edges is a measurement, not silence)
for (const [kind, a] of armByKind) {
  const want = a.unresolved + a.ambDecl
  if (want === 0 && !byKind.has(kind)) kindChecks.push({ kind, crossTab: 0, table1: 0, exact: true })
}

// the cells must sum to the residual AND to the residual computed the other two ways
const cellSum = [...cells.values()].reduce((a, b) => a + b, 0)
const kindSum = [...byKind.values()].reduce((a, b) => a + b, 0)
const causeSum = [...byCause.values()].reduce((a, b) => a + b, 0)
controls["closure"] = { cells: cellSum, byKind: kindSum, byCause: causeSum, residual, exact: cellSum === residual && kindSum === residual && causeSum === residual }
if (cellSum !== residual || kindSum !== residual || causeSum !== residual) problems.push(`closure broken: cells ${cellSum} / kinds ${kindSum} / causes ${causeSum} / residual ${residual}`)

// ── the rulings this instrument WOULD write ─────────────────────────────────
// Every cell is a ruling under the key `kind·cause`; `edges` is the count (NO ruling carries both
// `edges` and `count` — the gate reads either, and the fleet's convention is one spelling per lane).
const rulings: Record<string, { population: string; edges: number }> = {}
for (const [k, n] of [...cells].sort((a, b) => a[0].localeCompare(b[0]))) rulings[k] = { population: "", edges: n }

const out = {
  language: "php",
  generated: new Date().toISOString(),
  from: FROM,
  corpusRoot: CORPUS,
  population,
  arm: { residual, tableResidual, edges: total.edges },
  controls,
  problems,
  residual,
  byKind: Object.fromEntries([...byKind].sort((a, b) => b[1] - a[1])),
  byCause: Object.fromEntries([...byCause].sort((a, b) => b[1] - a[1])),
  cells: Object.fromEntries([...cells].sort((a, b) => a[0].localeCompare(b[0]))),
  kindChecks,
  rulingSkeleton: rulings,
}

if (JSON_OUT) { writeFileSync(resolve(ROOT, JSON_OUT), JSON.stringify(out, null, 1) + "\n"); console.error(`artifact written: ${JSON_OUT}`) }

// ── the report ──────────────────────────────────────────────────────────────
console.log(`PHP KIND x CAUSE CROSS-TAB — ${FROM}`)
console.log(`residual ${residual} · TABLE 1 unresolved+amb(decl) ${tableResidual} · ${residual === tableResidual ? "EXACT" : "MISMATCH"}`)
console.log(`\nBY KIND (cross-tab vs TABLE 1's own unresolved+amb(decl)):`)
for (const k of kindChecks) console.log(`  ${k.kind.padEnd(14)} ${String(k.crossTab).padStart(7)}  vs ${String(k.table1).padStart(7)}  ${k.exact ? "ok" : "MISMATCH"}`)
console.log(`\nBY CAUSE:`)
for (const [c, n] of [...byCause].sort((a, b) => b[1] - a[1])) console.log(`  ${c.padEnd(24)} ${String(n).padStart(7)}`)
console.log(`\nCELLS (${cells.size}) — the key space clause 3 sums and clause 6 reads:`)
for (const [k, n] of [...cells].sort((a, b) => a[0].localeCompare(b[0]))) console.log(`  ${k.padEnd(34)} ${String(n).padStart(7)}`)
console.log(`\nclosure: cells ${cellSum} · kinds ${kindSum} · causes ${causeSum} · residual ${residual} — ${problems.length === 0 ? "EXACT" : `${problems.length} PROBLEM(S)`}`)
for (const p of problems) console.error(`  PROBLEM: ${p}`)
if (problems.length > 0) process.exit(3)
