/*
 * declaration-model-impact.ts — HOW MUCH ambiguity a C declaration model would actually remove.
 *
 * The lane reports an `ambiguous` column, and the honest question beside it is: is that ambiguity a
 * property of the LANGUAGE (one entity, several declaration ROWS) or a real name collision? The
 * difference is a STORE decision — merging declaration rows for one entity needs a per-language
 * declaration spec in `src/ast/parallel-indexer.ts` / `src/ast/project-index.ts`, which is shared-file
 * work this lane has recorded as an ASK rather than done. This script measures what that spec would
 * buy, so the ASK carries a number instead of an adjective.
 *
 * THE RULE MEASURED HERE IS THE CONSERVATIVE ONE, and the conservatism is the point — it may only
 * MERGE, never invent:
 *   · `function`  — a prototype in a header beside its definition in a `.c` is ONE entity
 *                   (C 6.2.2p5: one external definition, many declarations). MERGED.
 *   · `type` / `struct` / `union` / `enum` — a tag or typedef alias declared in several files is one
 *                   entity when the names and kinds agree (the usual cause is the same header reached
 *                   through two include paths). MERGED.
 *   · `variable` / `constant` — `extern int x;` beside `int x;` is one entity, but the payload cannot
 *                   tell a definition from a declaration here, so this class is reported and NOT
 *                   counted as a gain.
 *   · `macro` — a `#define` is textual and per-translation-unit; two files defining one name are TWO
 *                   entities and a real collision. NOT merged.
 *   · a name published under MORE THAN ONE KIND — `sqlite3_free` is a function in `src/malloc.c` and a
 *                   macro in `src/sqlite3ext.h`: C's namespaces are separate and this is a property of
 *                   the name model, not a merge candidate. NOT merged.
 *
 * Run: BB_CORPUS_ROOT=~/bb_tests/repositories bun run script/m14/tmp/c-audit/declaration-model-impact.ts sqlite [cap]
 *
 * Measured at the closing commit — see the `resolve.share` line in the output; it is the fraction of
 * ambiguous rows this model would resolve, per corpus.
 */
import { readdirSync, readFileSync, statSync } from "node:fs"
import * as path from "node:path"
import { parseFile } from "../../../../src/ast/pool-worker"

const CORPUS_ROOT = process.env.BB_CORPUS_ROOT ?? path.join(process.env.HOME ?? "", "bb_tests/repositories")
const repo = process.argv[2]
if (!repo) {
  console.error("usage: declaration-model-impact.ts <repo> [cap]")
  process.exit(2)
}
const cap = Number(process.argv[3] ?? 120)
const SIZE_CAP = 1024 * 1024

const files: string[] = []
const walk = (p: string): void => {
  for (const entry of readdirSync(p, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue
    const q = path.join(p, entry.name)
    if (entry.isDirectory()) walk(q)
    else if (q.endsWith(".c") || q.endsWith(".h")) files.push(q)
  }
}
const root = path.join(CORPUS_ROOT, repo)
walk(root)
files.sort()
const sources = files.filter((f) => f.endsWith(".c"))

/**
 * THE SECOND QUESTION: is the ambiguity the NAME MODEL's or the source's?
 *
 * Excluding kinds an edge type can never name is not a tie-break, it is the edge's own semantics. A
 * `calls` edge cannot name a `constant` (`#define X 5` is not callable), a `references` cannot name a
 * `property`, and a FIELD read names a member rather than a project-scope name. When the compatible
 * subset collapses to one kind the row was never ambiguous — the census's flat name space made it
 * look so. The rule only REMOVES candidates, so it can never resolve a row that has two real ones.
 */
/**
 * `constant` and `macro` are ONE class in this lane: the analyzer publishes a `#define` as kind
 * `constant` when its replacement list is a value and `macro` when it has none (or is function-like),
 * so a call to `snprintf` on a Windows arm (`#define snprintf _snprintf`) names a CALLABLE whose kind
 * is `constant`, and a `references` to `decFloat` (`#define decFloat decimal64`) names a macro that
 * SPELLS a type. The first draft of this table treated `constant` as a value and produced 391 rows
 * that "name NO compatible kind" — every one of them a macro, which is a defect in the table, not in
 * the analyzer. It is recorded because the number is what exposed the mistake.
 */
const COMPATIBLE: Record<string, Set<string>> = {
  calls: new Set(["function", "macro", "constant", "property", "variable"]),
  references: new Set(["type", "struct", "union", "enum", "class", "interface", "trait", "macro", "constant"]),
  uses_field: new Set(["property"]),
  uses_ident: new Set(["variable", "constant", "enum_member", "function", "macro"]),
  contains: new Set(["property", "variable", "enum_member", "function", "type", "struct", "union", "enum", "constant"]),
  exports: new Set(["function", "variable", "type", "struct", "union", "enum", "constant"]),
  overrides: new Set(["function", "variable", "constant", "macro", "type"]),
  instantiates: new Set(["type", "struct", "union", "class", "constant"]),
}

/** Per name: the kinds it is declared under, and how many distinct files declare it. */
const declKinds = new Map<string, Set<string>>()
const declFiles = new Map<string, Set<string>>()
for (const f of files) {
  if (statSync(f).size > SIZE_CAP) continue
  const r: any = await parseFile(f, readFileSync(f, "utf8"))
  for (const s of r.symbols ?? []) {
    const n = String(s.name ?? "")
    if (!n) continue
    const k = String(s.kind ?? "")
    const ks = declKinds.get(n)
    if (ks) ks.add(k)
    else declKinds.set(n, new Set([k]))
    const fs2 = declFiles.get(n)
    if (fs2) fs2.add(f)
    else declFiles.set(n, new Set([f]))
  }
}

const MERGE_KINDS = new Set(["function", "type", "struct", "union", "enum", "class"])
let kindResolved = 0
let kindStillAmbiguous = 0
let kindImpossible = 0
const kindExamples: string[] = []
type Verdict = "merge-function" | "merge-type" | "variable-reported-not-merged" | "macro-collision" | "mixed-kind" | "single"
const classes = new Map<Verdict, number>()
let ambiguousRows = 0
let inspected = 0
const examples = new Map<Verdict, string[]>()

for (const f of sources) {
  if (inspected >= cap) break
  if (statSync(f).size > SIZE_CAP) continue
  inspected++
  const r: any = await parseFile(f, readFileSync(f, "utf8"))
  for (const rel of r.relationships ?? []) {
    const target = String(rel.target ?? "")
    const kinds = declKinds.get(target)
    if (!kinds || kinds.size === 0) continue
    const own = declFiles.get(target)
    // only rows this census calls AMBIGUOUS: declared more than once, and not in the edge's own file
    const count = (own?.size ?? 0) > 1 || kinds.size > 1
    if (!count) continue
    if (own && own.has(f)) continue
    ambiguousRows++
    let verdict: Verdict
    if (kinds.size > 1) verdict = "mixed-kind"
    else {
      const only = [...kinds][0]
      if (only === "function") verdict = "merge-function"
      else if (MERGE_KINDS.has(only)) verdict = "merge-type"
      else if (only === "macro") verdict = "macro-collision"
      else if (only === "variable" || only === "constant") verdict = "variable-reported-not-merged"
      else verdict = "single"
    }
    classes.set(verdict, (classes.get(verdict) ?? 0) + 1)
    const list = examples.get(verdict) ?? []
    if (list.length < 5) list.push(`${path.basename(f)}:${rel.line_number} ${rel.type} -> ${target} [${[...kinds].join("/")}]`)
    examples.set(verdict, list)

    // THE KIND-AWARE QUESTION, on the same row.
    const relType = String(rel.type ?? "")
    const metaType = String(rel.metadata?.relationshipType ?? "")
    const compatKey = relType === "uses" ? (metaType === "field_access" ? "uses_field" : "uses_ident") : relType
    const compat = COMPATIBLE[compatKey]
    if (compat) {
      const candidates = [...kinds].filter((k) => compat.has(k))
      if (candidates.length === 0) {
        kindImpossible++
        if (kindExamples.length < 5) kindExamples.push(`${path.basename(f)}:${rel.line_number} ${relType} -> ${target} [${[...kinds].join("/")}] has NO kind this edge type can name`)
      } else if (candidates.length === 1) kindResolved++
      else kindStillAmbiguous++
    }
  }
}

const merged = (classes.get("merge-function") ?? 0) + (classes.get("merge-type") ?? 0)
console.log(`${repo}: files=${inspected} · ambiguous rows in the census sense = ${ambiguousRows}`)
for (const [verdict, n] of [...classes.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${verdict.padEnd(28)} ${String(n).padStart(6)}  ${((100 * n) / Math.max(1, ambiguousRows)).toFixed(1)}%`)
  for (const e of examples.get(verdict) ?? []) console.log(`      ${e}`)
}
console.log(
  `  resolve.share = ${((100 * merged) / Math.max(1, ambiguousRows)).toFixed(2)}% (${merged}/${ambiguousRows}) — the rows a C declaration model would RESOLVE; the rest stay ambiguous by construction.`,
)
const kindTotal = kindResolved + kindStillAmbiguous
console.log(
  `  kindResolve.share = ${((100 * kindResolved) / Math.max(1, kindTotal)).toFixed(2)}% (${kindResolved}/${kindTotal}) — rows whose target keeps more than one DECLARATION but only ONE kind the edge type can name (a macro beside a function, a member beside a tag); ${kindStillAmbiguous} keep two real candidates and ${kindImpossible} name NO compatible kind at all (a modelling defect if it is not 0).`,
)
for (const e of kindExamples) console.log(`      IMPOSSIBLE ${e}`)
