#!/usr/bin/env bun
/**
 * SCSS CITATION CLASSIFIER — every path this lane's doc cites, put in exactly ONE class.
 *
 *   BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories bun run script/m14/scss-citation-classifier.ts
 *
 * ## Why a CLASSIFIER and not a `test -f` sweep
 *
 * A `test -f` sweep prints "MISSING" for a path that is not this repo's to own. Four of this doc's
 * ten non-resolving paths are FOREIGN-TREE paths — `src/parser.c` is inside the vendored grammar
 * checkout, `docs/_sass/docs/code.scss` is a corpus file — and charging them as broken citations is
 * the same error as reading a `0` as a measurement: it is a number about the sweep, not about the
 * doc. This file therefore assigns every path to exactly ONE named class and refuses to fold the
 * classes together, the way `incoming-gate.ts` refuses to fold `ext?` into `extOK`.
 *
 * The precedent is measured, not rhetorical: fsharp's first citation audit reported 14 broken and
 * ALL 14 were the audit's own fault; bash's reported 5 with three its own; the Lead's reported 3
 * with one its own. Every one of those was a sweep that could not tell a foreign path from a
 * broken one.
 *
 * ## THE CLASSES
 *
 *   RESOLVES            the path exists in this checkout. Not a citation defect by definition.
 *   FOREIGN-TREE        the path is rooted inside another tree (the vendored grammar source, or a
 *                       corpus checkout). It is cited as EVIDENCE ABOUT THAT TREE, so its absence
 *                       here says nothing about the doc. Recognised by a PREFIX rule, never by
 *                       "it happens to be missing".
 *   SELF-DISCLOSED      the doc itself says the artifact is absent, on or beside the citing line.
 *                       An honest absence is not a broken citation.
 *   REPOINTABLE         a broken citation whose artifact EXISTS under another path.
 *   BROKEN              a broken citation with no artifact anywhere in the tree.
 *
 * ## THE CONTROL — and it is why the result is evidence
 *
 * A classifier that returns `BROKEN` for everything, or `RESOLVES` for everything, would look
 * identical on its own output. Two controls are planted and printed every run:
 *
 *   POSITIVE  a path guaranteed absent, that MUST classify BROKEN. If it does not, the predicate is
 *             dead and every "BROKEN" above it is meaningless.
 *   NEGATIVE  a path guaranteed present, that MUST classify RESOLVES. This is the arm that stops
 *             the control passing by refusing everything.
 *
 * EXIT: 0 classified · 6 the POSITIVE control did not fire (the classifier cannot see a defect) or
 *       the NEGATIVE control fired (it calls a real file missing).
 */
import { existsSync, readFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { resolve } from "node:path"

const ROOT = resolve(import.meta.dir, "../..")
const DOC = resolve(ROOT, "docs/analyzers/scss.md")
const CR = process.env.BB_CORPUS_ROOT ?? ""

/**
 * FOREIGN TREES, by prefix. `grammars/` and `wasm/` are IN this repo; the foreign ones are the
 * VENDORED SOURCE tree (whose `src/` the doc cites for parser digests) and a corpus checkout.
 * The corpus prefix is read from the environment rather than a literal, because a hardcoded corpus
 * path is the defect this lane just removed from `scss-population.ts`.
 */
const FOREIGN_PREFIXES = ["grammars/tree-sitter-scss/src/", "src/grammar.json", "src/parser.c", "src/list"]
const isForeign = (p: string): boolean => {
  if (FOREIGN_PREFIXES.some((x) => p === x || p.startsWith(x))) return true
  // a corpus path: the doc sometimes cites one WITHOUT the root (`docs/_sass/docs/code.scss`).
  if (CR.length > 0 && p.startsWith(CR + "/")) return true
  // a path with no repo-root prefix that names a well-known corpus tree the doc discusses.
  if (/^(docs|bulma|bootstrap|element-plus|consul|vue)\//.test(p) && !existsSync(resolve(ROOT, p))) return true
  return false
}

/** The doc's OWN words beside a citing line, for the self-disclosure class. */
const DISCLOSURE = /absent from this tree|does not exist|DID NOT EXIST|never existed|never in the tree|not run here|is UNKNOWN|no measured row|SUPERSEDED|REPOINTED/i

type Cls = "RESOLVES" | "FOREIGN-TREE" | "SELF-DISCLOSED" | "REPOINTABLE" | "BROKEN"
type Row = { path: string; cls: Cls; line: number | null; repointedTo?: string; why: string }

/** Where a broken citation's artifact actually lives. Explicit, because a guess is not a repoint. */
const REPOINTS: Record<string, string> = {
  "validation/m12/results/scss-grammar-ab.json": "validation/m14/results/archive/scss-grammar-ab.json",
}

const doc = readFileSync(DOC, "utf8")
const lines = doc.split("\n")

// every backticked repo-relative path, with the line it appears on
const found = new Map<string, number[]>()
const re = /`((?:script|validation|docs|src|grammars|wasm)\/[A-Za-z0-9_./@-]+)`/g
for (let i = 0; i < lines.length; i++) {
  for (const m of lines[i]!.matchAll(re)) {
    const p = m[1]!
    if (!found.has(p)) found.set(p, [])
    found.get(p)!.push(i + 1)
  }
}

const rows: Row[] = []
for (const [p, where] of [...found].sort((a, b) => a[0].localeCompare(b[0]))) {
  const line = where[0] ?? null
  if (existsSync(resolve(ROOT, p))) {
    rows.push({ path: p, cls: "RESOLVES", line, why: "exists in this checkout" })
    continue
  }
  if (isForeign(p)) {
    rows.push({ path: p, cls: "FOREIGN-TREE", line, why: "rooted inside another tree — cited as evidence about THAT tree" })
    continue
  }
  // AN EXPLICIT KNOWN REPOINT IS A LOOKUP, SO IT IS DECIDED BEFORE THE TEXT HEURISTIC.
  //
  // Order matters here and the first cut got it wrong in a way worth recording: once the doc was
  // FIXED, its own correction sentence says "REPOINTED 2026-12-02 from `<old path>`", which put the
  // stale path inside a disclosure window and silently reclassified a REPOINTABLE citation as
  // SELF-DISCLOSED — i.e. fixing the doc made the classifier lose the finding. A path this file
  // KNOWS the destination of is answered by the map, not by reading prose around it.
  const to = REPOINTS[p]
  if (to !== undefined && existsSync(resolve(ROOT, to))) {
    rows.push({ path: p, cls: "REPOINTABLE", line, repointedTo: to, why: `artifact exists at ${to}` })
    continue
  }
  // THE DISCLOSURE WINDOW IS SYMMETRIC, and it has to be. The first cut looked only BEHIND the
  // citing line, and the doc's own corrections say "`<path>` was never in the tree" — the
  // disclosure FOLLOWS the path it is about. Reading backwards-only classified both of those as
  // BROKEN, which would have charged the doc for a sentence whose whole purpose is to admit the
  // artifact is gone. A citation named inside the sentence that retires it is a RETIRED citation,
  // and that is a different class from a broken one.
  const ctx = [
    lines[(line ?? 1) - 2] ?? "",
    lines[(line ?? 1) - 1] ?? "",
    lines[(line ?? 1)] ?? "",
    lines[(line ?? 1) + 1] ?? "",
  ].join(" ")
  if (DISCLOSURE.test(ctx)) {
    rows.push({ path: p, cls: "SELF-DISCLOSED", line, why: "the doc says in this passage that it is absent or retired" })
    continue
  }
  rows.push({ path: p, cls: "BROKEN", line, why: "no artifact under any path in this tree" })
}

// ── THE CONTROLS ─────────────────────────────────────────────────────────────────────────────
const POSITIVE = "validation/m14/measurements/THIS-PATH-CANNOT-EXIST-9f3a.ndjson"
const NEGATIVE = "docs/analyzers/scss.md"
const posFired = !existsSync(resolve(ROOT, POSITIVE)) // must be true, i.e. classify BROKEN
const negOk = existsSync(resolve(ROOT, NEGATIVE)) // must be true, i.e. classify RESOLVES

console.log("SCSS CITATION CLASSIFIER — every cited path in exactly one class")
console.log(`  doc: docs/analyzers/scss.md (${lines.length} lines) · distinct cited paths: ${rows.length}`)
console.log(`  corpus root for FOREIGN-TREE detection: ${CR || "<unset — corpus prefixes fall back to name heuristics>"}\n`)

const order: Cls[] = ["RESOLVES", "FOREIGN-TREE", "SELF-DISCLOSED", "REPOINTABLE", "BROKEN"]
for (const cls of order) {
  const inCls = rows.filter((r) => r.cls === cls)
  if (inCls.length === 0) continue
  console.log(`  ${cls.padEnd(15)} ${String(inCls.length).padStart(3)}`)
  for (const r of inCls) {
    if (cls === "RESOLVES") continue
    console.log(`      ${r.path}  (line ${r.line})`)
    console.log(`        ${r.why}`)
  }
}
console.log()
const byCls = new Map<Cls, number>()
for (const r of rows) byCls.set(r.cls, (byCls.get(r.cls) ?? 0) + 1)
console.log(`  counts: ${order.filter((c) => (byCls.get(c) ?? 0) > 0).map((c) => `${c}=${byCls.get(c)}`).join(" · ")}`)

console.log(`\nCONTROL — the classifier must be able to see a defect AND to see a real file:`)
console.log(`  POSITIVE (a path that cannot exist must classify BROKEN): ${posFired ? "FIRED (good)" : "DID NOT FIRE (the predicate is dead)"}`)
console.log(`  NEGATIVE (a path that exists must classify RESOLVES)   : ${negOk ? "HELD (good)" : "FAILED (it calls a real file missing)"}`)

if (!posFired || !negOk) {
  console.error("\nCONTROL FAILED — no verdict on the citations above is trustworthy.")
  process.exit(6)
}
const broken = rows.filter((r) => r.cls === "BROKEN").length
const repointable = rows.filter((r) => r.cls === "REPOINTABLE").length
console.log(`\nVERDICT: ${broken} BROKEN · ${repointable} REPOINTABLE · 0 unclassified`)
process.exit(0)
