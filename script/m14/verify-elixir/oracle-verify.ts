/**
 * elixir-oracle-verify — BOTH DIRECTIONS, OVER THE WHOLE ADMITTED POPULATION.
 *
 * WHY THIS EXISTS. The differential (M14.0.F5) measures a 60-FILE DRAW, and a draw is a sample: it is
 * the canonical artifact for the sweep, but it cannot say what the rest of the population looks like.
 * Ruby closed the same gap with a whole-repo verify on rack; this is the elixir analogue.
 *
 * WHAT IT DOES. For EVERY admitted `.ex`/`.exs` file it builds the truth with the lane's own oracle
 * derivations — independent walkers over the same grammar — and the graph with the PRODUCTION entry
 * (`src/ast/pool-worker.parseFile`, the same call the arm makes), then counts, per label:
 *
 *   MISSING      a truth row the analyzer has no edge for        (the lane claims less than it should)
 *   UNEXPLAINED  an analyzer edge the truth does not derive      (the lane claims more than it should)
 *
 * BOTH ARE MEASURED ON THE SAME ROW IDENTITY THE DIFFERENTIAL USES: `label + normTarget(target)`
 * inside the file. `normTarget` is imported, not re-implemented, so this instrument and the canonical
 * one cannot drift apart about what "the same row" means.
 *
 * ⚠ SCOPE, STATED RATHER THAN IMPLIED: the truth here is the sum of the derivations this lane owns —
 * calls / instantiates / implements / references (deriveElixirEdges), contains / uses / exports
 * (elixir-contains), imports / call-instantiation / atom remote calls (elixir-gap-truth), overrides
 * (elixir-overrides). Labels those derivations do not model are NOT audited here, and the analyzer's
 * edges under an unaudited label are reported in their own bucket instead of being called
 * "unexplained" — an instrument that convicts a lane of a label it never derived is the defect this
 * note exists to prevent.
 *
 * USAGE
 *   BB_CORPUS_ROOT=/path/to/corpus npx tsx script/m14/verify-elixir/oracle-verify.ts [--json]
 */
import { readdirSync, statSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import * as path from "node:path"

const ROOT = path.resolve((import.meta as any).dirname, "..", "..", "..")
const CR = process.env.BB_CORPUS_ROOT ?? path.join(ROOT, ".corpus")
const EXTS = ["ex", "exs"]
const JSON_OUT = process.argv.includes("--json")

const { normTarget, deriveElixirEdges } = await import("../differential")
const { deriveElixirContainsTruth, deriveElixirUsesTruth, deriveElixirExportsTruth } = await import("../oracles/elixir-contains")
const { deriveElixirImportsTruth, deriveElixirCallInstantiationTruth, deriveElixirAtomRemoteCallsTruth } = await import("../oracles/elixir-gap-truth")
const { deriveElixirOverridesTruth } = await import("../oracles/elixir-overrides")

function admit(rel: string): boolean {
  const base = rel.slice(rel.lastIndexOf("/") + 1).toLowerCase()
  const dot = base.lastIndexOf(".")
  return dot >= 0 && EXTS.includes(base.slice(dot + 1))
}

function discover(): { abs: string[]; repos: number } {
  const found: string[] = []
  const repos = new Set<string>()
  let entries: string[]
  try { entries = readdirSync(CR) } catch { return { abs: [], repos: 0 } }
  for (const name of entries.sort()) {
    const dir = path.join(CR, name)
    try { if (!statSync(dir).isDirectory()) continue } catch { continue }
    try { execFileSync("git", ["-C", dir, "rev-parse", "--git-dir"], { stdio: "ignore" }) } catch { continue }
    let tracked: string[]
    try {
      tracked = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean)
    } catch { continue }
    for (const rel of tracked) {
      if (!admit(rel)) continue
      const abs = path.join(dir, rel)
      try { if (!statSync(abs).isFile()) continue } catch { continue }
      found.push(abs)
      repos.add(name)
    }
  }
  found.sort()
  return { abs: found, repos: repos.size }
}

const { parseFile } = await import("../../../src/ast/pool-worker")
const wts: any = await import("web-tree-sitter")

const { abs, repos } = discover()
if (abs.length === 0) {
  console.error(`elixir-oracle-verify: 0 admitted .ex/.exs files under ${CR}. Set BB_CORPUS_ROOT.`)
  process.exit(2)
}

// a separate parser instance: the truth must not share the analyzer's tree state
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
await ParserClass.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const grammar = await Language.load(readFileSync(path.join(ROOT, "wasm", "tree-sitter-elixir.wasm")))
const parser = new ParserClass()
parser.setLanguage(grammar)

const AUDITED = new Set(["calls", "instantiates", "implements", "references", "contains", "uses", "exports", "imports", "overrides"])
const perLabel: Record<string, { truth: number; edges: number; missing: number; unexplained: number; unaudited: number }> = {}
const bump = (label: string) => (perLabel[label] ??= { truth: 0, edges: 0, missing: 0, unexplained: 0, unaudited: 0 })
const missingSamples: string[] = []
const unexplainedSamples: string[] = []
let files = 0
let parseFailures = 0

for (const file of abs) {
  let content: string
  try { content = readFileSync(file, "utf8") } catch { continue }
  let res: any
  const repoRootOfFile = path.join(CR, file.slice((CR + path.sep).length).split(path.sep)[0])
  // same context the arm passes: a file claim is repo-relative only with a project root
  try { res = await parseFile(file, repoRootOfFile, { projectRoot: repoRootOfFile } as any) } catch { parseFailures++; continue }
  files++
  let root: any
  try { root = parser.parse(content).rootNode } catch { parseFailures++; continue }
  const truth: { label: string; target: string }[] = []
  const add = (rows: any[]) => { for (const r of rows) if (r?.label && r?.target) truth.push({ label: String(r.label), target: String(r.target) }) }
  add(deriveElixirEdges(root))
  add(deriveElixirContainsTruth(root))
  add(deriveElixirUsesTruth(root))
  add(deriveElixirExportsTruth(root))
  add(deriveElixirImportsTruth(root))
  add(deriveElixirCallInstantiationTruth(root))
  add(deriveElixirAtomRemoteCallsTruth(root))
  add(deriveElixirOverridesTruth(root))

  // row identity inside the FILE, exactly as the differential compares it
  const truthKeys = new Set<string>()
  for (const t of truth) {
    truthKeys.add(`${t.label}\u0000${normTarget(t.target)}`)
    bump(t.label).truth++
  }
  const edgeKeys = new Set<string>()
  for (const e of (res?.relationships ?? []) as any[]) {
    const label = String(e.type ?? "")
    const b = bump(label)
    b.edges++
    const key = `${label}\u0000${normTarget(String(e.target ?? ""))}`
    edgeKeys.add(key)
    if (!AUDITED.has(label)) { b.unaudited++; continue }
  }
  for (const k of truthKeys) {
    const label = k.slice(0, k.indexOf("\u0000"))
    if (!edgeKeys.has(k)) {
      bump(label).missing++
      if (missingSamples.length < 40) missingSamples.push(`${label} ${k.slice(k.indexOf("\u0000") + 1)}  (${path.relative(CR, file)})`)
    }
  }
  for (const k of edgeKeys) {
    const label = k.slice(0, k.indexOf("\u0000"))
    // A LABEL THIS INSTRUMENT DERIVES NO TRUTH FOR CANNOT BE "UNEXPLAINED" (2026-11-29). `renders` and
    // `part_of` have NO derivation here (the differential derives neither), so counting their edges as
    // unexplained would convict the lane of a label the instrument never looked at — the exact error
    // this file's scope note exists to prevent. Measured before the fix: part_of 236 unexplained and
    // 247 unaudited on the same rows.
    if ((perLabel[label]?.truth ?? 0) === 0) {
      bump(label).unaudited++
      continue
    }
    if (!truthKeys.has(k)) {
      bump(label).unexplained++
      if (unexplainedSamples.length < 40) unexplainedSamples.push(`${label} ${k.slice(k.indexOf("\u0000") + 1)}  (${path.relative(CR, file)})`)
    }
  }
}

const totals = Object.values(perLabel).reduce(
  (a, r) => ({
    truth: a.truth + r.truth,
    edges: a.edges + r.edges,
    missing: a.missing + r.missing,
    unexplained: a.unexplained + r.unexplained,
  }),
  { truth: 0, edges: 0, missing: 0, unexplained: 0 },
)
const report = {
  instrument: "script/m14/verify-elixir/oracle-verify.ts — both directions, whole admitted population",
  population: { corpusRoot: CR, files, repos, parseFailures, exts: EXTS },
  totals,
  perLabel,
  missingSamples,
  unexplainedSamples,
  scope: "truth = the lane's own derivations (calls/instantiates/implements/references, contains/uses/exports, imports/call-instantiation/atom-remote, overrides); labels outside them are counted as unaudited, never as unexplained",
}
if (JSON_OUT) console.log(JSON.stringify(report, null, 1))
else {
  console.log(`elixir-oracle-verify — BOTH DIRECTIONS, ${files} files / ${repos} repos / ${parseFailures} parse failures`)
  console.log(`totals: truth ${totals.truth} · edges ${totals.edges} · MISSING ${totals.missing} · UNEXPLAINED ${totals.unexplained}`)
  console.log("")
  console.log("label".padEnd(14) + "truth".padStart(8) + "edges".padStart(9) + "missing".padStart(9) + "unexpl".padStart(8) + "unaud".padStart(8))
  for (const [label, r] of Object.entries(perLabel).sort((a, b) => b[1].edges - a[1].edges)) {
    console.log(label.padEnd(14) + String(r.truth).padStart(8) + String(r.edges).padStart(9) + String(r.missing).padStart(9) + String(r.unexplained).padStart(8) + String(r.unaudited).padStart(8))
  }
  if (missingSamples.length > 0) { console.log("\nMISSING samples:"); for (const s of missingSamples.slice(0, 15)) console.log("  " + s) }
  if (unexplainedSamples.length > 0) { console.log("\nUNEXPLAINED samples:"); for (const s of unexplainedSamples.slice(0, 15)) console.log("  " + s) }
  console.log("\nscope: " + report.scope)
}
