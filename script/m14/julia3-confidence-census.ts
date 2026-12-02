#!/usr/bin/env bun
/**
 * julia3-confidence-census.ts — JULIA, PASS 3: is the confidence column a MEASUREMENT or a DECORATION?
 *
 * ## THE QUESTION, AND WHY A HISTOGRAM CANNOT ANSWER IT
 *
 * The Lead's 150-file draw measured julia as the only lane with essentially NO distribution:
 *
 *     calls       6,007 rows — 100% at 1.0
 *     references  2,342 rows —  98% at 1.0
 *     uses        1,308 rows — 100% at 0.9
 *     imports/contains/instantiates/decorates — 100% at 1.0 or 0.9
 *
 * A histogram of that shape has two possible readings and the histogram cannot tell them apart:
 *
 *   (A) HONEST — the analyzer emits a row only after it knows something, so 1.0 means "I am
 *       certain this relation is WRITTEN in this file". Emission certainty and resolution
 *       certainty would then be different columns, and julia's `calls` target would be the
 *       callee's SPELLING rather than a chosen declaration.
 *   (B) DECORATION — the number is a constant typed at each site and never exercised, so the
 *       column says nothing a reader can act on. Under the honesty contract (§4) a distribution
 *       dominated by sub-0.7 rows is a heuristic; a distribution with no sub-0.7 rows at all is
 *       either a lane that only emits facts or a lane whose number is a sticker.
 *
 * THE MEASUREMENT THAT SEPARATES THEM IS NOT THE HISTOGRAM. It is: for every class where the
 * analyzer COULD be wrong about which declaration a name means — multiple dispatch, a `Base.<leaf>`
 * extension called bare, a leaf declared by many owners, a C symbol named inside a string literal —
 * does the emitted row at 1.0 CLAIM a binding, or does it claim only a spelling? A row that emits
 * the spelling and leaves resolution to the gate is honest at 1.0 by construction; a row that
 * picks one of N candidates and stamps 1.0 on the pick is a defect.
 *
 * So this instrument, per `calls` row, does three separate things:
 *
 *   1. HISTOGRAM per type, plus the ABSENT detector (a value that was never set is stored as 1.0
 *      by `parallel-indexer.ts:6486` `rel.confidence || 1.0`, so an absent field must be counted
 *      HERE, at the emission site, or it is invisible — the fleet defect recorded in
 *      `CONFIDENCE-ABSENCE-PROMOTED-TO-CERTAINTY.md`).
 *   2. EMISSION SITE — the metadata signature that identifies which branch wrote the row
 *      (`isForeignCall`, `isMacroCall`, `isBroadcastCall`, `isOperatorApplication`, `isInclude`,
 *      `isDynamicInclude`, `isTypeConstruction`, plain), because "1.0" on a `ccall` and "1.0" on
 *      `f(x)` are different claims and one histogram cell cannot say so.
 *   3. DOUBT CLASS — built from the PROJECT's own declaration table (not the analyzer's metadata),
 *      which is the independent side: for each call target, how many files declare it, how many
 *      declarations answer to it and in how many kinds. The 513-row cross-owner class (355 + 158,
 *      pass 1 §2.5) is exactly the set where a receiver would be needed to choose — so those rows
 *      are where a 1.0 that CLAIMED a binding would be visible.
 *
 * ## THE CONTROL, RUN BEFORE ANY CORPUS ROW IS READ
 *
 * A measured ZERO is only a deliverable if the instrument can fire. The absent-confidence detector
 * is exercised against six planted records (number, zero-free number, `undefined`, `null`, `NaN`,
 * string `"0.9"`) and their six distinctions are asserted. It is fatal.
 *
 * ## POPULATION, DECLARED
 *
 * `--repo=<name>` (whole named repo) or `--sample=N` (contiguous prefix). Production `parseFile`.
 * The declaration table is built from the SAME arm, so a class is a fact about this population and
 * never a projection onto the corpus.
 *
 *   BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
 *     bun run script/m14/julia3-confidence-census.ts --repo=DataFrames.jl --out validation/...json
 *
 * READ-ONLY. Writes only --out.
 */
import { statSync, readdirSync } from "node:fs"
import * as path from "node:path"

const ROOT = path.resolve((import.meta as any).dirname ?? path.dirname(process.argv[1] ?? "."), "..", "..")
const CORPUS = process.env.BB_CORPUS_ROOT ?? path.join(ROOT, ".corpus")
const SIZE_CAP = 1024 * 1024

const argv = process.argv.slice(2)
const arg = (n: string): string | undefined => {
  const eq = argv.find((a) => a.startsWith(n + "="))
  if (eq) return eq.slice(n.length + 1)
  const i = argv.indexOf(n)
  return i >= 0 && i + 1 < argv.length && !argv[i + 1]!.startsWith("--") ? argv[i + 1] : undefined
}
const REPO = arg("--repo")
const SAMPLE = Number(arg("--sample") ?? 0)
const OUT = arg("--out")

// ── THE CONTROL, BEFORE ANYTHING ELSE ──────────────────────────────────────
{
  const planted: any[] = [
    { type: "calls", confidence: 1.0 },
    { type: "calls", confidence: 0.9 },
    { type: "calls" }, // never set — the fleet defect's shape
    { type: "calls", confidence: null },
    { type: "calls", confidence: Number.NaN },
    { type: "calls", confidence: "1.0" }, // a string is not a number
  ]
  const got = planted.map((p) => (typeof p.confidence === "number" && Number.isFinite(p.confidence) ? p.confidence : null))
  const want = [1.0, 0.9, null, null, null, null]
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    console.error(`CONTROL FAILURE — absent-confidence detector does not separate number/undefined/null/NaN/string: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`)
    process.exit(6)
  }
  console.error("control: absent-confidence detector FIRES on undefined/null/NaN/string and KEEPS numbers — 6 planted cases, all 6 distinguished")
}

function gitTracked(dir: string): string[] {
  const BunAny: any = (globalThis as any).Bun
  if (!BunAny?.spawnSync) return []
  const r = BunAny.spawnSync(["git", "-C", dir, "ls-files", "-z", "--", "*.jl"], { stdout: "pipe", stderr: "pipe" })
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
const files = SAMPLE > 0 ? admitted.slice(0, SAMPLE) : admitted
if (files.length === 0) {
  console.error(`CONTROL FAILURE — population 0 admitted from ${CORPUS}${REPO ? ` repo=${REPO}` : ""}.`)
  process.exit(5)
}
if (REPO && repos.length === 0) {
  console.error(`CONTROL FAILURE — --repo=${REPO} matched no directory under ${CORPUS}.`)
  process.exit(5)
}

const { parseFile } = await import("../../src/ast/pool-worker")

interface Row {
  type: string
  conf: number | null
  raw: unknown
  file: string
  line: number | null
  source: string
  target: string
  meta: Record<string, any>
  metadataKeys: string[]
}

const rows: Row[] = []
let parsed = 0
let threw = 0
// leaf -> [{ file, kind }] built from the SAME arm's symbols
const decls = new Map<string, Array<{ file: string; kind: string }>>()

for (const f of files) {
  let r: any
  try {
    r = await parseFile(f.abs, f.rel, {} as any)
  } catch (e: any) {
    threw++
    continue
  }
  parsed++
  for (const s of r?.symbols ?? []) {
    const name = String(s?.name ?? "")
    if (!name) continue
    const arr = decls.get(name) ?? []
    arr.push({ file: f.rel, kind: String(s?.kind ?? "?") })
    decls.set(name, arr)
  }
  for (const rel of r?.relationships ?? []) {
    const raw = rel?.confidence
    rows.push({
      type: String(rel?.type ?? rel?.relationshipType ?? "?"),
      conf: typeof raw === "number" && Number.isFinite(raw) ? raw : null,
      raw,
      file: f.rel,
      line: typeof rel?.line_number === "number" ? rel.line_number : null,
      source: String(rel?.source ?? ""),
      target: String(rel?.target ?? ""),
      meta: (rel?.metadata ?? {}) as Record<string, any>,
      metadataKeys: Object.keys(rel?.metadata ?? {}).sort(),
    })
  }
}

// ── 1. HISTOGRAM per type ──────────────────────────────────────────────────
const BUCKETS = ["<0.7", "0.7", "0.75", "0.8", "0.85", "0.9", "0.95", "1.0", ">1.0", "ABSENT"]
const bucketOf = (c: number | null): string => {
  if (c === null) return "ABSENT"
  if (c < 0.7) return "<0.7"
  if (c > 1.0) return ">1.0"
  for (const k of ["0.7", "0.75", "0.8", "0.85", "0.9", "0.95", "1.0"]) if (Math.abs(Number(k) - c) < 1e-9) return k
  return "<0.7"
}

const perType: Record<string, any> = {}
for (const r of rows) {
  const t = (perType[r.type] ??= { edges: 0, hist: Object.fromEntries(BUCKETS.map((b) => [b, 0])), absent: 0, distinct: {} as Record<string, number> })
  t.edges++
  t.hist[bucketOf(r.conf)]++
  if (r.conf === null) t.absent++
  else t.distinct[String(r.conf)] = (t.distinct[String(r.conf)] ?? 0) + 1
}

// ── 2. EMISSION SITE for `calls` (and every type, cheaply) ─────────────────
// The branch that wrote the row is named by the metadata it stamps. These are the
// analyzer's OWN markers (read from the emit sites in real-julia-analyzer.ts), so the
// class is a fact about the emitter, not a guess by this instrument.
function emissionSite(r: Row): string {
  const m = r.meta
  if (m.isForeignCall) return m.via === "ccall" ? "calls:ccall-foreign" : "calls:@ccall-foreign"
  if (m.isMacroCall) return "calls:macro"
  if (m.isBroadcastCall) return "calls:broadcast"
  if (m.isOperatorApplication) return "calls:adjoint-prime"
  if (m.isDynamicInclude) return "calls:dynamic-include"
  if (m.isForeignCall === false) return "calls:?"
  if (m.isTypeConstruction) return "instantiates:ctor"
  if (m.isQualifiedReference) return "references:qualified-0.95"
  if (m.isTypeReference) return "references:type-ref"
  if (m.isFieldRead) return "uses:field-read"
  if (m.isJuliaInclude) return "part_of:include"
  if (m.isMacroDecorator) return "decorates:macro"
  if (m.isSubtype) return "extends:subtype"
  if (m.isImport) return "references:import"
  if (m.importForm) return "imports"
  if (m.exportForm) return "exports"
  if (m.decoratorName) return "decorates:macro"
  if (r.type === "calls") return "calls:plain"
  if (r.type === "contains") return "contains"
  if (r.type === "overrides") return "overrides"
  return `${r.type}:unmarked`
}

const bySite: Record<string, any> = {}
for (const r of rows) {
  const s = emissionSite(r)
  const b = (bySite[s] ??= { rows: 0, absent: 0, confs: {} as Record<string, number>, types: {} as Record<string, number>, examples: [] as string[] })
  b.rows++
  b.types[r.type] = (b.types[r.type] ?? 0) + 1
  if (r.conf === null) b.absent++
  else b.confs[String(r.conf)] = (b.confs[String(r.conf)] ?? 0) + 1
  if (b.examples.length < 3) b.examples.push(`${r.file}:${r.line ?? "?"} ${r.source} -> ${r.target}`)
}

// ── 3. DOUBT CLASS from the PROJECT's declaration table ────────────────────
// This is the INDEPENDENT side: the analyzer never says which declaration a bare leaf
// means, so this counts what the project actually offers. Classes follow pass 1 §2.5.
function doubtClass(target: string): { cls: string; files: number; decls: number; kinds: number } {
  const bare = target.includes(".") ? null : target
  if (bare === null) {
    // a qualified spelling: resolution is about the PATH, not a leaf collision
    const head = target.slice(0, target.indexOf("."))
    const hd = decls.get(head)
    return { cls: hd && hd.length > 0 ? "qualified:head-declared" : "qualified:head-external", files: new Set((hd ?? []).map((d) => d.file)).size, decls: (hd ?? []).length, kinds: new Set((hd ?? []).map((d) => d.kind)).size }
  }
  const d = decls.get(bare) ?? []
  if (d.length === 0) return { cls: "bare:declared-nowhere", files: 0, decls: 0, kinds: 0 }
  const fs = new Set(d.map((x) => x.file))
  const ks = new Set(d.map((x) => x.kind))
  if (fs.size === 1 && d.length === 1) return { cls: "bare:unique", files: 1, decls: 1, kinds: ks.size }
  if (fs.size === 1 && ks.size === 1) return { cls: "bare:multi-method", files: 1, decls: d.length, kinds: 1 }
  if (fs.size === 1) return { cls: "bare:multi-kind-one-file", files: 1, decls: d.length, kinds: ks.size }
  return { cls: "bare:cross-owner", files: fs.size, decls: d.length, kinds: ks.size }
}

const callsRows = rows.filter((r) => r.type === "calls")
const callsByDoubt: Record<string, any> = {}
for (const r of callsRows) {
  const dc = doubtClass(r.target)
  const b = (callsByDoubt[dc.cls] ??= { rows: 0, absent: 0, confs: {} as Record<string, number>, sites: {} as Record<string, number>, examples: [] as string[] })
  b.rows++
  const s = emissionSite(r)
  b.sites[s] = (b.sites[s] ?? 0) + 1
  if (r.conf === null) b.absent++
  else b.confs[String(r.conf)] = (b.confs[String(r.conf)] ?? 0) + 1
  if (b.examples.length < 3) b.examples.push(`${r.file}:${r.line ?? "?"} ${r.source} -> ${r.target} (files=${dc.files} decls=${dc.decls} kinds=${dc.kinds})`)
}
const crossOwnerRows = callsRows.filter((r) => doubtClass(r.target).cls === "bare:cross-owner").length

// ── 4. DOES THE ROW CLAIM A SPELLING OR A BINDING? ─────────────────────────
// The decisive test, and it needs no oracle: julia's calls target is the callee's
// spelling in the tree. So for a cross-owner leaf the analyzer must emit exactly ONE
// row per call site, carrying the bare spelling — not N rows, one per candidate
// declaration. `rowsPerSite` measures that; `targetIsSpelling` measures that the target
// is a name, never a qualified owner-disambiguated key a resolver would have produced.
const perSiteCount = new Map<string, number>()
for (const r of callsRows) {
  const k = `${r.file}:${r.line}`
  perSiteCount.set(k, (perSiteCount.get(k) ?? 0) + 1)
}
const sitesWithMoreThanOne = [...perSiteCount.entries()].filter(([, n]) => n > 1)
const multiSiteKinds: Record<string, number> = {}
for (const [k, n] of sitesWithMoreThanOne) {
  const at = callsRows.filter((r) => `${r.file}:${r.line}` === k)
  const key = at.map((r) => (r.meta.isForeignCall ? "foreign+ccall" : "call")).sort().join("+") || "?"
  multiSiteKinds[`n=${n}:${key}`] = (multiSiteKinds[`n=${n}:${key}`] ?? 0) + 1
}

// ── 5. THE 1.0-IS-A-FABRICATION CONTROL ────────────────────────────────────
// If 1.0 means "I am certain this relation was written", then a 1.0 row whose
// TARGET is not a name is a fabrication stamped with maximum certainty — the exact
// defect shape that would make the column decoration regardless of its histogram.
// A name here is conservative on purpose: an identifier, an operator, a dotted path,
// a quoted operator (`:(==)`), a `var"…"` binding, or a foreign symbol named in a
// string literal (which is a NAME the source states, not a span). Whitespace, a
// newline, or a `$(…)` splice inside a target is a SPAN, and a span is not a name.
const isNameShaped = (t: string): boolean => {
  if (!t || t.length === 0) return false
  if (/[\n\r\t]/.test(t)) return false
  if (/\$\(/.test(t)) return false
  if (/\s/.test(t.trim()) !== false && t !== t.trim()) return false
  // `:(==)`, `:<`, `var"x"`, `Base.:(==)`, `A.B.C`, `f`, `!`, `'` — every shape the
  // analyzer's own resolvers (`fieldPath`, `quotedName`, `macroNameOf`) can emit.
  return /^[^\s]+$/.test(t)
}
const highRows = rows.filter((r) => r.conf !== null && Math.abs(r.conf - 1.0) < 1e-9)
const highNotName = highRows.filter((r) => !isNameShaped(r.target))
const allNotName = rows.filter((r) => r.conf !== null && !isNameShaped(r.target))

const report = {
  instrument: "script/m14/julia3-confidence-census.ts",
  oneZeroNameControl: {
    rowsAtOne: highRows.length,
    rowsAtOneWithNonNameTarget: highNotName.length,
    nonNameAtOne: highNotName.slice(0, 10).map((r) => `${r.type} ${r.file}:${r.line} ${r.source} -> ${JSON.stringify(r.target)}`),
    rowsAnyConfWithNonNameTarget: allNotName.length,
    nonNameAnyConf: allNotName.slice(0, 10).map((r) => `${r.type}@${r.conf} ${r.file}:${r.line} ${r.source} -> ${JSON.stringify(r.target)}`),
  },
  population: { corpus: CORPUS, repo: REPO ?? null, sample: SAMPLE || "all", populationMode: SAMPLE > 0 ? "contiguous-prefix" : "all", admitted: whole, measured: files.length, bounded: whole !== files.length, parsed, threw },
  storeFillRule: "parallel-indexer.ts:6486 `rel.confidence || 1.0` — an absent field is stored as 1.0",
  totals: { edges: rows.length, absent: rows.filter((r) => r.conf === null).length, callsRows: callsRows.length, crossOwnerCalls: crossOwnerRows },
  perType,
  bySite,
  callsByDoubt,
  rowsPerSite: { sites: perSiteCount.size, sitesWithMoreThanOne: sitesWithMoreThanOne.length, shapes: multiSiteKinds, examples: sitesWithMoreThanOne.slice(0, 5).map(([k, n]) => `${k} -> ${n}`) },
  distinctConfidenceValues: [...new Set(rows.filter((r) => r.conf !== null).map((r) => String(r.conf)))].sort(),
}

if (OUT) {
  const { writeFileSync } = await import("node:fs")
  writeFileSync(OUT, JSON.stringify(report, null, 2))
}

// ── the printed census ─────────────────────────────────────────────────────
const P = (x: string, n: number) => x.padEnd(n)
console.log(`julia confidence census — ${files.length} of ${whole} admitted file(s)${REPO ? ` (repo=${REPO})` : ""}, parsed ${parsed}, threw ${threw}`)
console.log(`store fill rule: ${report.storeFillRule}`)
console.log(`edges ${rows.length} · ABSENT ${report.totals.absent} · distinct confidence values: ${report.distinctConfidenceValues.join(", ")}`)
console.log("")
console.log("PER TYPE")
console.log(P("type", 14) + P("edges", 8) + P("ABSENT", 9) + P("<0.7", 8) + BUCKETS.filter((b) => !["<0.7", "ABSENT"].includes(b)).map((b) => P(b, 8)).join(""))
for (const [t, d] of Object.entries(perType).sort((a, b) => (b[1] as any).edges - (a[1] as any).edges)) {
  const x = d as any
  console.log(P(t, 14) + P(String(x.edges), 8) + P(String(x.absent), 9) + P(String(x.hist["<0.7"]), 8) + BUCKETS.filter((b) => !["<0.7", "ABSENT"].includes(b)).map((b) => P(String(x.hist[b]), 8)).join(""))
}
console.log("")
console.log("BY EMISSION SITE (metadata marker → which branch of real-julia-analyzer.ts wrote it)")
for (const [s, d] of Object.entries(bySite).sort((a, b) => (b[1] as any).rows - (a[1] as any).rows)) {
  const x = d as any
  console.log(`  ${P(s, 28)} rows ${P(String(x.rows), 7)} absent ${P(String(x.absent), 4)} conf ${JSON.stringify(x.confs)}`)
  for (const e of x.examples) console.log(`      e.g. ${e}`)
}
console.log("")
console.log("CALLS BY DOUBT CLASS (honest classes — never summed with confidence)")
console.log(`  ${P("class", 30)}${P("rows", 8)}${P("absent", 8)} conf`)
for (const [c, d] of Object.entries(callsByDoubt).sort((a, b) => (b[1] as any).rows - (a[1] as any).rows)) {
  const x = d as any
  console.log(`  ${P(c, 30)}${P(String(x.rows), 8)}${P(String(x.absent), 8)} ${JSON.stringify(x.confs)}`)
  console.log(`      sites: ${JSON.stringify(x.sites)}`)
  for (const e of x.examples) console.log(`      e.g. ${e}`)
}
console.log("")
console.log(`ROWS PER CALL SITE — the binding-claim test: ${perSiteCount.size} sites, ${sitesWithMoreThanOne.length} carrying more than one calls row`)
console.log(`  shapes: ${JSON.stringify(multiSiteKinds)}`)
for (const e of report.rowsPerSite.examples) console.log(`  ${e}`)
console.log("")
const below07 = rows.filter((r) => r.conf !== null && r.conf < 0.7).length
console.log(`SUB-0.7 FLOOR: ${below07} of ${rows.length} rows (${((below07 / rows.length) * 100).toFixed(1)}%)`)
const absent = report.totals.absent
console.log(`ABSENT: ${absent} — ${absent === 0 ? "a measured zero with the control above proven able to fire" : "NON-ZERO, each row printed above"}`)
if (absent > 0) {
  console.error(`\nFAIL: ${absent} row(s) carry no confidence — each is stored as 1.0 by the fleet fill rule.`)
  process.exit(7)
}
console.log("")
console.log(`1.0-IS-A-NAME CONTROL: ${report.oneZeroNameControl.rowsAtOne} rows at 1.0 · ${report.oneZeroNameControl.rowsAtOneWithNonNameTarget} with a NON-NAME target`)
for (const e of report.oneZeroNameControl.nonNameAtOne) console.log(`  non-name at 1.0: ${e}`)
console.log(`  (any confidence) ${report.oneZeroNameControl.rowsAnyConfWithNonNameTarget} non-name target row(s) in the whole arm`)
for (const e of report.oneZeroNameControl.nonNameAnyConf) console.log(`  non-name any conf: ${e}`)
if (report.oneZeroNameControl.rowsAtOneWithNonNameTarget > 0) {
  console.error(`\nNOTE: a 1.0 row with a non-name target is a FABRICATION at maximum certainty.`)
  process.exit(8)
}
