#!/usr/bin/env node
/**
 * dart-bykind-merge.mjs — SUM A LANE'S CHUNKED WHOLE-POPULATION ARM INTO ONE PER-KIND BLOCK, OR REFUSE.
 *
 * WHY THIS EXISTS. `kind-block.mjs` derives clause 6's block from ONE whole-population log, and it
 * REFUSES a log with no `population:` line, no `degraded` line, `degraded > 0`, or parse failures.
 * That is exactly right for a lane that fits one process. dart does not: its population is 33,752
 * tracked files and the gate's single-process path dies well before that. So dart is measured as
 * DISJOINT SLICES and the per-kind numbers must be SUMMED — and a sum is only a measurement if the
 * slices TILE.
 *
 * WHAT IT REFUSES, and each refusal is a defect this programme has already paid for once:
 *   (1) a slice with no `population:` line            — a count with no population
 *   (2) a slice with no `degraded (regex fallback):` line — UNKNOWN is not clean
 *   (3) a slice with `degraded > 0`                   — a degraded run cannot source a ruling
 *   (4) a slice with parse failures > 0               — a failed run cannot source a ruling
 *   (5) a slice with no TABLE 1                        — refusing to guess which per-kind table to read
 *   (6) a slice whose TABLE 1 lacks one of the 14 kinds — every kind must be present
 *   (7) a kind appearing twice INSIDE one slice's TABLE 1 — a parsing defect, not a duplicate table
 *   (8) slices whose claimed totals DISAGREE          — they measured different populations
 *   (9) a gap, an overlap, or a shortfall in [0, end) — the sum is then not the population's
 *  (10) a slice whose parsed count is not the width of its claimed range
 *  (11) NO slices at all
 *
 * ★ TABLE 1 ONLY. A gate log carries a second per-kind TABLE 2 (a pooled corpus key space) that the
 * gate itself says is NOT the verdict's scope. Reading it would source clause 6 from the wrong table.
 *
 * ★ THE POPULATION STRING MUST BE ONE STRING. Slices are slices of ONE admitted list, so every
 * slice's `population:` line agrees on `admitted=` only if the run was sliced from the same corpus
 * root. A differing `admitted=` is a REFUSAL, not a warning: summing across two populations is the
 * defect clause 3 names.
 *
 * Usage: node script/m14/dart-bykind-merge.mjs --dir <logdir> [--population N] [--json]
 */
import { readFileSync, readdirSync, existsSync } from "node:fs"
import * as path from "node:path"

const KINDS = ["calls", "imports", "extends", "implements", "uses", "references", "contains",
               "instantiates", "overrides", "exports", "decorates", "renders", "mixes_in", "part_of"]

const argv = process.argv.slice(2)
const arg = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined }
const JSON_MODE = argv.includes("--json")
const DIR = arg("--dir")
if (!DIR || !existsSync(DIR)) { console.error("usage: dart-bykind-merge.mjs --dir <logdir> [--population N] [--json]"); process.exit(2) }

const fail = (code, msg) => { console.error(`REFUSED (${code}): ${msg}`); process.exit(code) }

// The gate's chunk header, verbatim from `incoming-gate.ts`'s slice block:
//   "… admitted files [0, 2000) of 33752, and 2000 of them were measured …"
const CHUNK_RE = /admitted files \[(\d+),\s*(\d+)\) of (\d+), and (\d+) of them were measured/

function parseSlice(file) {
  const raw = readFileSync(file, "utf8").replace(/\0/g, "")
  const lines = raw.split("\n")

  const popLine = lines.find((l) => l.trim().startsWith("population:"))
  if (!popLine) fail(1, `${path.basename(file)} carries no "population:" line — a count with no population is not a measurement`)
  const popStr = popLine.trim().replace(/^population:\s*/, "")

  const deg = raw.match(/degraded \(regex fallback\): (\d+)/)
  if (!deg) fail(2, `${path.basename(file)} carries no "degraded (regex fallback):" line — UNKNOWN is not clean`)
  if (Number(deg[1]) > 0) fail(3, `${path.basename(file)} reports degraded (regex fallback): ${deg[1]} — a degraded run cannot source a ruling`)
  const failedM = raw.match(/parse failures: (\d+)/)
  if (failedM && Number(failedM[1]) > 0) fail(4, `${path.basename(file)} reports ${failedM[1]} parse failure(s) — a failed run cannot source a ruling`)

  const c = raw.match(CHUNK_RE)
  if (!c) fail(5, `${path.basename(file)} carries no chunk-range header ("admitted files [a, b) of N") — a slice with no range cannot be tiled`)

  // TABLE 1 ONLY: from its header to the next "TABLE" header or EOF.
  const t1Start = lines.findIndex((l) => /^TABLE 1\b/.test(l.trim()))
  if (t1Start < 0) fail(5, `${path.basename(file)} carries no "TABLE 1" header — refusing to guess which per-kind table to read`)
  let t1End = lines.findIndex((l, i) => i > t1Start && /^TABLE \d/.test(l.trim()))
  if (t1End < 0) t1End = lines.length

  const perKind = new Map()
  for (const l of lines.slice(t1Start, t1End)) {
    const m = l.trim().match(/^([a-z_]+)\s+([\d,]+)\s+/)
    if (!m) continue
    if (!KINDS.includes(m[1])) continue
    if (perKind.has(m[1])) fail(7, `${path.basename(file)}: kind "${m[1]}" appears twice INSIDE TABLE 1 — that is a parsing defect, not a duplicate table`)
    perKind.set(m[1], Number(m[2].replace(/,/g, "")))
  }
  const missing = KINDS.filter((k) => !perKind.has(k))
  if (missing.length > 0) fail(6, `${path.basename(file)}: TABLE 1 has no row for: ${missing.join(", ")} — every kind must be present`)

  return {
    file: path.basename(file),
    start: Number(c[1]), end: Number(c[2]), claimedTotal: Number(c[3]), measured: Number(c[4]),
    popStr, perKind,
  }
}

const files = readdirSync(DIR).filter((f) => f.endsWith(".txt") && !f.includes(".err")).map((f) => path.join(DIR, f)).sort()
if (files.length === 0) fail(11, `no slice logs in ${DIR}`)

const slices = files.map(parseSlice).sort((a, b) => a.start - b.start)

// ONE POPULATION, ONE ADMITTED TOTAL.
const totals = [...new Set(slices.map((s) => s.claimedTotal))]
if (totals.length > 1) fail(8, `slices claim DIFFERENT admitted totals (${totals.join(", ")}) — they measured different populations and must not be summed`)
const population = arg("--population") !== undefined ? Number(arg("--population")) : totals[0]
if (population !== totals[0]) fail(8, `--population ${population} disagrees with the slices' own admitted total ${totals[0]}`)

// CONTIGUOUS FROM 0, NO OVERLAP, NO SHORTFALL, AND EVERY SLICE FULLY MEASURED.
let cursor = 0
for (const s of slices) {
  if (s.start !== cursor) fail(9, `tiling broken at ${path.basename(s.file)}: it starts at ${s.start} but the previous slice ended at ${cursor} — a gap or an overlap means the sum is not the population's`)
  if (s.measured !== s.end - s.start) fail(10, `${path.basename(s.file)}: range width is ${s.end - s.start} but ${s.measured} of them were measured — an unmeasured file inside a slice is a hole, not a measurement`)
  cursor = s.end
}
if (cursor !== population) fail(9, `the slices cover [0, ${cursor}) but the admitted population is ${population} — a shortfall means the sum is not the population's`)

const block = {}
for (const k of KINDS) block[k] = slices.reduce((a, s) => a + s.perKind.get(k), 0)

/**
 * ★ THE POPULATION CHECK, AND THE FIRST VERSION OF IT WAS A GUARD THAT REFUSED TOO MUCH.
 *
 * `populationFingerprint` is `parsed=N/M admitted=T exts=… index=…`, and `parsed`/`files.length` are
 * properties of the SLICE, not of the population: slice one parses 2,000 of its own 2,000 and slice
 * two parses 2,000 of its own 2,000. Comparing whole strings therefore REFUSED EVERY HONEST TILING —
 * demonstrated on the acceptance fixture (two contiguous clean slices, `parsed=60/60` beside
 * `parsed=40/40`), which is the same failure inverted as a guard that cannot fire.
 *
 * So the comparison keeps the parts that ARE the population (`admitted`, `exts`, `index`) and drops
 * the part that is the slice (`parsed`). Those three are exactly what clause 3 means by a different
 * population: another admitted total, another extension set, or another resolution scope.
 */
const populationSignature = (s) =>
  s.split(/\s+/).filter((t) => /^(admitted=|exts=|index=)/.test(t)).join(" ")
const sigs = new Set(slices.map((s) => populationSignature(s.popStr)))
if (sigs.size > 1) {
  fail(8, `slices carry DIFFERENT POPULATION signatures on (admitted=, exts=, index=) — ${[...sigs].join(" | ")} — one of them measured something else. (parsed= is a property of the SLICE and is deliberately not compared; each slice parses its own width.)`)
}
const fingerprint = slices[0].popStr

const out = {
  instrument: "script/m14/dart-bykind-merge.mjs",
  population,
  populationString: fingerprint,
  slices: slices.length,
  covered: `[0, ${cursor})`,
  files: slices.map((s) => ({ file: s.file, range: `[${s.start}, ${s.end})`, measured: s.measured })),
  perKind: block,
  edges: KINDS.reduce((a, k) => a + block[k], 0),
}
if (JSON_MODE) console.log(JSON.stringify(out, null, 2))
else {
  console.log(`population: ${population}   slices: ${slices.length}   covered [0, ${cursor})`)
  console.log(`from      : ${DIR}/   (every slice degraded 0, failed 0)`)
  console.log("")
  for (const k of KINDS) console.log(`  ${k.padEnd(13)} ${String(block[k]).padStart(10)}`)
  console.log(`\n  ${"(sum)".padEnd(13)} ${String(out.edges).padStart(10)}`)
}
