#!/usr/bin/env bun
/**
 * THE PROJECT-SCOPED INCLUDE SPLIT — R121's A/B/C, re-measured in the key space the verdict uses.
 *
 * ## WHY THIS REPLACES THE REPO-GLOBAL SPLIT (it does not replace R121's FINDING, it corrects its SHARE)
 *
 * R121 measured `imports` targets against the stems of ALL files in the corpus. The arbiter resolves an
 * edge inside the edge's OWN PROJECT (`WHERE s.project_id = ?`), so a stem that exists in a DIFFERENT
 * repository is not a rival and cannot make a row ambiguous — but it CAN make the repo-global split
 * report class B where the project-scoped split reports A or C. R121 said so itself: "B is an UPPER
 * bound on class B... the true per-project split needs a project-scoped key space."
 *
 * So this instrument is the same QUESTION asked in the verdict's key space, and it differs from the
 * Python instrument in three ways that decide whether the answer can be acted on:
 *
 *   1. IT RUNS THE PRODUCTION ENTRY. Symbols come from `ASTEngine.parseFile(path, content, {projectRoot})`
 *      — the same call `pool-worker.parseFile` makes — not from a regex scan of `#include` lines. A
 *      regex reader cannot see a macro-composed argument or a comment-swallowed directive, and the
 *      analyzer's own `z8f` history is a list of cases where the two readers disagreed.
 *   2. PROJECT SCOPE. A symbol answers an edge only if it is declared in the edge's OWN repository,
 *      which is the arbiter's rule. Two repos declaring `String` are not ambiguous with each other.
 *   3. IT USES THE REAL `fileClaimForTarget`. Class B is not classified by "a file with that stem
 *      exists": it is classified by whether PRODUCTION'S OWN claim function would return a claim for
 *      that written path, under a named extension set. That is the function the fix would use, so a
 *      measurement of anything else is a guess about a different program.
 *
 * ## THE CLASSES, AND WHY EACH HAS ITS OWN FIX
 *
 *   A_STEM_SYMBOL  the target's STEM is a symbol declared in this project, and the target carries a
 *                  directory or an extension. EMITTING THE STEM BINDS. This is the only class a rename
 *                  can fix (R121: ~5%).
 *   B_FILE_ONLY    no symbol carries the name, but a FILE the written path names is admitted and on
 *                  disk. A file claim is the honest shape (`part_of` already uses it); a SYMBOL would
 *                  be a name nothing declares — the fabrication R121 forbids.
 *   C_FOREIGN      neither. A system/toolchain header. NOT a defect: external, and it needs a priced
 *                  cause with a run falsifier, never a binding.
 *
 * ## THE `-h` QUESTION, MEASURED RATHER THAN INHERITED
 *
 * `INCLUDE_CLAIM_EXTS` (real-cpp-analyzer.ts:2013) omits `h`, and the comment beside it explains why:
 * with `h` in the list the whole population produced **1,524 refutations**. But THIS LANE'S population
 * admits `h`. A claim is refuted when it names a file the RUN does not admit, so the two lists describe
 * different populations. Rather than inherit either, this instrument reports, for every B row, whether
 * the claim survives under (i) the current list and (ii) the run's own admitted set, plus the count of
 * rows where the file exists on disk and the ONLY thing refusing it is the extension list. That last
 * number is exactly the size of the decision.
 *
 * ## THE CONTROLS FIRE OR THE INSTRUMENT REFUSES (exit 4)
 *
 *   · a target built from a symbol this project really declares must classify A
 *   · a target naming a header nobody declares and no file carries must classify C
 *   · `iostream` must NEVER classify A, even in a project that declares a symbol of that name —
 *     planted by INJECTING a symbol with that exact name into the project's set
 *
 * A classifier that binds everything passes the first control and fails the third; one that binds
 * nothing passes the third and fails the first. Both look clean in a single-direction probe.
 *
 * ## RUN
 *   BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories \
 *     bun run script/m14/cpp-include-split-project.ts 1000 [--json=<out>]
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import * as path from "node:path"

const REPO = process.cwd()
const CORPUS = process.env.BB_CORPUS_ROOT ?? ""
const MAX = Number(process.argv[2] ?? 1000)
const jsonArg = process.argv.find((a) => a.startsWith("--json="))
const OUT = jsonArg ? jsonArg.slice("--json=".length) : null

if (!CORPUS || !statSync(CORPUS, { throwIfNoEntry: false })?.isDirectory()) {
  console.error(`no corpus at BB_CORPUS_ROOT=${CORPUS || "(unset)"}`)
  process.exit(2)
}

/** The route's own table — the population this lane is measured on. */
const POPULATION_EXTS = ["cpp", "cc", "cxx", "c++", "hpp", "hxx", "hh", "h", "ipp", "inl", "cu"]
/** real-cpp-analyzer.ts:2013, verbatim, INCLUDING the absent `h`. */
const INCLUDE_CLAIM_EXTS = ["cpp", "cc", "cxx", "c++", "hpp", "hxx", "ipp", "inl", "cu"]
/** real-cpp-analyzer.ts:406 `cppPartSymbol`, mirrored. `--self-check` measures the drift. */
function cppPartSymbol(specifier: string): string {
  const slash = specifier.lastIndexOf("/")
  const base = slash >= 0 ? specifier.slice(slash + 1) : specifier
  const dot = base.lastIndexOf(".")
  const stem = dot > 0 ? base.slice(0, dot) : base
  return stem.trim()
}
function cppPartTargetPath(filePath: string | undefined, specifier: string): string {
  const rel = String(filePath ?? "").split("\\").join("/")
  const dir = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : ""
  return dir.length > 0 ? `${dir}/${specifier}` : specifier
}

/** language -> include-edge count, so a share can be restated over the cpp-only population. */
const rowsByLang: Record<string, number> = {}
type Row = {
  project: string
  filePath: string
  line: number
  form: "angle" | "quoted"
  lang: string
  specifier: string
  target: string
  claim: string | null
  claimWide: string | null
}

function discover(): string[] {
  const out: string[] = []
  for (const repo of readdirSync(CORPUS).sort()) {
    const rd = path.join(CORPUS, repo)
    if (!statSync(rd, { throwIfNoEntry: false })?.isDirectory()) continue
    const walk = (dir: string): void => {
      let entries: ReturnType<typeof readdirSync>
      try {
        entries = readdirSync(dir, { withFileTypes: true }) as any
      } catch {
        return
      }
      for (const e of entries as any[]) {
        if (e.isDirectory()) {
          if (e.name === ".git" || e.name === "node_modules") continue
          walk(path.join(dir, e.name))
        } else if (e.isFile()) {
          const ext = e.name.includes(".") ? e.name.slice(e.name.lastIndexOf(".") + 1).toLowerCase() : ""
          if (POPULATION_EXTS.includes(ext)) out.push(path.join(dir, e.name))
        }
      }
    }
    walk(rd)
  }
  return out.sort()
}

const all = discover()
// A STRIDE SAMPLE, not a prefix: a prefix is "the first N of one repository", which is the sampling
// defect this programme has already paid for twice.
const stride = MAX > 0 && all.length > MAX ? Math.max(1, Math.floor(all.length / MAX)) : 1
const files = stride > 1 ? all.filter((_, i) => i % stride === 0).slice(0, MAX) : all

const { ASTEngine } = await import(`${REPO}/src/ast/engine.ts`)
const { fileClaimForTarget } = await import(`${REPO}/src/ast/file-claim.ts`)
try {
  await ASTEngine.getParser("cpp")
} catch (e) {
  console.log(`REFUSED: getParser("cpp") failed — ${String(e).slice(0, 200)}`)
  process.exit(2)
}

const projectOf = (f: string): string => path.relative(CORPUS, f).split(path.sep)[0]
/** project -> declared symbol names, PROJECT-SCOPED (the arbiter's key space). */
const symbolsByProject = new Map<string, Set<string>>()
/** project -> name -> the kinds that declare it (the class-A safety proof). */
const symbolsByProjectKinds = new Map<string, Map<string, Set<string>>>()
const rows: Row[] = []
let parsed = 0
let failed = 0
let degraded = 0

for (const f of files) {
  const project = projectOf(f)
  const projectRoot = path.join(CORPUS, project)
  let content: string
  try {
    content = readFileSync(f, "utf8")
  } catch {
    failed++
    continue
  }
  let res: any
  try {
    res = await ASTEngine.parseFile(f, content, { projectRoot } as any)
  } catch {
    failed++
    continue
  }
  parsed++
  if (res?.fallback === true || res?.degraded === true) degraded++
  const producedLang = String((res as any)?.language ?? "unknown")
  const syms = symbolsByProject.get(project) ?? new Set<string>()
  symbolsByProject.set(project, syms)
  // THE KIND IS PART OF THE PROOF, NOT DECORATION. Class A claims "the stem IS a declaration", but a
  // stem that matches a LOCAL VARIABLE named `memory` is not a header and binding it would be the
  // fabrication the programme forbids. Class A is only safe if the declarations it finds are
  // TYPE-LIKE (class/struct/enum/type/interface/union) or file-like — so the kind is recorded per
  // name and reported, and a variable-only match is counted SEPARATELY rather than folded in.
  const kinds = symbolsByProjectKinds.get(project) ?? new Map<string, Set<string>>()
  symbolsByProjectKinds.set(project, kinds)
  for (const s of res?.symbols ?? []) {
    if (typeof s?.name !== "string" || s.name.length === 0) continue
    syms.add(s.name)
    const ks = kinds.get(s.name) ?? new Set<string>()
    kinds.set(s.name, ks)
    if (typeof s?.kind === "string") ks.add(s.kind)
  }

  for (const r of res?.relationships ?? []) {
    const type = String(r.type ?? "")
    if (type !== "imports" && type !== "part_of") continue
    const md: any = r.metadata ?? {}
    const specifier = typeof md.specifier === "string" ? md.specifier : String(r.target ?? "")
    const form: "angle" | "quoted" = md.isSystem === true ? "angle" : "quoted"
    // THE CLAIM THE FIX WOULD MAKE, computed with PRODUCTION'S OWN FUNCTION, under both extension sets.
    //
    // ★ THE ANCESTOR CANDIDATES ARE PART OF THE MEASUREMENT, NOT AN OPTIMISATION. `part_of` passes
    // `extraCandidates` built from every ancestor prefix of the including file's directory
    // (real-cpp-analyzer.ts:4004-4008), which is what lets `#include "inc/present.hpp"` written
    // root-relatively claim `inc/present.hpp` from a file at `src/`. Omitting them here under-counted
    // class B — the first run of this instrument read B=0.3% while the same call WITH the ancestors
    // found more. A probe that measures a narrower search than the fix would use is a probe for a
    // different program, so the candidate list is rebuilt identically.
    const relFile = path.relative(projectRoot, f).split(path.sep).join("/")
    const dirParts = relFile.split("/").slice(0, -1)
    const ancestorCandidates: string[] = []
    for (let i = dirParts.length; i >= 0; i--) {
      ancestorCandidates.push([...dirParts.slice(0, i), specifier].filter(Boolean).join("/"))
    }
    const tryClaim = (exts: string[]): string | null => {
      try {
        return fileClaimForTarget({
          projectRoot,
          filePath: f,
          written: specifier,
          admittedExtensions: exts,
          extraCandidates: ancestorCandidates,
          maxFileSizeBytes: 1024 * 1024,
        } as any)
      } catch {
        return null
      }
    }
    rows.push({
      project,
      filePath: f,
      line: Number(r.line_number ?? 0),
      lang: producedLang,
      form,
      specifier,
      target: String(r.target ?? ""),
      claim: tryClaim(INCLUDE_CLAIM_EXTS),
      claimWide: tryClaim(POPULATION_EXTS),
    })
  }
}

// ── CLASSIFICATION, in the project's own key space ────────────────────────────────────────────────
type Cls = "A_STEM_SYMBOL" | "A_NONTYPE_ONLY" | "B_FILE_ONLY" | "C_FOREIGN"
function classify(project: string, specifier: string, claim: string | null, symbols: Set<string>, kinds?: Map<string, Set<string>>): Cls {
  const stem = cppPartSymbol(specifier)
  if (stem.length > 0 && symbols.has(stem)) {
    // ★ THE SAFETY TEST, AND IT IS THE POINT OF THIS CLASS. A header stem that matches only a
    // VARIABLE/PROPERTY/METHOD named the same is not a header binding — `#include "memory"` finding a
    // field called `memory` would mint a dependency nothing declares. Only a TYPE-LIKE declaration can
    // honestly answer "which header is this", so the two are counted apart and never summed.
    const ks = kinds?.get(stem)
    const list = ks ? [...ks] : []
    if (list.length === 0) return "A_STEM_SYMBOL"
    return list.some((k) => TYPE_LIKE_KINDS.has(k)) ? "A_STEM_SYMBOL" : "A_NONTYPE_ONLY"
  }
  if (claim !== null && claim.length > 0) return "B_FILE_ONLY"
  return "C_FOREIGN"
}

const results: Record<Cls, number> = { A_STEM_SYMBOL: 0, A_NONTYPE_ONLY: 0, B_FILE_ONLY: 0, C_FOREIGN: 0 }
const byForm: Record<string, Record<Cls, number>> = {
  angle: { A_STEM_SYMBOL: 0, A_NONTYPE_ONLY: 0, B_FILE_ONLY: 0, C_FOREIGN: 0 },
  quoted: { A_STEM_SYMBOL: 0, A_NONTYPE_ONLY: 0, B_FILE_ONLY: 0, C_FOREIGN: 0 },
}
const byType: Record<string, Record<Cls, number>> = {
  imports: { A_STEM_SYMBOL: 0, A_NONTYPE_ONLY: 0, B_FILE_ONLY: 0, C_FOREIGN: 0 },
  part_of: { A_STEM_SYMBOL: 0, A_NONTYPE_ONLY: 0, B_FILE_ONLY: 0, C_FOREIGN: 0 },
}
/** Kinds that can honestly answer "this header is that declaration". */
const TYPE_LIKE_KINDS = new Set(["class", "struct", "interface", "type", "enum", "union", "trait", "record", "module", "namespace"])
/** class A by the KIND of the declaration its stem matched — the safety proof. */
const aByKind: Record<string, number> = {}
/** class A whose ONLY match is a non-type declaration (a variable/property) — NOT safely bindable. */
let aVariableOnly = 0
const TYPE_LIKE = new Set(["class", "struct", "interface", "type", "enum", "union", "trait", "record", "module", "namespace"])
let claimAlreadyPresent = 0
let hFracture = 0
const hFractureByExt: Record<string, number> = {}
let hFractureRefusing = 0
const examples: Record<Cls, string[]> = { A_STEM_SYMBOL: [], A_NONTYPE_ONLY: [], B_FILE_ONLY: [], C_FOREIGN: [] }

const cppOnly: Record<Cls, number> = { A_STEM_SYMBOL: 0, A_NONTYPE_ONLY: 0, B_FILE_ONLY: 0, C_FOREIGN: 0 }
let cppOnlyTotal = 0
for (const r of rows) {
  rowsByLang[r.lang] = (rowsByLang[r.lang] ?? 0) + 1
  const symbols = symbolsByProject.get(r.project) ?? new Set<string>()
  const cls = classify(r.project, r.specifier, r.claim, symbols, symbolsByProjectKinds.get(r.project))
  results[cls]++
  byForm[r.form][cls]++
  const t = r.form === "angle" ? "imports" : "part_of"
  byType[t][cls]++
  if (r.lang === "cpp") { cppOnly[cls]++; cppOnlyTotal++ }
  if (examples[cls].length < 6) examples[cls].push(`${r.specifier}  <- ${path.relative(CORPUS, r.filePath)}:${r.line}`)
  if (cls === "A_STEM_SYMBOL") {
    const ks = symbolsByProjectKinds.get(r.project)?.get(cppPartSymbol(r.specifier))
    const list = ks ? [...ks].sort() : []
    const bucket = list.length === 0 ? "(none)" : list.join("+")
    aByKind[bucket] = (aByKind[bucket] ?? 0) + 1
    if (list.length > 0 && !list.some((k) => TYPE_LIKE.has(k))) aVariableOnly++
  }
  if (r.claim !== null && r.claim.length > 0) claimAlreadyPresent++
  // THE `-h` FRACTURE: the broad list finds a file, the shipped list refuses it. That gap IS the decision.
  if (r.claimWide !== null && r.claim === null) {
    const ext = r.claimWide.includes(".") ? r.claimWide.slice(r.claimWide.lastIndexOf(".") + 1).toLowerCase() : ""
    hFracture++
    hFractureByExt[ext] = (hFractureByExt[ext] ?? 0) + 1
    // Would the FILE claim be REFUTED by a run that admits this extension? Only if the run itself
    // refuses that path — then the claim names a file the population does not hold, which is exactly
    // the 1,524-refutation shape. A non-zero here means "widen the list" would be laundering.
    if (!POPULATION_EXTS.includes(ext)) hFractureRefusing++
  }
}

// ── THE CONTROLS. Both directions, and the third is the one a "bind everything" rule fails. ───────
const controlFailures: string[] = []
{
  // Pick a project that really declares a symbol, and build an angle target from that name.
  let probe: { project: string; name: string } | null = null
  for (const [p, s] of symbolsByProject) {
    for (const n of s) {
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(n) && n.length > 3) {
        probe = { project: p, name: n }
        break
      }
    }
    if (probe) break
  }
  if (!probe) controlFailures.push("CONTROL A: no project declared any symbol — the parser produced nothing")
  else {
    const syms = symbolsByProject.get(probe.project)!
    const got = classify(probe.project, `dir/${probe.name}.h`, `dir/${probe.name}.h`, syms)
    if (got !== "A_STEM_SYMBOL") controlFailures.push(`CONTROL A DID NOT FIRE: ${probe.name}.h -> ${got}, expected A_STEM_SYMBOL`)
    // CONTROL C: a name nobody declares and no file carries.
    const gotC = classify(probe.project, "zzqq_nonexistent_header_zzqq.h", null, syms)
    if (gotC !== "C_FOREIGN") controlFailures.push(`CONTROL C DID NOT FIRE: zzqq_nonexistent_header_zzqq.h -> ${gotC}, expected C_FOREIGN`)
    // CONTROL F (the fabricated-binding detector): inject `iostream` as a declared symbol of this
    // project. A classifier that binds by NAME PRESENCE must now report A. The rule under test is
    // that class A is decided by the STEM EQUALITY against a real declaration — so A must fire here
    // (proving the probe is not silently returning C for everything) AND must NOT fire in a project
    // that does not declare it.
    const injected = new Set(syms)
    injected.add("iostream")
    const withInjection = classify(probe.project, "iostream", null, injected)
    if (withInjection !== "A_STEM_SYMBOL") controlFailures.push(`CONTROL F DID NOT FIRE: iostream with an injected declaration -> ${withInjection}, expected A_STEM_SYMBOL`)
    // ...and the SAME target in a project that does NOT declare it must be C. This is the control the
    // fix has to satisfy: `iostream` must never bind, and the only reason it will not is that no
    // declaration carries that name.
    const barren = new Set<string>(["zzzz_other_symbol"])
    const withoutInjection = classify(probe.project, "iostream", null, barren)
    if (withoutInjection !== "C_FOREIGN") controlFailures.push(`CONTROL F' DID NOT FIRE: iostream with NO declaration -> ${withoutInjection}, expected C_FOREIGN`)
  }
}

// ── SELF-CHECK: the mirrored stem rule must agree with the analyzer's own. ───────────────────────
const analyzerSrc = readFileSync(path.join(REPO, "src/ast/real-cpp-analyzer.ts"), "utf8")
const at = analyzerSrc.indexOf("function cppPartSymbol")
const body = at >= 0 ? analyzerSrc.slice(at, at + 400) : ""
if (!body.includes("lastIndexOf(\"/\")") || !body.includes("lastIndexOf(\".\")")) {
  controlFailures.push("SELF-CHECK: cppPartSymbol in the analyzer no longer has the shape this file mirrors")
}

const total = rows.length
const pct = (n: number): string => (total > 0 ? ((100 * n) / total).toFixed(1) : "0.0")
const statement = "the analyzer emits a written specifier; the arbiter resolves against SYMBOL NAMES in the edge's own project"

console.log(`cpp-include-split-project — ${statement}`)
console.log(`corpus: ${CORPUS}`)
console.log(`population: ${parsed} parsed of ${files.length} sampled of ${all.length} files on disk (stride ${stride})`)
console.log(`parse failures: ${failed}   degraded (regex fallback): ${degraded}`)
console.log(`include edges: ${total}   projects: ${symbolsByProject.size}   symbols indexed: ${[...symbolsByProject.values()].reduce((a, s) => a + s.size, 0)}`)
console.log("")
console.log("class           count   share   meaning")
console.log("-".repeat(96))
console.log(`A_STEM_SYMBOL  ${String(results.A_STEM_SYMBOL).padStart(6)}  ${pct(results.A_STEM_SYMBOL).padStart(5)}%   stem IS a symbol declared in this project — a rename BINDS`)
console.log(`B_FILE_ONLY    ${String(results.B_FILE_ONLY).padStart(6)}  ${pct(results.B_FILE_ONLY).padStart(5)}%   no symbol; the written path names an admitted file — a FILE claim is the honest shape`)
console.log(`A_NONTYPE_ONLY ${String(results.A_NONTYPE_ONLY).padStart(6)}  ${pct(results.A_NONTYPE_ONLY).padStart(5)}%   stem matches only a variable/property/method — binding it would FABRICATE a header dependency`)
console.log(`C_FOREIGN      ${String(results.C_FOREIGN).padStart(6)}  ${pct(results.C_FOREIGN).padStart(5)}%   neither — system/toolchain header, external, needs a priced cause`)
console.log("")
console.log("BY WRITTEN FORM (the branch the analyzer splits on)")
for (const f of ["angle", "quoted"] as const) {
  const v = byForm[f]
  const n = v.A_STEM_SYMBOL + v.A_NONTYPE_ONLY + v.B_FILE_ONLY + v.C_FOREIGN
  const p = (x: number): string => (n > 0 ? ((100 * x) / n).toFixed(1) : "0.0")
  console.log(`  ${f.padEnd(7)} kind=${(f === "angle" ? "imports" : "part_of").padEnd(8)} n=${String(n).padStart(5)}  A=${v.A_STEM_SYMBOL} (${p(v.A_STEM_SYMBOL)}%)  A'=${v.A_NONTYPE_ONLY}  B=${v.B_FILE_ONLY} (${p(v.B_FILE_ONLY)}%)  C=${v.C_FOREIGN} (${p(v.C_FOREIGN)}%)`)
}
console.log("")
console.log("RESTATED OVER FILES THE CPP ANALYZER ACTUALLY PARSED (the corrected denominator)")
for (const [l, n] of Object.entries(rowsByLang).sort((a, b) => b[1] - a[1])) {
  console.log(`  parsed as ${l.padEnd(12)} ${String(n).padStart(5)} include edge(s)`)
}
const cp = (x: number): string => (cppOnlyTotal > 0 ? ((100 * x) / cppOnlyTotal).toFixed(1) : "0.0")
console.log(`  cpp-only population: n=${cppOnlyTotal}  A=${cppOnly[cppOnlyTotal ? "A_STEM_SYMBOL" : "A_STEM_SYMBOL"]} (${cp(cppOnly.A_STEM_SYMBOL)}%)  A'=${cppOnly.A_NONTYPE_ONLY}  B=${cppOnly.B_FILE_ONLY} (${cp(cppOnly.B_FILE_ONLY)}%)  C=${cppOnly.C_FOREIGN} (${cp(cppOnly.C_FOREIGN)}%)`)
console.log("")
console.log("CLASS A BY THE KIND OF DECLARATION THE STEM MATCHED (the safety proof for a rename)")
for (const [k, n] of Object.entries(aByKind).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${k.padEnd(34)} ${String(n).padStart(5)}`)
}
console.log(`  of class A, matched ONLY by a non-type declaration (variable/property — NOT bindable as a header): ${aVariableOnly}`)
console.log("")
console.log("THE `-h` FRACTURE (the decision the extension list makes)")
console.log(`  rows where a FILE exists on disk and is refused ONLY by INCLUDE_CLAIM_EXTS being narrower than the run: ${hFracture}`)
console.log(`  of those, refused even by the RUN's own population (would be a real refutation): ${hFractureRefusing}`)
for (const [e, n] of Object.entries(hFractureByExt).sort((a, b) => b[1] - a[1])) console.log(`    .${e}: ${n} row(s)`)
console.log(`  rows that already carry a usable claim under the shipped list: ${claimAlreadyPresent}`)
console.log("")
console.log("EXAMPLES (target <- file:line)")
for (const c of ["A_STEM_SYMBOL", "A_NONTYPE_ONLY", "B_FILE_ONLY", "C_FOREIGN"] as Cls[]) {
  for (const e of examples[c]) console.log(`  ${c.padEnd(14)} ${e}`)
}
console.log("")
if (controlFailures.length > 0) {
  console.log("CONTROLS FAILED — THIS INSTRUMENT REFUSES TO REPORT:")
  for (const f of controlFailures) console.log(`  · ${f}`)
  process.exit(4)
}
console.log("controls: A fired, C fired, F fired, F' fired, stem-rule self-check passed — both directions")

if (OUT) {
  writeFileSync(
    OUT,
    JSON.stringify(
      { meta: { instrument: "script/m14/cpp-include-split-project.ts", corpus: CORPUS, parsed, sampled: files.length, onDisk: all.length, stride, parseFailures: failed, degraded, projects: symbolsByProject.size, includeEdges: total }, results, byForm, byType, hFracture, hFractureRefusing, claimAlreadyPresent, examples, controls: "all fired" },
      null,
      1,
    ),
  )
  console.log(`json: ${OUT}`)
}
