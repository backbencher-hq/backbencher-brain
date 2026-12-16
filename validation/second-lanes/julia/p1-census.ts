// P1 FAULT CENSUS — julia. Every GAP row gets exactly ONE named cause, and the causes must sum
// to the GAP (exit non-zero if they do not).
//
// Adapted from `validation/second-lanes/objective-c/p1-census.ts` (which adapted
// `validation/second-lanes/clojure/p1-census.ts`). The SHAPE is reused deliberately — the
// population definition, the symbol-scoped + file-level routing, the sum assertion. The CAUSE
// VOCABULARY is this lane's own, read off the discriminators `real-julia-analyzer.ts` actually
// writes, because collapsing them onto another lane's words would name the wrong doubt.
//
// ## STATUS: RUN ON THE LANE STORE (2026-12-15)
//
// The lane store exists now:
//   .tmp-julia/projects/1367a55298f0f06802ee7d4d2c39fdc7483318a0/brain.db
// and this tool runs against it. On the live store it prints:
//   GAP population 14321 (symbol-scoped 10447 + file-level 3874) -> CLOSES
//   causes sum to 14321 -> CLOSES
//   unexplained 7855 (54.9%) -- criterion 3 is NOT MET; see
//   validation/second-lanes/julia/p1-census-rerun.txt and criterion3-causes.md.
// The earlier dry runs against foreign populations (2 fixture files; the flutter objective-c
// store) proved the mechanism only and are kept as history in p1-census-dryrun.txt.
//
// ## The GAP population
//
// Defined by the CANONICAL taxonomy, never by a hand-written negation: `gapSql()` from
// `src/ast/binding-policy-taxonomy.ts`. A row is GAP when it has no `bindingPolicy`, no
// `isExternalTarget` and no `externalReason` — three `IS NULL` tests, so a future metadata key
// lands in by-design rather than silently falling out of both buckets.
//
// ## Why every cause is read from metadata and never re-derived from text
//
// The analyzer already recorded why it did not bind: `isForeignCall`/`ffi` (a C symbol behind
// `ccall`/`@ccall`), `isMacroCall` (`@inline`), `isWhereBound` (a type variable in `where T`,
//   written with `isSubtype`), `isFieldRead` (a member read off a receiver), `localBinding` (a
// proved local scope binding), `importForm`/`isImport` (a module reference), `partPath`/
// `isJuliaInclude` (a file inclusion). A census that re-read the target STRING would be a second,
// weaker analyzer disagreeing with the first — the mirror-not-oracle defect. So: read what the
// analyzer said, and where it said nothing, say `unexplained` rather than inventing a reading.
//
// Two of the lane's classes are NOT metadata-readable and are assigned by KIND instead, with the
// basis saying so plainly:
//
//   contains   `owner -> owner.member` — the target is a qualified MEMBER key. Where the row is
//              unbound the member is a PARAMETRIC-TYPE MEMBER or a member of a type this file does
//              not declare. The analyzer emits `contains` as a structural edge and never marks it.
//   extends    a supertype outside the project (`Real`, `AbstractArray`, `Number`) — the name is
//              exact and simply has no in-project declaration.
//
// Both are labelled `(by kind)` in their basis so a reader can tell a read fact from an inferred
// one. They are refused as GAP *causes* only if the metadata contradicts them: the metadata tests
// run FIRST, so a `contains` row carrying `localBinding` is counted as local, not as a member.
//
// ## The two populations, and why file-level rows are routed through the STORE
//
// `brain_relationship` holds symbol-scoped rows (joinable to `brain_symbol` → `brain_file.language`)
// and file-level rows whose `source_symbol_id` is NULL and whose source path is embedded in the id
// (`<project>:rel:file:<path>:<symbol>:<type>:<n>`). The path is looked up in `brain_file` — the
// store's own answer for that file — rather than through `detectLanguageFromPath`. The store is the
// authority on what it indexed; the id is only a carrier.
//
//   npx tsx validation/second-lanes/julia/p1-census.ts <brain.db> [language] [--json]
//
// `language` defaults to `julia` (this lane's one name).
//
// EXIT CODES, and they are distinct on purpose:
//   0  the causes sum to the GAP
//   1  they do not sum — the census is INVALID and its numbers must not be quoted
//   2  bad input (no db path, db missing, db unreadable, db is not a bb store)
import Database from "better-sqlite3"
import { gapSql } from "../../../src/ast/binding-policy-taxonomy"

const dbPath = process.argv[2]
if (!dbPath) {
  console.error("usage: p1-census.ts <brain.db> [language] [--json]")
  process.exit(2)
}
const L = process.argv.slice(3).find((a) => !a.startsWith("--")) ?? "julia"
const JSON_OUT = process.argv.includes("--json")

/**
 * A census that cannot open its input must say so and stop. An uncaught driver throw also exits
 * non-zero, but it prints a stack trace where the reader needs a sentence — and, worse, a caller
 * that only checks `!== 0` cannot tell a missing db from a census that FAILED TO CLOSE. The two
 * have different remediations, so they get different codes.
 */
let db: Database.Database
try {
  db = new Database(dbPath, { readonly: true, fileMustExist: true })
  db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='brain_relationship'").get()
} catch (e: any) {
  console.error(`REFUSED: ${dbPath} is not a readable bb store (${String(e?.message ?? e).slice(0, 160)})`)
  process.exit(2)
}
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]

const GAPS = gapSql("json_extract(r.metadata, '$.bindingPolicy')", "r.metadata")

/** Parse metadata defensively: a malformed JSON blob must not abort the census. */
function mdOf(raw: unknown): any {
  if (raw == null) return {}
  if (typeof raw === "object") return raw
  try {
    return JSON.parse(String(raw))
  } catch {
    return {}
  }
}

/**
 * Assign ONE cause, first match wins.
 *
 * Order matters and is the census's argument, not an accident:
 *
 *  1. `localBinding` FIRST. It is the strongest fact a GAP row can carry: the analyzer PROVED the
 *     name is bound in a local scope, so no project declaration can ever be its target and the NULL
 *     is correct. It outranks every producer marker, because for these rows those markers are also
 *     true and counting them first would hide the largest disposition class in the lane.
 *  2. The foreign seam (`isForeignCall` / `ffi: 1` / `foreignSymbol`) — a C symbol. No julia file
 *     can declare it.
 *  3. The producer markers the analyzer writes for its own edge kinds: macro call, where-bound type
 *     variable, field/member read — each also identifies a construct that is not a declaration.
 *  4. The analyzer's own verdicts on module/file relations: `isExternal` on an import, `isJuliaInclude`.
 *  5. Kind-shaped fallbacks for the two families that carry no discriminator (`contains`, `extends`).
 *  6. `unexplained` — never a guess.
 */
function causeOf(md: any, kind: string): { cause: string; basis: string } {
  // 1. A proved local binding is a RESULT, not a failure. `parallel-indexer.ts` writes
  //    `bindingPolicy: 'terminal-local-binding'` for these rows when the policy label survives; where
  //    it does not, the row is MARKED AND UNLABELED — a true fact nobody recorded, which is a
  //    disposition fix, not resolver work.
  if (md?.localBinding === true || md?.localBinding === 1) {
    return {
      cause: "local-binding-unlabeled",
      basis:
        "metadata.localBinding=true: the analyzer proved the name is bound in a LOCAL scope (parameter, loop/let/catch variable), so no project declaration can be its target — the NULL is correct and only the policy label is missing",
    }
  }

  // 2. The C seam. Two spellings: `ccall(:sym, …)` / `ccall((:sym, :lib), …)` write the marker on a
  //    dedicated edge to the C SYMBOL, and `@ccall sym(…)` marks the callee it recovered. `ffi: 1` is
  //    the same fact in the cross-language seam's own documented key (measured: 400 rows carried
  //    `isForeignCall` and 0 carried `ffi` before the spelling was unified, so read both).
  if (md?.isForeignCall === true || md?.ffi === 1 || typeof md?.foreignSymbol === "string") {
    const sym = typeof md?.foreignSymbol === "string" ? md.foreignSymbol : "(unnamed)"
    return {
      cause: "foreign-c-symbol",
      basis: `metadata.isForeignCall/ffi=1${md?.foreignLibrary ? ` (library ${md.foreignLibrary})` : ""}: the target is the C symbol \`${sym}\` at an \`ccall\`/\`@ccall\` boundary — no julia file can ever declare it, so it can never bind here`,
    }
  }

  // 3. Producer markers for constructs that are NOT declarations in this graph.
  if (md?.isMacroCall === true) {
    return {
      cause: "macro-call",
      basis:
        "metadata.isMacroCall=true: the target is a MACRO (`@inline`, `@testset`, `Base.@kwdef`), which expands at parse time and is not a callable binding — a macro is not a symbol this graph can answer",
    }
  }
  if (md?.isWhereBound === true) {
    return {
      cause: "type-parameter",
      basis:
        "metadata.isWhereBound=true (with isSubtype): the target is a TYPE VARIABLE introduced by `where T`/`{T<:X}`, a binding of the signature, not a declaration in the project",
    }
  }
  if (md?.isFieldRead === true || md?.isOperatorMember === true) {
    return {
      cause: "member-of-receiver",
      basis:
        "metadata.isFieldRead/isOperatorMember=true: the target is a MEMBER read off a receiver (`x.field`, `x.:(==)`) — the member belongs to the receiver's type, which is decided by the receiver, not by the name",
    }
  }

  // 4. Module- and file-level relations, where the analyzer published its own verdict.
  if (md?.isExternal === true) {
    return {
      cause: "module-qualified-external",
      basis:
        "metadata.isExternal=true: the analyzer classified this import target as outside the project (a stdlib/`Base`/third-party module). NOTE the lane withdraws this claim on DOTTED targets (`using A.B`), which then read unresolved — see §THE EXTERNAL CLAIM in real-julia-analyzer.ts",
    }
  }
  if (md?.isJuliaInclude === true || typeof md?.partPath === "string") {
    return {
      cause: "file-inclusion-no-file-symbol",
      basis:
        "metadata.isJuliaInclude/partPath: an `include(\"…\")` file inclusion. julia publishes no FILE symbol, so a `part_of` edge has nothing to bind to — unresolved BY CONSTRUCTION, not by resolution failure",
    }
  }
  if (md?.isImport === true || md?.importForm !== undefined) {
    return {
      cause: "module-qualified-reference",
      basis:
        "metadata.isImport/importForm: a `using`/`import` reference to a MODULE or a name selected from one. The module is not a symbol this lane indexes, and the selected name is qualified to a namespace the file does not guarantee",
    }
  }

  // 5. Kind-shaped fallbacks. These are assigned BY KIND, not from a discriminator, and their basis
  //    says so. Metadata tests run above, so a row that carries a stronger fact never lands here.
  if (kind === "contains") {
    return {
      cause: "owner-member-key-unbound",
      basis:
        "(by kind) a `contains` row's target is a qualified MEMBER key `owner.member`. Unbound, the member is a parametric-type member (`S{T}.f`) or a member of a type declared in another file — the target names a path the resolver cannot follow, not a missing declaration",
    }
  }
  if (kind === "extends") {
    return {
      cause: "supertype-outside-project",
      basis:
        "(by kind) an `extends` row whose supertype (`Real`, `AbstractArray`, `Number`, `Exception`) is declared in `Base`/`Core`/stdlib or outside the project: the name is exact and has no in-project declaration to bind",
    }
  }
  if (kind === "part_of") {
    return {
      cause: "file-inclusion-no-file-symbol",
      basis: "(by kind) a `part_of` row: julia publishes no FILE symbol, so a file inclusion can never bind",
    }
  }

  // 6. Nothing the analyzer wrote explains it.
  return {
    cause: "unexplained",
    basis: "no resolver discriminator in metadata; needs a code read",
  }
}

// ── population: symbol-scoped ──────────────────────────────────────────────────────────────────
const symRows = q(
  `SELECT r.relationship_type kind, r.target_external tgt, r.metadata md
   FROM brain_relationship r
   JOIN brain_symbol s ON s.id = r.source_symbol_id
   JOIN brain_file f ON f.id = s.file_id
   WHERE f.language = ? AND r.target_symbol_id IS NULL AND ${GAPS}`,
  L,
)

// ── population: file-level ────────────────────────────────────────────────────────────────────
// The source path is embedded in the id after `:rel:file:` and ends at the next ':' — a path
// segment cannot contain one on the platforms the store writes, and the tail after it names the
// symbol, the relationship type and a counter.
const MARK = ":rel:file:"
function pathFromId(id: string): string | null {
  const at = id.indexOf(MARK)
  if (at < 0) return null
  const rest = id.slice(at + MARK.length)
  const c = rest.indexOf(":")
  return c > 0 ? rest.slice(0, c) : null
}

// The set of paths the STORE says belong to this language. Read once: a per-row lookup would be one
// query per relationship, and this table is the only authority that knows what the router decided.
const langPaths = new Set(
  (q(`SELECT relative_path p FROM brain_file WHERE language = ?`, L) as any[]).map((r) => String(r.p)),
)

// File-level STORE-WIDE GAP rows whose path is not a `julia` file. Two different populations live
// here and are counted separately below:
//   otherLangPath  the path IS in `brain_file`, under another language — another lane's rows,
//                  picked up because file-level rows are not scoped by a project join here.
//   pathNotInStore the path is in NO `brain_file` row at all — a store whose `brain_relationship`
//                  disagrees with its own `brain_file`, which is a finding about the STORE and not
//                  about this lane. Counted rather than silently filtered, because a silent drop
//                  would report the disagreement as a smaller GAP.
let otherLangPath = 0
let pathNotInStore = 0
const allPaths = new Set(
  (q(`SELECT relative_path p FROM brain_file`) as any[]).map((r) => String(r.p)),
)
const fileGap = (
  q(
    `SELECT r.id, r.relationship_type kind, r.target_external tgt, r.metadata md
     FROM brain_relationship r
     WHERE r.source_symbol_id IS NULL AND r.target_symbol_id IS NULL AND ${GAPS}`,
  ) as any[]
).filter((r) => {
  const p = pathFromId(r.id)
  if (p == null) return false // no path at all: counted as `unattributable` below
  if (langPaths.has(p)) return true
  if (allPaths.has(p)) otherLangPath++
  else pathNotInStore++
  return false
})

// Rows that belong to no language line at all: no source symbol and no path in the id. They cannot
// be attributed to julia, and folding them in would INFLATE the lane, so they are measured and
// declared instead of counted.
const unattributable = (
  q(`SELECT r.id FROM brain_relationship r WHERE r.source_symbol_id IS NULL AND r.target_symbol_id IS NULL AND ${GAPS}`) as any[]
).filter((r) => pathFromId(String(r.id)) == null).length

// ── the census ────────────────────────────────────────────────────────────────────────────────
const all = [
  ...symRows.map((r) => ({ kind: String(r.kind), tgt: r.tgt as string | null, md: mdOf(r.md) })),
  ...fileGap.map((r) => ({ kind: String(r.kind), tgt: r.tgt as string | null, md: mdOf(r.md) })),
]

const counts = new Map<string, number>()
const bases = new Map<string, string>()
const samples = new Map<string, string[]>()
for (const r of all) {
  const { cause, basis } = causeOf(r.md, r.kind)
  counts.set(cause, (counts.get(cause) ?? 0) + 1)
  bases.set(cause, basis)
  // A bounded sample per cause, so a reader can see WHICH names a bucket holds instead of trusting
  // its label. Three is enough to show a reader the shape and small enough not to bury the table.
  const s = samples.get(cause) ?? []
  if (s.length < 3 && r.tgt) {
    s.push(`${r.kind} -> ${r.tgt}`)
    samples.set(cause, s)
  }
}

const total = all.length
const summed = [...counts.values()].reduce((a, b) => a + b, 0)
const closes = summed === total

// By-kind and by-discriminator are the two cuts criterion 3 asks for; the cause table is the third
// (it is the assertion). All three are printed so a reader can check the split rather than the total.
const byKind = new Map<string, number>()
for (const r of all) byKind.set(r.kind, (byKind.get(r.kind) ?? 0) + 1)

const byDisc = new Map<string, number>()
for (const r of all) {
  const keys = [
    "reasonCode",
    "bindingPolicy",
    "localBinding",
    "isForeignCall",
    "ffi",
    "isMacroCall",
    "isWhereBound",
    "isFieldRead",
    "isExternal",
    "isJuliaInclude",
    "isImport",
    "importForm",
    "isQualifiedReference",
  ]
  const present = keys.filter((k) => r.md[k] !== undefined)
  const label = present.length === 0 ? "<none>" : present.join(",")
  byDisc.set(label, (byDisc.get(label) ?? 0) + 1)
}

const causes = [...counts.entries()]
  .sort((a, b) => b[1] - a[1])
  .map(([c, n]) => ({
    cause: c,
    rows: n,
    share: total === 0 ? 0 : +(n / total).toFixed(4),
    basis: bases.get(c),
    samples: samples.get(c) ?? [],
  }))

if (JSON_OUT) {
  console.log(
    JSON.stringify(
      {
        language: L,
        db: dbPath,
        gap: total,
        closes,
        summed,
        populations: { symbolScoped: symRows.length, fileLevel: fileGap.length },
        unattributableRowsExcluded: unattributable,
        fileLevelRowsOfOtherLanguages: otherLangPath,
        fileLevelRowsWhosePathIsInNoBrainFile: pathNotInStore,
        causes,
        byKind: Object.fromEntries([...byKind.entries()].sort((a, b) => b[1] - a[1])),
        byDiscriminator: Object.fromEntries([...byDisc.entries()].sort((a, b) => b[1] - a[1])),
      },
      null,
      2,
    ),
  )
} else {
  console.log(`== ${L} P1 fault census`)
  console.log(`  store: ${dbPath}`)
  if (total === 0) {
    console.log(`  GAP population 0 — the store holds no unresolved ${L} rows.`)
    console.log(`  CAUTION: an empty lane population is NOT a clean bill of health — check the file`)
    console.log(`  count for this language before reading 0 as "nothing wrong".`)
  } else {
    console.log(
      `  GAP population ${total} (symbol-scoped ${symRows.length} + file-level ${fileGap.length}) -> ${closes ? "CLOSES" : "FAILS"}`,
    )
    console.log(`  causes sum to ${summed} -> ${closes ? "CLOSES" : "FAILS"}`)
    console.log(`  excluded from this lane: ${otherLangPath} file-level rows whose path is another language,`)
    console.log(`    ${unattributable} dead-end rows with no path in the id, ${pathNotInStore} whose path is in NO brain_file row`)
    console.log("")
    console.log("  -- by relationship_type --")
    for (const [k, n] of [...byKind.entries()].sort((a, b) => b[1] - a[1])) {
      console.log(`    ${k.padEnd(30)} ${String(n).padStart(6)}  ${((n / total) * 100).toFixed(1)}%`)
    }
    console.log("")
    console.log("  -- by metadata discriminator --")
    for (const [k, n] of [...byDisc.entries()].sort((a, b) => b[1] - a[1])) {
      console.log(`    ${k.padEnd(46)} ${String(n).padStart(6)}`)
    }
    console.log("")
    console.log("  -- by assigned cause --")
    for (const c of causes) {
      console.log(`    ${c.cause.padEnd(38)} ${String(c.rows).padStart(6)}  ${(c.share * 100).toFixed(1)}%`)
      console.log(`      basis: ${c.basis}`)
      for (const s of c.samples) console.log(`      e.g.  ${s}`)
    }
  }
}
db.close()
process.exit(closes ? 0 : 1)
