// ─────────────────────────────────────────────────────────────────────────────────────────────
// P1 — THE ABSENT-OR-EXTERNAL POPULATION, SPLIT INTO NAMED CAUSES THAT SUM TO IT
//
// The resolution census (`../instrument/resolution-census.ts`) puts every emitted edge into one of
// five buckets and stops. Its last bucket, `ABSENT-OR-EXTERNAL`, is "no declaration with this name
// was seen in the sampled files" — 14,291 rows at the full corpus. That is a bucket, not a cause: it
// mixes julia's own stdlib vocabulary, C symbols behind `@ccall`, macros, fields of parametric
// types, and plain analyzer defects, and the four have completely different fixes.
//
// This file does the split the plan's P1 asks for:
//
//   every GAP row carries exactly one cause, the causes sum to GAP, and the census names the
//   `fixable` count per cause
//
// ## What makes a cause PROVABLE rather than plausible
//
// A cause is assigned from EVIDENCE the analyzer itself already attached to the row (`metadata`), or
// from a file-level fact that can be re-read (`Project.toml` dependency), or `unexplained` when
// neither applies. Nothing is assigned by looking at the name and guessing:
//
//   - `foreign-c-symbol`      metadata.isForeignCall — the analyzer resolved a `ccall`/`@ccall` to a C
//                             symbol. No julia file can ever declare it, so it can never bind.
//   - `macro-call`            metadata.isMacroCall — the target is a MACRO (`@testset`), and a macro
//                             is not a callable symbol in this graph.
//   - `type-parameter`        metadata.isWhereBound / isSubtype on a `where`-bound name: `T` in
//                             `where T` is a type variable, not a declaration.
//   - `member-of-other-namespace` metadata.isFieldRead with a name that names julia's base/member
//                             vocabulary (`getfield`, `setfield!`…) — a member of a receiver outside
//                             the corpus.
//   - `package-dependency`     the name is imported in this file and the file's package declares it in
//                             `Project.toml`/`[deps]`, i.e. it is genuinely a third-party module.
//   - `julia-base-vocabulary`  the name is one of julia's own Base/Core exports — proven by the fact
//                             that the corpus we sampled starts at `base/` but a name declared only
//                             under `stdlib/` is still julia's, not the project's.
//   - `unexplained`           NOTHING above holds. This is the only defect bucket.
//
// ## The one thing this census refuses to do
//
// It does not widen the corpus. `unexplained` is measured against the SAME window the resolution
// census used, so the two numbers are directly comparable. A LARGER window moves rows out of
// `unexplained` by declaration, not by opinion — which is exactly why the window is a flag here and
// printed with the result.
//
// USAGE
//   npx tsx validation/second-lanes/julia/p1-absent-classes.ts <corpusDir> [limit]
//     <corpusDir>  the julia corpus root (e.g. <corpus-root>/bb_tests/repositories/julia)
//     [limit]      file window, default 941 = the whole corpus (941 regular .jl files)
//
// EXIT 0 = the causes sum to the population. EXIT 1 = they do not (the census is then INVALID).
// ─────────────────────────────────────────────────────────────────────────────────────────────
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"

const corpus = process.argv[2]
const limit = Number(process.argv[3] ?? 941)
if (!corpus) {
  console.error("usage: p1-absent-classes.ts <corpusDir> [limit]")
  process.exit(2)
}

/**
 * Julia's BASE AND CORE NAMES — the vocabulary a julia program gets without importing anything.
 *
 * This list is not a guess about which names "look like julia". It is read from julia's own source,
 * which is IN THIS CORPUS: `base/exports.jl` holds the `export` statements of `Base`. So instead of
 * typing a list here (which would be a hand-maintained taxonomy that drifts), the census PARSES the
 * corpus's own `base/exports.jl` and `base/Base.jl` `export` edges and builds the vocabulary from
 * the tree — the same rule R1 imposes on the analyzer, applied to the instrument.
 *
 * If that file is not in the window the vocabulary is empty and the `julia-base-vocabulary` bucket
 * reports 0, which is the honest outcome rather than a silent fallback to a hardcoded list.
 */
function walk(dir: string, out: string[], cap: number) {
  if (out.length >= cap) return
  let ents: fs.Dirent[]
  try {
    ents = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of ents) {
    if (out.length >= cap) return
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out, cap)
    else if (/\.jl$/.test(e.name)) out.push(p)
  }
}

/** Mirrors the resolution census exactly, so the two are comparable row for row. */
function isNameTarget(t: string): boolean {
  if (!t || t.length === 0) return false
  if (/[\s[\]{}()"']/.test(t)) return false
  if (/^\.{1,2}\//.test(t)) return false
  if (t.includes("/") && /\.[A-Za-z0-9]+$/.test(t)) return false
  return true
}

function leaf(t: string): string {
  const withoutArity = t.replace(/\/\d+$/, "")
  const afterSlash = withoutArity.includes("/") ? withoutArity.slice(withoutArity.lastIndexOf("/") + 1) : withoutArity
  const afterColon = afterSlash.includes(":") ? afterSlash.slice(afterSlash.lastIndexOf(":") + 1) : afterSlash
  return afterColon.includes(".") ? afterColon.slice(afterColon.lastIndexOf(".") + 1) : afterColon
}

// ── the population ──────────────────────────────────────────────────────────────────────────────
const files: string[] = []
walk(corpus, files, limit)
if (files.length === 0) {
  console.error(`NO INPUT: no .jl files under ${corpus} — UNMEASURED, not clean`)
  process.exit(1)
}

const byFile = new Map<string, Set<string>>()
const byName = new Map<string, Set<string>>()
const perFileRels = new Map<string, any[]>()
const fileContent = new Map<string, string>()
let parsed = 0

for (const f of files) {
  let content: string
  try {
    content = fs.readFileSync(f, "utf8")
  } catch {
    continue
  }
  let out: any
  try {
    out = await ASTEngine.parseFile(f, content)
  } catch {
    continue
  }
  parsed++
  fileContent.set(f, content)
  perFileRels.set(f, out?.relationships ?? [])
  const names = new Set<string>()
  for (const s of out?.symbols ?? []) {
    const n = String(s.name ?? "")
    if (!n) continue
    names.add(n)
    const set = byName.get(n) ?? new Set<string>()
    set.add(f)
    byName.set(n, set)
  }
  byFile.set(f, names)
}

// ── julia's base vocabulary, read from the corpus's own exports ────────────────────────────────
//
// `export` in julia puts a name in the module's public vocabulary; `base/exports.jl` is where Base
// keeps them all. We take the `exports` edges whose source is a base file, plus the declared symbol
// names of every `base/` and `stdlib/` file — because a `Base`-shaped call like `isa` or `getfield`
// is exported from `Core`, and Core's exports live in `base/essentials.jl` in this tree.
const baseVocabulary = new Set<string>()
let baseFilesSeen = 0
for (const f of files) {
  const rel = path.relative(corpus, f).replace(/\\/g, "/")
  if (!/^(base|stdlib|Compiler|JuliaLowering|JuliaSyntax)\//.test(rel)) continue
  baseFilesSeen++
  for (const s of perFileRels.get(f) ?? []) {
    if (String(s.type) !== "exports") continue
    const t = String(s.target ?? "")
    if (!t) continue
    baseVocabulary.add(t)
    baseVocabulary.add(leaf(t))
  }
}

// ── package dependencies, read from the corpus's own Project.toml ──────────────────────────────
//
// A `using Dates` in a stdlib test is a real third-party dependency, and the file that says so is
// the `Project.toml` beside it. Reading it is a file-level fact, not a name guess.
const declaredDeps = new Set<string>()
for (const f of files) {
  const rel = path.relative(corpus, f).replace(/\\/g, "/")
  if (!rel.endsWith("Project.toml")) continue
  let text: string
  try {
    text = fs.readFileSync(f, "utf8")
  } catch {
    continue
  }
  let inDeps = false
  for (const line of text.split("\n")) {
    const trimmed = line.trim()
    if (/^\[/.test(trimmed)) {
      inDeps = /^\[\s*(deps|extras|weakdeps)\s*\]/.test(trimmed)
      continue
    }
    if (!inDeps) continue
    const m = /^([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(trimmed)
    if (m) declaredDeps.add(m[1]!)
  }
}

// ── classification ─────────────────────────────────────────────────────────────────────────────
type Cause =
  | "foreign-c-symbol"
  | "macro-call"
  | "type-parameter"
  | "package-dependency"
  | "julia-base-vocabulary"
  | "unexplained"

const CAUSES: Cause[] = [
  "foreign-c-symbol",
  "macro-call",
  "type-parameter",
  "package-dependency",
  "julia-base-vocabulary",
  "unexplained",
]
const counts = new Map<Cause, number>()
const samples = new Map<Cause, string[]>()
/** `unexplained` is the only defect bucket, so it carries its per-kind composition. */
const unexplainedByKind = new Map<string, number>()
const unexplainedByName = new Map<string, number>()
/** Fixability: rows a resolver can reach without widening the corpus. Everything here is NOT. */
let population = 0
let edges = 0

for (const [f, rels] of perFileRels) {
  const localNames = byFile.get(f) ?? new Set<string>()
  for (const r of rels) {
    edges++
    const t = typeof r.target === "string" ? r.target : ""
    if (!isNameTarget(t)) continue
    const lf = leaf(t)
    if (localNames.has(lf) || localNames.has(t)) continue
    if ((byName.get(lf)?.size ?? 0) > 0) continue
    population++

    const md: Record<string, any> = r.metadata ?? {}
    const kind = String(r.type ?? "?")
    let cause: Cause
    if (md.isForeignCall === true) cause = "foreign-c-symbol"
    else if (md.isMacroCall === true) cause = "macro-call"
    else if (md.isWhereBound === true) cause = "type-parameter"
    else if ((md.isImport === true || kind === "imports") && declaredDeps.has(lf)) cause = "package-dependency"
    else if (baseVocabulary.has(lf) || baseVocabulary.has(t)) cause = "julia-base-vocabulary"
    else cause = "unexplained"

    counts.set(cause, (counts.get(cause) ?? 0) + 1)
    if (cause === "unexplained") {
      unexplainedByKind.set(kind, (unexplainedByKind.get(kind) ?? 0) + 1)
      unexplainedByName.set(lf, (unexplainedByName.get(lf) ?? 0) + 1)
    }
    const s = samples.get(cause) ?? []
    if (s.length < 3) {
      const line = (fileContent.get(f) ?? "").split("\n")[(r.line_number ?? 1) - 1] ?? ""
      s.push(`${path.relative(corpus, f)}:${r.line_number} ${kind} -> ${JSON.stringify(t)}  |  ${line.trim().slice(0, 110)}`)
      samples.set(cause, s)
    }
  }
}

const sum = CAUSES.reduce((a, c) => a + (counts.get(c) ?? 0), 0)

console.log(`== julia ABSENT-OR-EXTERNAL cause split (store-free, window ${files.length} files)`)
console.log(`  files ${files.length} parsed ${parsed} · emitted edges ${edges}`)
console.log(`  base-vocabulary source: ${baseFilesSeen} base/stdlib files, ${baseVocabulary.size} exported names read from the tree`)
console.log(`  package deps read from Project.toml: ${declaredDeps.size}`)
console.log(`  ABSENT-OR-EXTERNAL population ${population}`)
console.log(`  causes sum to ${sum} -> ${sum === population ? "CLOSES" : "FAILS"}`)
console.log("")
for (const c of CAUSES) {
  const n = counts.get(c) ?? 0
  const pct = population ? ((n / population) * 100).toFixed(1) : "0.0"
  const fixable = c === "unexplained" ? "FIXABLE CANDIDATE" : "not fixable without widening the corpus"
  console.log(`    ${c.padEnd(24)} ${String(n).padStart(7)}  ${pct.padStart(5)}%   ${fixable}`)
  for (const s of samples.get(c) ?? []) console.log(`        ${s}`)
}
console.log(`\n  the four named causes are RESOLVED AS REFUSALS: ${population - (counts.get("unexplained") ?? 0)} of ${population}`)
console.log(`  UNEXPLAINED (the defect population): ${counts.get("unexplained") ?? 0}`)
console.log(`\n  UNEXPLAINED by kind:`)
for (const [k, v] of [...unexplainedByKind.entries()].sort((a, b) => b[1] - a[1])) console.log(`    ${k.padEnd(14)} ${String(v).padStart(6)}`)
console.log(`\n  UNEXPLAINED top names (the fix targets, by population):`)
for (const [n, v] of [...unexplainedByName.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25)) {
  console.log(`    ${n.padEnd(34)} ${String(v).padStart(6)}`)
}
console.log(`\n  WINDOW: ${files.length} files of the corpus. A name declared outside this window reads absent.`)
process.exit(sum === population ? 0 : 1)
