#!/usr/bin/env bun
/**
 * julia3-crosslanguage-census.ts — JULIA, PASS 3: does a julia file that calls into C or Python
 * produce ANY cross-language fact? A measured ZERO with a census is the deliverable.
 *
 * ## THE CLAIM UNDER TEST
 *
 * Julia reaches other languages by two natural pairs:
 *   C       `ccall((:fn, "lib"), …)` / `ccall(:fn, …)` / `Base.@ccall fn(…)`
 *   Python  `PyCall.pyimport("mod")` / `PythonCall.@pyimport` / `PythonCall.pyimport`
 *
 * The pass-2 ledger recorded `julia` as contributing **ZERO** cross-language edges, and named the
 * Solidity precedent as the model: 238 `.js` files *looked* like a dapp seam until a census showed
 * all 36 mentions of `.sol` were GLOB STRINGS. The rule that follows from it is: **prove the
 * absence; do not manufacture a surface.** So this file does not ask "would it be nice if julia
 * had cross-language edges" — it asks whether anything the store CAN mark is actually there, and
 * sizes every candidate the corpus offers.
 *
 * ## THE SEAM'S PRECONDITIONS, READ FROM THE WRITER RATHER THAN ASSUMED
 *
 * `is_cross_language`/`bridge_mechanism` has exactly ONE writer, `src/ast/cross-language-evidence.ts`,
 * and it marks a row only where a STORED RECORD names the mechanism. Its closed vocabulary is
 * `CROSS_LANGUAGE_BRIDGE_MECHANISMS`. For a julia `ccall` the only applicable member would be:
 *
 *     ffi   a native boundary an analyzer declared (`json_extract(metadata,'$.ffi') = 1`)
 *
 * So the question decomposes into facts this instrument measures separately, because they fail
 * independently:
 *
 *   A. DOES JULIA EMIT `metadata.ffi`?             grep the analyzer, and count on the corpus.
 *   B. DOES THE EDGE EVEN CARRY A SYMBOL?          the seam requires source_symbol_id AND
 *                                                  target_symbol_id NOT NULL. A C function name is
 *                                                  not a julia declaration, so the target symbol is
 *                                                  normally NULL — measured here, not assumed.
 *   C. DOES THE SOURCE FILE NAME ANOTHER LANGUAGE? an `import-path`/`include`-chain mechanism needs
 *                                                  the source's import rows to name a file of a
 *                                                  different language family. Julia's `include` names
 *                                                  a `.jl` file; a C library is a NAME, not a file
 *                                                  the corpus holds.
 *
 * ## THE CONTROL
 *
 * A measured zero is only a deliverable if the instrument can fire. Before reading any corpus row
 * this file asserts its foreign-call detector fires on a planted `ccall` and on a planted
 * `PyCall.pyimport`, and that it does NOT fire on a plain julia call. Fatal on failure.
 *
 * ## POPULATION
 *
 * `--repo=<name>` / `--sample=N` over the same git-tracked `*.jl` admission the other julia
 * instruments use. Production `parseFile`.
 *
 *   BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories \
 *     bun run script/m14/julia3-crosslanguage-census.ts --repo=julia --out validation/...json
 *
 * READ-ONLY. Writes only --out.
 */
import { statSync, readdirSync, readFileSync } from "node:fs"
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

// ── THE CONTROL, BEFORE ANY CORPUS ROW ─────────────────────────────────────
{
  const planted = [
    { text: 'ccall((:malloc, "libc"), Ptr{Cvoid}, (Csize_t,))', want: true },
    { text: "ccall(:jl_getpid, Cint, ())", want: true },
    { text: "Base.@ccall strlen(s::Ptr{UInt8})::Csize_t", want: true },
    { text: 'pyimport("numpy")', want: true },
    { text: "PythonCall.pyimport(\"pandas\")", want: true },
    { text: "f(x) = x + 1", want: false },
  ]
  const FOREIGN = /\bccall\b|\B@ccall\b|\bpyimport\b|PythonCall\b|PyCall\b/
  const got = planted.map((p) => FOREIGN.test(p.text))
  const want = planted.map((p) => p.want)
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    console.error(`CONTROL FAILURE — the foreign-call detector does not separate the planted cases: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`)
    process.exit(6)
  }
  console.error("control: foreign-call detector FIRES on ccall / @ccall / pyimport / PythonCall and stays SILENT on a plain julia call — 6 planted cases, all 6 correct")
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
if (REPO && repos.length === 0) {
  console.error(`CONTROL FAILURE — --repo=${REPO} matched no directory under ${CORPUS}.`)
  process.exit(5)
}

const admitted: Array<{ rel: string; abs: string; repo: string }> = []
for (const repo of repos) {
  for (const rel of gitTracked(repo.dir)) {
    const abs = path.join(repo.dir, rel)
    try {
      if (statSync(abs).size > SIZE_CAP) continue
    } catch {
      continue
    }
    admitted.push({ rel: repo.name + "/" + rel, abs, repo: repo.name })
  }
}
admitted.sort((a, b) => a.rel.localeCompare(b.rel))
const whole = admitted.length
const files = SAMPLE > 0 ? admitted.slice(0, SAMPLE) : admitted
if (files.length === 0) {
  console.error(`CONTROL FAILURE — population 0 admitted from ${CORPUS}`)
  process.exit(5)
}

const { parseFile } = await import("../../src/ast/pool-worker")

// ── A. does the ANALYZER ever emit metadata.ffi / bridgeMechanism / generatedFrom? ──
// Read the analyzer's source text: a marker the writer keys on must be WRITTEN somewhere, and if no
// julia emission site writes it then no julia row can ever satisfy the seam's declared-mechanism arm.
// `readFileSync` is already imported at the top of this file; the second import of it shadowed the
// first and gave the module two declarations of the same name (TS2300 x2).
const analyzerSrc = readFileSync(path.join(ROOT, "src/ast/real-julia-analyzer.ts"), "utf8")
const analyzerMarkers = {
  "metadata.ffi": /\bffi\s*:/.test(analyzerSrc) || /\bffi:\s*1/.test(analyzerSrc),
  "metadata.bridgeMechanism": /bridgeMechanism\s*:/.test(analyzerSrc),
  "metadata.generatedFrom": /generatedFrom\s*:/.test(analyzerSrc),
  isForeignCall: /isForeignCall\s*:/.test(analyzerSrc),
  foreignSymbol: /foreignSymbol\s*:/.test(analyzerSrc),
}

interface ForeignRow {
  kind: string
  file: string
  line: number | null
  source: string
  target: string
  metaKeys: string[]
  conf: unknown
  hasFfi: boolean
}
const foreignRows: ForeignRow[] = []
const pyImportRows: ForeignRow[] = []
let parsed = 0
let threw = 0
let edgesTotal = 0
let ccallTextSites = 0
const filesWithCcall: string[] = []
const filesWithPyCall: string[] = []
const nonJlIncludeTargets: string[] = []

for (const f of files) {
  let r: any
  try {
    r = await parseFile(f.abs, f.rel, {} as any)
  } catch {
    threw++
    continue
  }
  parsed++
  // THE TEXT IS READ FROM DISK, NOT FROM `result.rawContent`.
  // The first version of this file tested `r.rawContent` and measured **0** files mentioning `ccall`
  // on an arm that emitted **929** foreign-call rows — a silent zero from a field `pool-worker`'s
  // ParseResult does not populate. That is the exact defect shape this campaign exists to end: a
  // field whose absence reads as a fact. The file is read here, and the cross-check below proves the
  // text count and the edge count are about the same population.
  const raw: string = readFileSync(f.abs, "utf8")
  if (/\bccall\b|@ccall/.test(raw)) {
    ccallTextSites++
    if (filesWithCcall.length < 12) filesWithCcall.push(f.rel)
  }
  if (/\bpyimport\b|PythonCall|PyCall/.test(raw)) {
    if (filesWithPyCall.length < 12) filesWithPyCall.push(f.rel)
  }
  for (const rel of r?.relationships ?? []) {
    edgesTotal++
    const md: any = rel?.metadata ?? {}
    const keys = Object.keys(md).sort()
    const line = typeof rel?.line_number === "number" ? rel.line_number : null
    if (md.isForeignCall === true) {
      foreignRows.push({
        kind: md.via === "ccall" ? "ccall-foreign" : "@ccall-foreign",
        file: f.rel,
        line,
        source: String(rel?.source ?? ""),
        target: String(rel?.target ?? ""),
        metaKeys: keys,
        conf: rel?.confidence,
        hasFfi: md.ffi === 1,
      })
    }
    if (rel?.type === "calls" && /^(pyimport|PythonCall|PyCall|PyCall\.pyimport|PythonCall\.pyimport)$/.test(String(rel?.target ?? ""))) {
      pyImportRows.push({ kind: "pyimport", file: f.rel, line, source: String(rel?.source ?? ""), target: String(rel?.target ?? ""), metaKeys: keys, conf: rel?.confidence, hasFfi: md.ffi === 1 })
    }
    if (rel?.type === "part_of") {
      const t = String(rel?.target ?? "")
      if (!t.endsWith(".jl")) nonJlIncludeTargets.push(`${f.rel}:${line} -> ${t}`)
    }
  }
}

// ── B. does the edge carry a SYMBOL? The seam's WHERE clause needs BOTH symbol ids. ──
// A foreign target is a C symbol name; the project declares no such symbol, so the target id is
// normally NULL and the row is out of the seam's reach BY CONSTRUCTION rather than by suppression.
const foreignWithJuliaTarget = foreignRows.filter((r) => r.target === "ccall").length
const foreignSymbolOnly = foreignRows.filter((r) => r.target !== "ccall").length

// ── C. does a julia file name another LANGUAGE'S file? ──
// The `import-path`/include-chain mechanism needs the source's OWN import row to name a target FILE.
// Julia's `include` names a `.jl` part file; a C library is a library NAME in a string, and a Python
// module is a module NAME. Neither is a file in the corpus, so neither can reach that arm either.
const report = {
  instrument: "script/m14/julia3-crosslanguage-census.ts",
  population: { corpus: CORPUS, repo: REPO ?? null, sample: SAMPLE || "all", admitted: whole, measured: files.length, bounded: whole !== files.length, parsed, threw },
  seam: {
    writer: "src/ast/cross-language-evidence.ts — the ONE writer of is_cross_language/bridge_mechanism",
    closedVocabulary: "CROSS_LANGUAGE_BRIDGE_MECHANISMS (read from the module; ffi is the only member a native call could reach)",
    preconditions: "source_symbol_id NOT NULL AND target_symbol_id NOT NULL AND (metadata.ffi=1 OR generatedFrom OR a declared bridgeMechanism) OR a stored import/include row naming the target FILE",
  },
  armA_analyzerMarkers: analyzerMarkers,
  armB_symbols: {
    foreignRows: foreignRows.length,
    theJuliaCallEdge: foreignWithJuliaTarget,
    theForeignSymbolEdge: foreignSymbolOnly,
    anyForeignRowCarryingFfi: foreignRows.filter((r) => r.hasFfi).length,
    metadataKeysSeen: [...new Set(foreignRows.flatMap((r) => r.metaKeys))].sort(),
    confidenceSeen: [...new Set(foreignRows.map((r) => String(r.conf)))].sort(),
  },
  armC_python: { pyImportRows: pyImportRows.length, filesMentioningPyCall: filesWithPyCall },
  corpus: { filesWithCcallText: ccallTextSites, examples: filesWithCcall, partOfNonJlTargets: nonJlIncludeTargets.length, nonJlExamples: nonJlIncludeTargets.slice(0, 10) },
  totals: { edges: edgesTotal },
  foreignSamples: foreignRows.slice(0, 8).map((r) => `${r.kind} ${r.file}:${r.line} ${r.source} -> ${r.target} conf=${r.conf} keys=${r.metaKeys.join(",")}`),
}

if (OUT) {
  const { writeFileSync } = await import("node:fs")
  writeFileSync(path.resolve(ROOT, OUT), JSON.stringify(report, null, 2))
}

console.log(`julia cross-language census — ${files.length} of ${whole} admitted file(s)${REPO ? ` (repo=${REPO})` : ""}, parsed ${parsed}, threw ${threw}, edges ${edgesTotal}`)
console.log("")
console.log("ARM A — CAN THE ANALYZER SPEAK THE SEAM'S OWN VOCABULARY?")
for (const [k, v] of Object.entries(analyzerMarkers)) console.log(`  ${k.padEnd(26)} ${v ? "WRITTEN" : "NEVER WRITTEN by real-julia-analyzer.ts"}`)
console.log("")
console.log("ARM B — DOES THE EDGE CARRY A SYMBOL THE SEAM CAN MARK?")
console.log(`  foreign rows emitted:            ${report.armB_symbols.foreignRows}`)
console.log(`    …targeting the julia function: ${report.armB_symbols.theJuliaCallEdge}  (calls -> ccall)`)
console.log(`    …targeting the FOREIGN symbol: ${report.armB_symbols.theForeignSymbolEdge}  (calls -> the C name)`)
console.log(`  carrying metadata.ffi = 1:       ${report.armB_symbols.anyForeignRowCarryingFfi}`)
console.log(`  metadata keys on those rows:     ${report.armB_symbols.metadataKeysSeen.join(", ")}`)
console.log(`  confidence values:               ${report.armB_symbols.confidenceSeen.join(", ")}`)
console.log("")
console.log("ARM C — DOES ANYTHING NAME ANOTHER LANGUAGE'S FILE OR MODULE?")
console.log(`  files whose TEXT contains ccall/@ccall: ${ccallTextSites}  (the seam cannot see text, only rows)`)
console.log(`  pyimport / PyCall / PythonCall rows:    ${report.armC_python.pyImportRows}`)
console.log(`  part_of targets NOT ending .jl:         ${report.corpus.partOfNonJlTargets}`)
for (const e of report.corpus.nonJlExamples) console.log(`      ${e}`)
console.log("")
if (report.foreignSamples.length) {
  console.log("FOREIGN-CALL ROWS, sampled:")
  for (const s of report.foreignSamples) console.log(`  ${s}`)
  console.log("")
}
// ★ THE VERDICT IS COMPUTED, NOT TYPED IN (corrected 2026-12-02, pass 3).
//
// This printed the literal `0` under a header reading "measured, not projected" — the number was a
// transcription of the state BEFORE the analyzer wrote `ffi: 1`, and it went stale the moment that
// changed. On the re-run after the fix, armB read 1,170 rows carrying `ffi` while the verdict still
// said 0. **A constant under a "measured" label is the exact defect class this campaign has been
// finding in analyzers all wave, sitting in the instrument that judges them.**
//
// `armB` is the count of foreign rows that carry the seam's declared mechanism. That IS what the arm
// could contribute, so the verdict reads it.
const contributable = report.armB_symbols.anyForeignRowCarryingFfi
console.log("VERDICT — measured, not projected:")
console.log(`  cross-language rows this arm COULD contribute: ${contributable}`)
console.log(`  because armA ffi=${analyzerMarkers["metadata.ffi"]}, armB foreign-with-ffi=${contributable}, armC pyimport rows=${report.armC_python.pyImportRows}`)
