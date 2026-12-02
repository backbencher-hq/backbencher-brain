/**
 * VUE PASS 3, UNIT 1 — AT WHAT CONFIDENCE ARE THE UNRESOLVABLE `calls` ROWS EMITTED?
 *
 * THE QUESTION (Lead, verbatim): vue's `calls` tail is 2,136 rows / 389 names where 71.3%
 * name nothing the repo declares. **At what CONFIDENCE are those unresolvable rows emitted?**
 *   - if a row that names nothing is emitted at 1.0 -> a guess published as certainty: DEFECT
 *   - if they are emitted low (0.5-0.7)            -> the column is doing its job: say so
 *
 * WHY THIS MUST BE MEASURED AT THE EMISSION SITE, NOT FROM STORED ROWS. `parallel-indexer.ts:6486`
 * stores `rel.confidence || 1.0`, so an ABSENT confidence is stored as MAXIMUM certainty and a
 * stored 1.0 cannot be distinguished from a forgotten field
 * (validation/m14/verification/CONFIDENCE-ABSENCE-PROMOTED-TO-CERTAINTY.md). So every count below
 * is read from `parseFile()`'s returned rows, and an absent field is counted as ABSENT — never
 * folded into 1.0 — with a CONTROL that proves the classifier fires on undefined/null/NaN/string
 * and keeps a real 0.
 *
 * THE DECLARED-NAME SET INCLUDES THE SIBLING SCRIPT FILES. A `calls` target is routinely a function
 * declared in a `.ts` beside the SFC, so a `.vue`-only denominator reports those rows as naming
 * nothing and manufactures the defect it is looking for. Measured earlier in this lane: a
 * `.vue`-only denominator did exactly that on `references` and inverted the band.
 *
 * CLI: npx tsx script/m14/vue3-calls-tail-confidence.ts [--repo element-plus]
 */
import { execFileSync } from "node:child_process"
import { statSync, writeFileSync } from "node:fs"
import * as path from "node:path"
import { parseFile } from "../../src/ast/pool-worker"
import { detectLanguageFromPath } from "../../src/ast/language-detection"

const CORPUS_ROOT = path.resolve(process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories")
const MAX_BYTES = 512 * 1024
function argOf(n: string): string | null {
  const i = process.argv.indexOf(n)
  return i !== -1 && i + 1 < process.argv.length ? process.argv[i + 1] : null
}
const REPO = argOf("--repo") ?? "element-plus"
const OUT = argOf("--out") ?? `validation/m14/measurements/vue3-calls-tail-confidence-${REPO}-2026-12-02.json`

/** The classifier under test, isolated so the control can exercise it directly. */
function confState(c: unknown): "number" | "ABSENT" | "null" | "NaN" | "nonnumber" {
  if (c === undefined) return "ABSENT"
  if (c === null) return "null"
  if (typeof c === "number" && Number.isNaN(c)) return "NaN"
  if (typeof c !== "number") return "nonnumber"
  return "number"
}

function tracked(repoAbs: string, patterns: string[]): string[] {
  try { return execFileSync("git", ["-C", repoAbs, "ls-files", ...patterns], { encoding: "utf8" }).split("\n").filter((x) => x.trim()) }
  catch { return [] }
}

const hits = (target: string, declared: Set<string>): boolean => {
  if (!target) return false
  if (declared.has(target)) return true
  // the delegate's binding spelling appends \u0000<kind>; the declared name is the head
  if (target.includes("\u0000") && declared.has(target.slice(0, target.indexOf("\u0000")))) return true
  const c = target.lastIndexOf(":")
  if (c !== -1 && declared.has(target.slice(c + 1))) return true
  const d = target.lastIndexOf(".")
  if (d !== -1 && declared.has(target.slice(d + 1))) return true
  return false
}

async function main() {
  const repoAbs = path.join(CORPUS_ROOT, REPO)
  statSync(repoAbs)

  // ── the population: the admitted .vue set for THIS repo ────────────────────
  const vueFiles: string[] = []
  let overCap = 0
  for (const f of tracked(repoAbs, ["*.vue"])) {
    const p = path.join(repoAbs, f)
    let s
    try { s = statSync(p) } catch { continue }
    if (s.size > MAX_BYTES) { overCap++; continue }
    if (detectLanguageFromPath(p) !== "vue") continue
    vueFiles.push(p)
  }

  // ── the declared-name set: this repo's script files + the SFCs themselves ──
  const declared = new Set<string>()
  const scriptFiles = tracked(repoAbs, ["*.ts", "*.tsx", "*.js", "*.jsx", "*.mjs", "*.cjs"])
  let scriptScanned = 0
  for (const f of scriptFiles) {
    const p = path.join(repoAbs, f)
    let s
    try { s = statSync(p) } catch { continue }
    if (s.size > MAX_BYTES) continue
    const lang = detectLanguageFromPath(p)
    if (lang !== "typescript" && lang !== "javascript" && lang !== "tsx") continue
    let res: any
    try { res = await parseFile(p, path.dirname(p), { projectRoot: path.dirname(p) }) } catch { continue }
    scriptScanned++
    for (const sy of res.symbols ?? []) { const n = String(sy.name ?? ""); if (n) declared.add(n) }
  }

  // ── the measurement: every `calls` row from the SFCs ───────────────────────
  const vueResults: Array<{ rel: string; res: any }> = []
  let vueParsed = 0
  for (const f of vueFiles) {
    let res: any
    try { res = await parseFile(f, path.dirname(f), { projectRoot: path.dirname(f) }) } catch { continue }
    vueParsed++
    vueResults.push({ rel: path.relative(repoAbs, f), res })
    for (const sy of res.symbols ?? []) { const n = String(sy.name ?? ""); if (n) declared.add(n) }
  }

  const bandsOf = (c: unknown): string => {
    const st = confState(c)
    if (st !== "number") return st
    const n = c as number
    if (n === 1) return "=1.0"
    if (n >= 0.9) return "0.9-<1.0"
    if (n >= 0.85) return "0.85-<0.9"
    if (n >= 0.7) return "0.7-<0.85"
    if (n > 0) return "<0.7"
    return "=0"
  }
  const BANDS = ["=1.0", "0.9-<1.0", "0.85-<0.9", "0.7-<0.85", "<0.7", "=0", "ABSENT", "null", "NaN", "nonnumber"]

  let calls = 0
  const bound: Record<string, number> = {}, unbound: Record<string, number> = {}
  const unboundNames = new Map<string, { rows: number; confs: Record<string, number>; samples: string[] }>()
  const boundNames = new Set<string>()
  let boundRows = 0, unboundRows = 0
  const allTargets = new Set<string>()

  for (const { rel, res } of vueResults) {
    for (const r of res.relationships ?? []) {
      if (String(r.type) !== "calls") continue
      calls++
      const tg = String(r.target ?? "")
      const b = bandsOf(r.confidence)
      const ok = hits(tg, declared)
      if (ok) { bound[b] = (bound[b] ?? 0) + 1; boundRows++; boundNames.add(tg) }
      else {
        unbound[b] = (unbound[b] ?? 0) + 1; unboundRows++
        const rec = unboundNames.get(tg) ?? { rows: 0, confs: {}, samples: [] }
        rec.rows++
        rec.confs[b] = (rec.confs[b] ?? 0) + 1
        if (rec.samples.length < 3) rec.samples.push(`${rel}:${r.line_number ?? "?"} ${String(r.source)} -> ${tg}`)
        unboundNames.set(tg, rec)
      }
      allTargets.add(tg)
    }
  }

  // ── CONTROL: the classifier must fire on every non-number and keep a real 0 ─
  const controlCases: Array<[string, unknown, string]> = [
    ["undefined", undefined, "ABSENT"], ["null", null, "null"], ["NaN", Number.NaN, "NaN"],
    ["string", "0.9", "nonnumber"], ["0", 0, "number"], ["0.5", 0.5, "number"], ["1", 1, "number"],
  ]
  const control = controlCases.map(([label, v, want]) => {
    const got = confState(v)
    const band = got === "number" ? bandsOf(v) : got
    return { label, want, got, band, ok: got === want }
  })
  const controlOk = control.every((c) => c.ok)

  const pct = (x: number, n: number) => (n ? Number(((100 * x) / n).toFixed(1)) : 0)
  const out = {
    instrument: "script/m14/vue3-calls-tail-confidence.ts",
    generatedAt: new Date().toISOString(),
    head: execFileSync("git", ["-C", process.cwd(), "rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    query: `repo=${REPO}: parseFile() over every git-tracked *.vue (<=512KB, detected vue); for each relationship with type=="calls" classify confidence at the EMISSION SITE (undefined/null/NaN/string never folded into 1.0) and test whether the target names a symbol declared anywhere in ${REPO}'s .vue + .ts/.tsx/.js/.jsx tracked set`,
    population: {
      repo: REPO, repoPath: repoAbs,
      vueTracked: tracked(repoAbs, ["*.vue"]).length, vueAdmitted: vueFiles.length, vueParsed,
      overCap, scriptFilesTracked: scriptFiles.length, scriptScanned, declaredNames: declared.size,
    },
    calls: {
      rows: calls, boundRows, unboundRows,
      boundPct: pct(boundRows, calls), unboundPct: pct(unboundRows, calls),
      distinctTargets: allTargets.size, distinctBoundTargets: boundNames.size, distinctUnboundTargets: unboundNames.size,
    },
    bands: BANDS,
    confidenceOfBound: Object.fromEntries(BANDS.map((b) => [b, bound[b] ?? 0])),
    confidenceOfUnbound: Object.fromEntries(BANDS.map((b) => [b, unbound[b] ?? 0])),
    topUnboundNames: [...unboundNames.entries()].sort((a, b) => b[1].rows - a[1].rows).slice(0, 25)
      .map(([name, v]) => ({ name, rows: v.rows, confs: v.confs, samples: v.samples })),
    control,
    controlOk,
  }
  writeFileSync(OUT, JSON.stringify(out, null, 2))

  const W = (s: any, n: number) => String(s).padEnd(n)
  process.stdout.write(`HEAD ${out.head}\nrepo=${REPO} vueAdmitted=${vueFiles.length} parsed=${vueParsed} scriptScanned=${scriptScanned} declaredNames=${declared.size}\n\n`)
  process.stdout.write(`calls rows=${calls}  bound=${boundRows} (${out.calls.boundPct}%)  UNBOUND=${unboundRows} (${out.calls.unboundPct}%)\n`)
  process.stdout.write(`distinct targets=${allTargets.size}  boundNames=${boundNames.size}  unboundNames=${unboundNames.size}\n\n`)
  process.stdout.write(W("band", 12) + W("bound", 9) + W("unbound", 9) + W("unbound%", 10) + "\n")
  for (const b of BANDS) {
    const u = unbound[b] ?? 0
    if (!u && !(bound[b] ?? 0)) continue
    process.stdout.write(W(b, 12) + W(bound[b] ?? 0, 9) + W(u, 9) + W(pct(u, unboundRows), 10) + "\n")
  }
  process.stdout.write(`\nCONTROL ${controlOk ? "PASS" : "FAIL"} — ${control.map((c) => `${c.label}->${c.band}`).join(" ")}\n`)
  process.stdout.write(`\nTOP UNBOUND NAMES\n`)
  for (const t of out.topUnboundNames.slice(0, 12)) process.stdout.write(`  ${W(t.name, 26)} rows=${W(t.rows, 5)} ${JSON.stringify(t.confs)}\n`)
}

main().catch((e) => { console.error(e); process.exit(1) })
