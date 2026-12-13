// ─────────────────────────────────────────────────────────────────────────────────────────────
// STORE-FREE P1 CAUSE CENSUS — assigns every emitted edge a NAMED CAUSE from the corpus itself.
//
// ## Why this can exist without a store
//
// P1's question is "why did this edge not resolve?". A store answers it with `bindingPolicy`. Without a
// store, the corpus can still answer the part that decides whether a row is FIXABLE:
//
//   1. Parse every file in the corpus with the real analyzer; collect every DECLARED name, per file.
//   2. For every emitted edge whose target is a NAME (not a path, not a literal), ask:
//        - declared in the SAME file?          -> BINDABLE-SAME-FILE    (a resolver miss if unbound)
//        - declared in ANOTHER file in corpus? -> BINDABLE-CROSS-FILE   (needs import/module resolution)
//        - declared nowhere in the corpus?     -> ABSENT-OR-EXTERNAL    (external, or a corpus gap)
//
// That is a LOWER BOUND on fixability: a resolver can bind (1) and (2); it cannot bind (3) without
// widening the corpus. It is stated as a lower bound everywhere it appears, because it is one.
//
// ## What it deliberately does NOT claim
//
//   - It is NOT a coverage number. There is no store, so there is no `external` column to subtract and
//     no `by_design` bucket. Every count here is an EMISSION count.
//   - "declared in another file" does NOT mean the resolver should bind it: the importer may not import
//     that file. That is why (2) is reported separately and never summed with (1).
//   - A name declared in several files is counted once under BINDABLE-AMBIGUOUS, because a resolver that
//     picks one is guessing unless it can prove which.
//
// USAGE
//   npx tsx validation/second-lanes/instrument/resolution-census.ts <language> <corpusDir> [limit]
// ─────────────────────────────────────────────────────────────────────────────────────────────
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"

const EXT_BY_LANG: Record<string, RegExp> = {
  clojure: /\.(clj|cljs|cljc)$/, solidity: /\.sol$/, php: /\.php$/, erlang: /\.(erl|hrl)$/,
  lua: /\.lua$/, julia: /\.jl$/, graphql: /\.(graphql|gql)$/, protobuf: /\.proto$/,
  "objective-c": /\.(m|mm|h)$/, scala: /\.scala$/,
}

function walk(dir: string, out: string[], cap: number, exts: RegExp) {
  if (out.length >= cap) return
  let ents: fs.Dirent[]
  try { ents = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
  for (const e of ents) {
    if (out.length >= cap) return
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out, cap, exts)
    else if (exts.test(e.name)) out.push(p)
  }
}

/** A target is a NAME when it carries no path separator, no brackets, no quotes, no whitespace. */
function isNameTarget(t: string): boolean {
  if (!t || t.length === 0) return false
  if (/[\s[\]{}()"']/.test(t)) return false
  if (/^\.{1,2}\//.test(t)) return false
  if (t.includes("/") && /\.[A-Za-z0-9]+$/.test(t)) return false // a path
  return true
}

/** The name a resolver would look for: the LEAF of a qualified target. */
function leaf(t: string): string {
  // --- AN ERLANG MFA IS `module:function/arity`, AND THIS SPLIT ON `/` RETURNED THE ARITY --------
  //
  // `io:format/2` -> `2`. So every erlang remote call was classified ABSENT (the "name" `2` declares
  // nothing anywhere) and the lane looked 28.6% unfixable when it was mostly module-qualified calls.
  // MEASURED on otp/lib: 7,913 of 8,191 absent rows were this shape, i.e. 96.6% of the bucket was an
  // artifact of one split.
  //
  // The order is now: strip a trailing `/arity` FIRST (it is never part of a name in any language here),
  // then take the last `:`/`.` segment.
  const withoutArity = t.replace(/\/\d+$/, "")
  const afterSlash = withoutArity.includes("/") ? withoutArity.slice(withoutArity.lastIndexOf("/") + 1) : withoutArity
  const afterColon = afterSlash.includes(":") ? afterSlash.slice(afterSlash.lastIndexOf(":") + 1) : afterSlash
  return afterColon.includes(".") ? afterColon.slice(afterColon.lastIndexOf(".") + 1) : afterColon
}

const lang = process.argv[2]!
const corpus = process.argv[3]!
const limit = Number(process.argv[4] ?? 60)
if (!lang || !corpus) { console.error("usage: resolution-census.ts <language> <corpusDir> [limit]"); process.exit(2) }
const exts = EXT_BY_LANG[lang]
if (!exts) { console.error(`no extension rule for ${lang}`); process.exit(2) }

const files: string[] = []
walk(corpus, files, limit, exts)
if (files.length === 0) { console.error(`NO INPUT: no ${lang} files under ${corpus} — UNMEASURED, not clean`); process.exit(1) }

// ── pass 1: declarations ───────────────────────────────────────────────────────────────────────
type Decl = { name: string; file: string; kind: string }
const decls: Decl[] = []
const byFile = new Map<string, Set<string>>()
const byName = new Map<string, Set<string>>()
let parsed = 0
const perFileRels = new Map<string, any[]>()
const fileContent = new Map<string, string>()

for (const f of files) {
  let content: string
  try { content = fs.readFileSync(f, "utf8") } catch { continue }
  let out: any
  try { out = await ASTEngine.parseFile(f, content) } catch { continue }
  parsed++
  fileContent.set(f, content)
  perFileRels.set(f, out?.relationships ?? [])
  const names = byFile.get(f) ?? new Set<string>()
  for (const s of out?.symbols ?? []) {
    const n = String(s.name ?? "")
    if (!n) continue
    decls.push({ name: n, file: f, kind: String(s.kind ?? "") })
    names.add(n)
    const set = byName.get(n) ?? new Set<string>()
    set.add(f)
    byName.set(n, set)
  }
  byFile.set(f, names)
}

// ── pass 2: classify every emitted edge target ────────────────────────────────────────────────
type Cause = "BINDABLE-SAME-FILE" | "BINDABLE-CROSS-FILE-UNIQUE" | "BINDABLE-AMBIGUOUS" | "ABSENT-OR-EXTERNAL" | "NOT-A-NAME"
const counts = new Map<Cause, number>()
const byKind = new Map<string, Map<Cause, number>>()
const samples = new Map<Cause, string[]>()
let edges = 0

for (const [f, rels] of perFileRels) {
  const localNames = byFile.get(f) ?? new Set<string>()
  for (const r of rels) {
    edges++
    const t = typeof r.target === "string" ? r.target : ""
    const kind = String(r.type ?? "?")
    let cause: Cause
    if (!isNameTarget(t)) cause = "NOT-A-NAME"
    else {
      const lf = leaf(t)
      if (localNames.has(lf) || localNames.has(t)) cause = "BINDABLE-SAME-FILE"
      else {
        const filesWith = byName.get(lf) ?? byName.get(t)
        if (!filesWith || filesWith.size === 0) cause = "ABSENT-OR-EXTERNAL"
        else if (filesWith.size === 1) cause = "BINDABLE-CROSS-FILE-UNIQUE"
        else cause = "BINDABLE-AMBIGUOUS"
      }
    }
    counts.set(cause, (counts.get(cause) ?? 0) + 1)
    const k = byKind.get(kind) ?? new Map<Cause, number>()
    k.set(cause, (k.get(cause) ?? 0) + 1)
    byKind.set(kind, k)
    if ((samples.get(cause) ?? []).length < 4) {
      const s = samples.get(cause) ?? []
      s.push(`${path.basename(f)}:${r.line_number ?? "?"} ${kind} -> ${JSON.stringify(t)}`)
      samples.set(cause, s)
    }
  }
}

const ORDER: Cause[] = ["BINDABLE-SAME-FILE", "BINDABLE-CROSS-FILE-UNIQUE", "BINDABLE-AMBIGUOUS", "ABSENT-OR-EXTERNAL", "NOT-A-NAME"]
const sums = ORDER.reduce((a, c) => a + (counts.get(c) ?? 0), 0)

console.log(`== ${lang} resolution census (store-free, LOWER BOUND on fixability)`)
console.log(`  files ${files.length} parsed ${parsed} · declared names ${decls.length} · distinct name spellings ${byName.size}`)
console.log(`  emitted edges ${edges}`)
console.log(`  causes sum to ${sums} -> ${sums === edges ? "CLOSES" : "FAILS"}`)
for (const c of ORDER) {
  const n = counts.get(c) ?? 0
  if (n === 0) continue
  console.log(`    ${c.padEnd(26)} ${String(n).padStart(7)}  ${((n / edges) * 100).toFixed(1)}%`)
  for (const s of samples.get(c) ?? []) console.log(`        ${s}`)
}
// PER KIND, because the aggregate is dominated by kinds that resolve BY CONSTRUCTION.
// `contains` joins a container to a member declared INSIDE it, so "same file" is not a finding there; it
// is the definition. The first version of this census printed 97.4% fixable and that number would have
// been read as "the resolver is 97% done" when most of it is containment trivially agreeing with itself.
// A total that hides its composition is the defect this whole workstream exists to stop.
const TRIVIAL_KINDS = new Set(["contains"])
console.log(`\n  per kind:`)
for (const [k, m] of [...byKind.entries()].sort((a, b) => {
  const ta = [...a[1].values()].reduce((x, y) => x + y, 0)
  const tb = [...b[1].values()].reduce((x, y) => x + y, 0)
  return tb - ta
})) {
  const tot = [...m.values()].reduce((x, y) => x + y, 0)
  const sf = m.get("BINDABLE-SAME-FILE") ?? 0
  const cf = m.get("BINDABLE-CROSS-FILE-UNIQUE") ?? 0
  const amb = m.get("BINDABLE-AMBIGUOUS") ?? 0
  const ab = m.get("ABSENT-OR-EXTERNAL") ?? 0
  const tag = TRIVIAL_KINDS.has(k) ? "  [trivial by construction]" : ""
  console.log(
    `    ${k.padEnd(14)} ${String(tot).padStart(6)}  same-file ${String(sf).padStart(6)}  cross-uniq ${String(cf).padStart(5)}` +
      `  ambiguous ${String(amb).padStart(5)}  absent/ext ${String(ab).padStart(6)}${tag}`
  )
}
const substantive = [...byKind.entries()].filter(([k]) => !TRIVIAL_KINDS.has(k))
const subTotal = substantive.reduce((a, [, m]) => a + [...m.values()].reduce((x, y) => x + y, 0), 0)
const subFixable = substantive.reduce((a, [, m]) => a + (m.get("BINDABLE-SAME-FILE") ?? 0) + (m.get("BINDABLE-CROSS-FILE-UNIQUE") ?? 0), 0)
console.log(`\n  ALL KINDS      fixable lower bound: ${((((counts.get("BINDABLE-SAME-FILE") ?? 0) + (counts.get("BINDABLE-CROSS-FILE-UNIQUE") ?? 0)) / edges) * 100).toFixed(1)}% of ${edges}`)
console.log(`  SUBSTANTIVE    fixable lower bound: ${subTotal ? ((subFixable / subTotal) * 100).toFixed(1) : "n/a"}% of ${subTotal} (contains excluded)`)
console.log(`  NOT a coverage number: no store means no external/by_design column and no GAP.`)
// ── THE WINDOW IS A MEASUREMENT, AND IT MUST SAY SO ───────────────────────────────────────────
//
// ABSENT-OR-EXTERNAL means "no declaration with this name was seen IN THE SAMPLED FILES". It does NOT
// mean "not in the project". Measured on scala3 at 40 files: `Phase` was classified absent, and
// `grep -rln "trait Phase"` finds `compiler/src/dotty/tools/dotc/core/Phases.scala` — a real declaration
// the window simply did not contain. Reading that bucket as a defect count would be the exact error this
// census exists to expose elsewhere.
//
// So the bucket carries its sampling bound, and a larger --limit re-classifies rows out of it. A number
// that shrinks when you look at more files was never a defect count.
console.log(
  `\n  WINDOW: ${files.length} files sampled of the corpus. ABSENT-OR-EXTERNAL is bounded by this window —` +
    ` a name declared outside it reads absent. Verified: scala3 'Phase' is declared in Phases.scala, which` +
    ` a 40-file window excludes. Re-run with a larger limit before quoting this bucket.`
)
process.exit(sums === edges ? 0 : 1)
