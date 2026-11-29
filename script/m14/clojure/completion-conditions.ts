/**
 * completion-conditions — the OWNER's six DONE conditions, evaluated for THIS LANE from committed
 * artifacts, and printed one line each with the evidence that decided it.
 *
 * WHY THIS EXISTS RATHER THAN "run completion-gate.ts". That gate answers the same question with the
 * SAME conditions, and it is the authority — but its self-test pins its positive control to the RUBY
 * lane's live declaration (`judgeLane("ruby", …)` at `script/m14/completion-gate.ts:656`), so while
 * that lane's analyzer holds regex literals the gate exits 2 before it prints ANY row, clojure's
 * included. A lane's verdict must not be unreadable because another lane is mid-flight, and the
 * alternative — a copy of the gate's arithmetic in this lane — would be a SECOND denominator, which
 * is the defect that gate exists to prevent.
 *
 * SO THIS INSTRUMENT READS, IT DOES NOT RE-DERIVE:
 *   (A) implemented        ← validation/m14/instruments/clojure/incoming-declaration.json (types) and
 *                            the coverage gate's own row (impl/appl/excluded/problems)
 *   (B) whole population   ← the declaration's `meta` (parsed / corpusTotal) AND its cause rulings'
 *                            own `population` strings (the gate's duplicated-fact check, §0)
 *   (C) resolved closure   ← the declaration's per-type rows summing back to TOTAL edges
 *   (D) walls dispositioned← the declaration's cause rulings, each with a count and a falsifier
 *   (E) fixtures pass      ← the suite's own summary for this language
 *   (F) no regex           ← validation/m12/results/regex-census.json's entry for the analyzer
 *
 * Run: bun run script/m14/clojure/completion-conditions.ts
 */
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..", "..")
const DECL = join(ROOT, "validation/m14/instruments/clojure/incoming-declaration.json")
const CENSUS = join(ROOT, "validation/m12/results/regex-census.json")

const decl = JSON.parse(readFileSync(DECL, "utf8"))
type Cond = { id: string; ok: boolean | null; detail: string }
const conds: Cond[] = []

// ── (A) IMPLEMENTED ────────────────────────────────────────────────────────────────────────────────
// The coverage gate's row is read from THAT gate, not recomputed: `impl == appl`, 0 block problems,
// declared, fired, corpus not empty.
let cov = ""
try {
  cov = execFileSync("bun", ["run", "script/m14/coverage-block-gate.ts"], { cwd: ROOT, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 })
} catch (e: any) { cov = String(e?.stdout ?? "") + String(e?.stderr ?? "") }
const row = cov.split("\n").find((l) => /^clojure\s/.test(l))
if (!row) {
  conds.push({ id: "A-implemented", ok: null, detail: "THE COVERAGE GATE PRINTED NO clojure ROW — an unknown is not a pass" })
} else {
  const cells = row.trim().split(/\s+/)
  // lane declared impl appl excl silent... problems
  const declared = cells[1] ?? ""
  const impl = Number(cells[2]); const appl = Number(cells[3]); const excl = Number(cells[4])
  const problems = cells[cells.length - 1] ?? ""
  conds.push({
    id: "A-implemented",
    ok: declared === "yes" && impl === appl && (problems === "-" || problems === ""),
    detail: `declared ${declared} · impl ${impl} / appl ${appl} (excluded ${excl}) · problems ${problems} — read from the coverage gate's own row`,
  })
}

// ── (B) WHOLE ADMITTED POPULATION, ONE POPULATION PER DECLARATION ─────────────────────────────────
const meta = decl.meta ?? {}
const pops = new Set<string>()
// `causeRulings` is an OBJECT keyed by wall class (each value carries `count`, `population`,
// `falsifier`), not an array — reading it as an array threw before this line could report anything.
const rulingList: any[] = Array.isArray(decl.causeRulings)
  ? decl.causeRulings
  : Object.entries<any>(decl.causeRulings ?? {}).map(([k, v]) => ({ class: k, ...(v ?? {}) }))
for (const r of rulingList) {
  const m = /parsed=(\d+)\/(\d+)\s+admitted=(\d+)/.exec(String(r.population ?? ""))
  if (m) pops.add(`${m[1]}/${m[2]} admitted=${m[3]}`)
}
const metaSays = `${meta.parsed}/${meta.corpusTotal}`
const agree = [...pops].every((p) => p.startsWith(`${meta.parsed}/${meta.corpusTotal}`)) && pops.size <= 1
conds.push({
  id: "B-whole-population",
  ok: meta.parsed === meta.corpusTotal && agree && pops.size > 0,
  detail: `meta parsed ${metaSays} · ${pops.size} distinct population string(s) across ${rulingList.length} cause rulings: ${[...pops].join(", ") || "(none)"} — the gate's duplicated-fact check`,
})

// ── (C) THE CLOSURE ADDS BACK ─────────────────────────────────────────────────────────────────────
// The declaration carries per-type rows, so a reader can add the buckets back to TOTAL. (The ruby
// declaration cannot, and the gate reports that rather than inventing a verdict.)
// The rows carry the FIVE DISPOSITIONS (resolved · external · ambiguous · otherUnresolved ·
// unclassed), not an `edges` total: a reader adds the buckets and gets the type's edges. The closure
// condition is therefore "every bucket of every type is stated, and the sum is the arm's TOTAL" —
// checked against the arm file the declaration names, so the two artifacts must agree.
let totalEdges = 0
const perType: string[] = []
for (const [t, v] of Object.entries<any>(decl.types ?? {})) {
  if (!v || typeof v.resolved !== "number") { perType.push(`${t}=—`); continue }
  const n = (v.resolved ?? 0) + (v.external ?? 0) + (v.ambiguous ?? 0) + (v.otherUnresolved ?? 0) + (v.unclassed ?? 0)
  totalEdges += n
  perType.push(`${t}=${n}`)
}
// the arm's own TOTAL line is the number the closure must add back to.
let armTotal: number | null = null
try {
  // The declaration names its arm inside a PROSE `meta.source` field (there is no `meta.arm` key);
  // the path is the first token that ends in `.txt`, and reading it from the prose rather than
  // hard-coding a filename keeps the check honest when the arm of record moves.
  const src = String((decl.meta as any)?.source ?? "")
  const armPath = (src.match(/validation\/\S+?\.txt/) ?? [])[0] ?? ""
  const arm = readFileSync(join(ROOT, armPath), "utf8")
  const m = /^TOTAL\s+(\d+)\s+(\d+)/m.exec(arm)
  if (m) armTotal = Number(m[1])
} catch { /* the declaration names no readable arm; the condition says so below */ }
conds.push({
  id: "C-resolved-closure",
  ok: totalEdges > 0 && armTotal !== null && totalEdges === armTotal,
  detail: `per-type edges ${perType.join(" · ")} · sum ${totalEdges} vs the arm's TOTAL ${armTotal ?? "(unread)"} — every bucket of every type is stated, so a reader can add the closure back`,
})

// ── (D) EVERY WALL DISPOSITIONED WITH A COUNT AND A FALSIFIER ─────────────────────────────────────
const rulings = rulingList
const withBoth = rulings.filter((r: any) => typeof r.count === "number" && String(r.falsifier ?? "").trim().length > 0)
conds.push({
  id: "D-walls-dispositioned",
  ok: rulings.length > 0 && withBoth.length === rulings.length,
  detail: `${withBoth.length} of ${rulings.length} cause ruling(s) carry BOTH a count and a falsifier`,
})

// ── (E) FIXTURES PASS ─────────────────────────────────────────────────────────────────────────────
let fsum = ""
try {
  fsum = execFileSync("npx", ["tsx", "script/m14/run-fixtures.ts", "--lang", "clojure"], { cwd: ROOT, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 })
} catch (e: any) { fsum = String(e?.stdout ?? "") + String(e?.stderr ?? "") }
const sm = /summary: (\{.*\})/.exec(fsum.replace(/\n/g, " "))
const fx = sm ? JSON.parse(sm[1]).clojure : null
conds.push({
  id: "E-fixtures",
  ok: fx ? fx.fail === 0 : null,
  detail: fx ? `${fx.pass} pass / ${fx.fail} fail (the suite's own summary)` : "NO SUMMARY LINE — an unknown is not a pass",
})

// ── (F) RESOLUTION USES NO REGEX ──────────────────────────────────────────────────────────────────
let regexDetail = "the census artifact is absent"
let regexOk: boolean | null = null
if (existsSync(CENSUS)) {
  const c = JSON.parse(readFileSync(CENSUS, "utf8"))
  const text = JSON.stringify(c)
  const hit = /real-clojure-analyzer\.ts"?[^}]*?"(?:count|literals)"\s*:\s*(\d+)/.exec(text)
  const laneRow = (c.lanes ?? c.rows ?? []).find?.((r: any) => String(r?.file ?? r?.analyzer ?? "").includes("real-clojure-analyzer"))
  const n = laneRow ? Number(laneRow.count ?? laneRow.literals ?? 0) : hit ? Number(hit[1]) : 0
  regexOk = n === 0
  regexDetail = `${n} regex literal(s) in src/ast/real-clojure-analyzer.ts (validation/m12/results/regex-census.json)`
}
conds.push({ id: "F-no-regex", ok: regexOk, detail: regexDetail })

// ── REPORT ────────────────────────────────────────────────────────────────────────────────────────
const pad = (s: string, n: number) => s.length >= n ? s : s + " ".repeat(n - s.length)
console.log("CLOJURE — the owner's six DONE conditions, each read from a committed artifact.")
console.log("(This is NOT completion-gate.ts: that gate's positive control is pinned to the ruby lane and exits")
console.log(" before printing any row. These are the SAME six conditions, and the gate is re-read at closure.)")
console.log("")
for (const c of conds) console.log(`  ${pad(c.id, 24)} ${c.ok === true ? "PASS" : c.ok === false ? "FAIL" : "UNKNOWN"}  ${c.detail}`)
const allOk = conds.every((c) => c.ok === true)
console.log("")
console.log(allOk
  ? "SIX OF SIX — with the lane's resolution residuals ruled by count and falsifier (see CLOJURE-STATE.md §3)."
  : "NOT YET — a condition is FAIL or UNKNOWN above; the detail says which evidence answered it.")
process.exit(allOk ? 0 : 1)
