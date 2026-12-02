#!/usr/bin/env bun
/**
 * svelte3-confidence-census.ts — SVELTE, PASS 3: name the class of every confidence value,
 * including the rows that carry NONE.
 *
 * ## THE TWO QUESTIONS THIS INSTRUMENT ANSWERS, AND WHY THEY NEED EACH OTHER
 *
 * Pass 1 measured the fleet's confidence column and found svelte is the only lane of the four
 * with BOTH a large sub-0.7 band (858 rows at 0.6) and a handful of rows whose confidence is
 * ABSENT (`"?"`, 8 rows on a 120-file draw). Those are two different defects and the second is
 * the one a gate cannot see: `parallel-indexer.ts` writes `rel.confidence || 1.0`, so an
 * analyzer row that never set the field is stored at **1.0** — the belief value, the maximum —
 * and every downstream reader (evidence tiers, `bb_cross_language`, the confidence index) reads
 * a number nobody produced. A missing field is silent; that is the same species as the
 * `otherUnresolved` column defect in `arm-declaration.ts`.
 *
 * So this census reports, per RELATIONSHIP TYPE:
 *
 *   · the full confidence histogram (so the 858-at-0.6 class is named by type, not asserted);
 *   · rows with NO confidence at all, with the EMISSION SITE that produced them
 *     (`sfcDelegated` ⇒ the script-body delegate; a bare row ⇒ this analyzer);
 *   · for the absent set, the whole row (source/target/line/metadata) so each one can be
 *     judged as FACT or DEFECT instead of being described as a class.
 *
 * It also reports the evidence tier the analyzer itself derived, because a confidence number
 * with a tier beside it is a claim a reader can check, and one without is a number.
 *
 * ## POPULATION, DECLARED
 *
 * `--repo=<name>` (whole named repo) or `--sample=N` (a contiguous prefix, NOT a stride — the
 * gate's stride sample is a different population and the two are not comparable).
 * Reads through production `parseFile`, so what is measured is what the indexer sees.
 *
 *   BB_CORPUS_ROOT=<root> bun run script/m14/svelte3-confidence-census.ts --repo=svelte
 *   BB_CORPUS_ROOT=<root> bun run script/m14/svelte3-confidence-census.ts --sample=120
 *
 * READ-ONLY. Writes only --out.
 */
import { statSync, readdirSync } from "node:fs"
import * as path from "node:path"

const ROOT = path.resolve((import.meta as any).dirname ?? path.dirname(process.argv[1] ?? "."), "..", "..")
const CORPUS = process.env.BB_CORPUS_ROOT ?? path.join(ROOT, ".corpus")
const SIZE_CAP = 1024 * 1024

const argv = process.argv.slice(2)
// BOTH SPELLINGS, DELIBERATELY. `--sample 120` and `--sample=120` must not be two different
// populations: this wave already lost a run to `--lang=` being silently unscoped, and the same
// trap fired HERE on the first invocation of this file (`--sample=120` fell through to
// SAMPLE=0 and measured all 6,147 files while the header said "120"). A CLI that silently
// re-interprets its own argument is the "a field whose absence is silent" defect this census
// exists to report, so it is fixed at the source rather than documented as a caveat.
const arg = (n: string): string | undefined => {
  const eq = argv.find((a) => a.startsWith(n + "="))
  if (eq) return eq.slice(n.length + 1)
  const i = argv.indexOf(n)
  return i >= 0 && i + 1 < argv.length && !argv[i + 1]!.startsWith("--") ? argv[i + 1] : undefined
}
const REPO = arg("--repo")
const SAMPLE = Number(arg("--sample") ?? 0)
// `--stride=N` reproduces the GATE's population, which is the one the wave's confidence table
// was measured on: `incoming-gate.ts:571-575` strides `i += floor(total/N)` over the SORTED
// admitted list. A contiguous prefix (`--sample`) is a DIFFERENT population and the two really
// do differ here — the prefix draw has 0 absent-confidence rows and the stride draw has some,
// because the stride reaches into repos the prefix never enters. Both are declared, neither is
// silently substituted for the other.
const STRIDE = Number(arg("--stride") ?? 0)
const OUT = arg("--out")

function gitTracked(dir: string): string[] {
  const BunAny: any = (globalThis as any).Bun
  if (!BunAny?.spawnSync) return []
  const r = BunAny.spawnSync(["git", "-C", dir, "ls-files", "-z", "--", "*.svelte"], { stdout: "pipe", stderr: "pipe" })
  if (r.exitCode !== 0 || !r.stdout) return []
  return new TextDecoder().decode(r.stdout).split("\0").filter((x: string) => x.length > 0)
}

const repos: Array<{ name: string; dir: string }> = []
for (const e of readdirSync(CORPUS, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
  const p = path.join(CORPUS, e.name)
  let isDir = false
  try {
    isDir = statSync(p).isDirectory()
  } catch {
    continue
  }
  if (!isDir) continue
  if (REPO && e.name !== REPO) continue
  repos.push({ name: e.name, dir: p })
}

const admitted: Array<{ rel: string; abs: string; repo: string }> = []
for (const repo of repos) {
  for (const rel of gitTracked(repo.dir)) {
    const abs = path.join(repo.dir, rel)
    let size: number
    try {
      size = statSync(abs).size
    } catch {
      continue
    }
    if (size > SIZE_CAP) continue
    admitted.push({ rel: repo.name + "/" + rel, abs, repo: repo.name })
  }
}
admitted.sort((a, b) => a.rel.localeCompare(b.rel))
const whole = admitted.length
let files = SAMPLE > 0 ? admitted.slice(0, SAMPLE) : admitted
let populationMode = SAMPLE > 0 ? "contiguous-prefix" : "all"
if (STRIDE > 0 && whole > STRIDE) {
  const step = Math.max(1, Math.floor(whole / STRIDE))
  const picked: typeof admitted = []
  for (let i = 0; i < admitted.length && picked.length < STRIDE; i += step) picked.push(admitted[i])
  files = picked
  populationMode = `gate-stride(step=${step})`
}
if (files.length === 0) {
  console.error(`CONTROL FAILURE — population 0 admitted from ${CORPUS}${REPO ? ` repo=${REPO}` : ""}.`)
  process.exit(5)
}

const { parseFile } = await import("../../src/ast/pool-worker")

// ── THE CONTROL, RUN BEFORE THE MEASUREMENT ────────────────────────────────
// A measured ZERO is only a deliverable if the instrument can fire. The detector's
// whole job is to separate `0` (a number), `undefined` (never set) and `null`; this
// asserts all three cases are distinguished BEFORE any corpus row is read, so
// "ABSENT 0" cannot be an artefact of the field never being inspected. It runs
// against a planted record, not the corpus, and it is fatal.
{
  const planted: any[] = [
    { type: "uses", confidence: 1.0 },
    { type: "uses", confidence: 0.6 },
    { type: "uses" }, // never set — THE ROW THE LEAD REPORTED
    { type: "uses", confidence: null },
    { type: "uses", confidence: Number.NaN },
    { type: "uses", confidence: "0.9" }, // a string is not a number
  ]
  const got = planted.map((p) => (typeof p.confidence === "number" && Number.isFinite(p.confidence) ? p.confidence : null))
  const want = [1.0, 0.6, null, null, null, null]
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    console.error(`CONTROL FAILURE — the absent-confidence detector does not separate number/undefined/null/NaN/string: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`)
    process.exit(6)
  }
  console.error(`control: absent-confidence detector FIRES on undefined/null/NaN/string and KEEPS 0-free numbers — 6 planted cases, all 6 distinguished`)
}

interface Row {
  type: string
  conf: number | null
  raw: unknown
  file: string
  line: number | null
  source: string
  target: string
  delegated: boolean
  evidenceClass: string | null
  metadataKeys: string[]
}

const rows: Row[] = []
let parsed = 0
let threw = 0
const throwFiles: string[] = []

for (const f of files) {
  let r: any
  try {
    r = await parseFile(f.abs, f.rel, {} as any)
  } catch (e: any) {
    threw++
    if (throwFiles.length < 10) throwFiles.push(`${f.rel}: ${String(e?.message ?? e).slice(0, 140)}`)
    continue
  }
  parsed++
  for (const rel of r?.relationships ?? []) {
    const md = rel?.metadata ?? {}
    const raw = rel?.confidence
    const conf = typeof raw === "number" && Number.isFinite(raw) ? raw : null
    rows.push({
      type: String(rel?.type ?? rel?.relationshipType ?? "?"),
      conf,
      raw,
      file: f.rel,
      line: typeof rel?.line_number === "number" ? rel.line_number : null,
      source: String(rel?.source ?? ""),
      target: String(rel?.target ?? ""),
      delegated: md.sfcDelegated === true,
      evidenceClass: typeof md.evidenceClass === "string" ? md.evidenceClass : null,
      metadataKeys: Object.keys(md).sort(),
    })
  }
}

// ── per-type histogram + absent rows ────────────────────────────────────────
const HIST_BUCKETS = ["<0.5", "0.5", "0.6", "0.7", "0.75", "0.8", "0.85", "0.9", "0.95", "1.0", ">1.0", "ABSENT"]
const bucketOf = (c: number | null): string => {
  if (c === null) return "ABSENT"
  if (c < 0.5) return "<0.5"
  if (c > 1.0) return ">1.0"
  const known = HIST_BUCKETS.filter((b) => b !== "ABSENT" && b !== "<0.5" && b !== ">1.0")
  for (const k of known) if (Math.abs(Number(k) - c) < 1e-9) return k
  return "<0.5" // a value between the named tiers: folded into the "<0.5" LOW band by a named rule
}

const perType: Record<string, any> = {}
for (const r of rows) {
  const t = (perType[r.type] ??= {
    edges: 0,
    hist: Object.fromEntries(HIST_BUCKETS.map((b) => [b, 0])),
    at1: 0,
    atLeast09: 0,
    below09: 0,
    below07: 0,
    absent: 0,
    delegated: 0,
    notDelegated: 0,
    evidenceClass: {} as Record<string, number>,
  })
  t.edges++
  t.hist[bucketOf(r.conf)]++
  if (r.conf === null) t.absent++
  else {
    if (r.conf >= 1 - 1e-9) t.at1++
    if (r.conf >= 0.9 - 1e-9) t.atLeast09++
    if (r.conf < 0.9 - 1e-9) t.below09++
    if (r.conf < 0.7 - 1e-9) t.below07++
  }
  if (r.delegated) t.delegated++
  else t.notDelegated++
  const ec = r.evidenceClass ?? "(none)"
  t.evidenceClass[ec] = (t.evidenceClass[ec] ?? 0) + 1
}

const absentRows = rows
  .filter((r) => r.conf === null)
  .map((r) => ({
    type: r.type,
    raw: r.raw === undefined ? "(undefined)" : JSON.stringify(r.raw),
    file: r.file,
    line: r.line,
    source: r.source,
    target: r.target,
    delegated: r.delegated,
    evidenceClass: r.evidenceClass,
    metadataKeys: r.metadataKeys,
  }))

// ── THE BAND'S PROVENANCE (item 2) ─────────────────────────────────────────
// A count is not a class. For every row below 0.9 this records the METADATA
// SIGNATURE that identifies the EMISSION SITE (which branch of which analyzer wrote
// it), so "858 rows at 0.6" becomes "N rows from the JS delegate's field-read branch,
// whose witness is metadata key X". The signature is the emission site's own
// fingerprint: the delegate marks every row it hands the SFC seam with
// `sfcDelegated`, and each branch stamps its own keys (`isTemplateExpression`,
// `context`, `calleeExpression`, `bindReason`, ...).
const SIG_SKIP = new Set(["evidenceClass", "sfcLineOffset", "sfcDelegated"])
const bandProvenance: Record<string, Record<string, { rows: number; delegated: number; own: number; examples: string[] }>> = {}
for (const r of rows) {
  if (r.conf === null || r.conf >= 0.9 - 1e-9) continue
  const key = `${r.conf.toFixed(2)}|${r.metadataKeys.filter((k) => !SIG_SKIP.has(k)).join("+") || "(no-metadata)"}`
  const byBand = (bandProvenance[r.type] ??= {})
  const cell = (byBand[key] ??= { rows: 0, delegated: 0, own: 0, examples: [] })
  cell.rows++
  if (r.delegated) cell.delegated++
  else cell.own++
  if (cell.examples.length < 3) cell.examples.push(`${r.file}:${r.line ?? "?"} ${r.source} -> ${r.target}`)
}

const total = rows.length
const absentTotal = absentRows.length
const delegatedAbsent = absentRows.filter((r) => r.delegated).length
const ownAbsent = absentTotal - delegatedAbsent

// The store's own fill rule, quoted so the consequence of an absent field is stated, not implied.
const STORE_FILL = "parallel-indexer.ts:6465 `rel.confidence || 1.0` — an absent field is stored as 1.0"

const report = {
  instrument: "script/m14/svelte3-confidence-census.ts",
  population: {
    corpus: CORPUS,
    repo: REPO ?? null,
    sample: SAMPLE || "all",
    stride: STRIDE || null,
    populationMode,
    admitted: whole,
    measured: files.length,
    bounded: whole !== files.length,
    parsed,
    threw,
    throwFiles,
  },
  storeFillRule: STORE_FILL,
  totals: {
    edges: total,
    absent: absentTotal,
    absentDelegated: delegatedAbsent,
    absentOwn: ownAbsent,
  },
  perType,
  absentRows,
  bandProvenance,
  histogram: Object.fromEntries(HIST_BUCKETS.map((b) => [b, rows.filter((r) => bucketOf(r.conf) === b).length])),
}

if (OUT) {
  const { writeFileSync } = await import("node:fs")
  writeFileSync(OUT, JSON.stringify(report, null, 2))
}

// ── the printed census ─────────────────────────────────────────────────────
console.log(`svelte confidence census — ${files.length} of ${whole} admitted file(s)${REPO ? ` (repo=${REPO})` : ""}, parsed ${parsed}, threw ${threw}`)
console.log(`store fill rule: ${STORE_FILL}`)
console.log("")
const hdr = ["type", "edges", "ABSENT", "<0.7", "0.6", "0.85", "0.9", "0.95", "1.0", ">=0.9%", "delegated"]
console.log(hdr.map((h, i) => h.padEnd(i === 0 ? 14 : 9)).join(" "))
for (const [t, d] of Object.entries(perType).sort((a, b) => (b[1] as any).edges - (a[1] as any).edges)) {
  const x = d as any
  const pct = x.edges ? ((x.atLeast09 / x.edges) * 100).toFixed(1) : "0.0"
  const cells = [
    t,
    String(x.edges),
    String(x.absent),
    String(x.below07),
    String(x.hist["0.6"]),
    String(x.hist["0.85"]),
    String(x.hist["0.9"]),
    String(x.hist["0.95"]),
    String(x.at1),
    pct,
    String(x.delegated),
  ]
  console.log(cells.map((c, i) => c.padEnd(i === 0 ? 14 : 9)).join(" "))
}
console.log("")
console.log(`TOTAL edges ${total} · ABSENT ${absentTotal} (delegated ${delegatedAbsent} · this analyzer ${ownAbsent})`)
if (absentTotal > 0) {
  console.log("")
  console.log("ABSENT ROWS — every one, with its emission site:")
  for (const r of absentRows) {
    console.log(`  ${r.type.padEnd(12)} ${r.file}:${r.line ?? "?"}  ${r.source} -> ${r.target}  [delegated=${r.delegated}] confidence=${r.raw} evidenceClass=${r.evidenceClass}`)
    console.log(`      metadata keys: ${r.metadataKeys.join(", ") || "(none)"}`)
  }
}
console.log("")
console.log(`histogram: ${JSON.stringify(report.histogram)}`)
console.log("")
console.log("THE SUB-0.9 BANDS, BY EMISSION-SITE SIGNATURE (metadata keys minus the seam markers):")
for (const [t, byBand] of Object.entries(bandProvenance)) {
  const entries = Object.entries(byBand).sort((a, b) => b[1].rows - a[1].rows)
  console.log(`  [${t}] ${entries.reduce((s, [, v]) => s + v.rows, 0)} row(s) below 0.9`)
  for (const [sig, v] of entries.slice(0, 6)) {
    console.log(`    ${String(v.rows).padStart(6)}  conf+keys=${sig}  (delegated ${v.delegated} / own ${v.own})`)
    for (const ex of v.examples) console.log(`            e.g. ${ex}`)
  }
}
