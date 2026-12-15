#!/usr/bin/env bun
// ─────────────────────────────────────────────────────────────────────────────────────────────
// SECOND-LANES DENOMINATOR INSTRUMENT — the only permitted source of a per-language number.
//
// WHY THIS FILE EXISTS
//   A language's population was reported as "2,000 resolved" against a real 60,000. The number was
//   not a lie; the DENOMINATOR was a part of the population, and nothing on the page said so. Two
//   mechanisms caused it, both measured on real stores on 2026-12-13:
//
//     1. COUNT(*) over the whole store counts OTHER LANGUAGES. The solidity store holds 96,427 rows
//        of which 40,684 belong to solidity; the clojure store holds 44,730 of which 42,729 do.
//     2. An INNER JOIN through source_symbol_id DROPS every file-level row. The solidity store has
//        36,453 rows with source_symbol_id IS NULL — 38% of the store, invisible to that join.
//
//   So attribution goes through `detectLanguageFromPath` — THE INDEXER'S OWN ROUTER — never a second,
//   invented rule. File-level rows are merged by parsing their id.
//
// FILE-LEVEL ROW ID SHAPE (why a path/extension test is wrong)
//     <projectId>:rel:file:<relativePath>:<target>:<kind>:<line>
//   The extension sits INSIDE the path segment, not at the tail. A first attempt tested `%.sol:%` and
//   matched 0 of 36,453 rows. The parse below splits on the known prefix and the known `<kind>:<line>`
//   tail, and treats everything between path and kind as the target (a target may contain a colon).
//
// WHAT IT PRINTS — the six counts and the contract (docs/second-lanes/PLAN.md §2)
//     files indexed/admitted · router-attributed edges · GAP split named-policy vs UNEXPLAINED ·
//     wrong-rate (later phases) · store status · verdict;  edges = resolved + external + refused + gap
//
// THE CROSS-CHECK ARM
//   The population is computed two independent ways (map-based attribution and a nested WITH query).
//   When they disagree the run is INVALID and no number is reported. The contract is the instrument's
//   own self-test — it caught three parsing bugs in one script in the previous round.
//
// USAGE
//   npx tsx validation/second-lanes/instrument/denominator.ts <brain.db> [language ...]
//   npx tsx validation/second-lanes/instrument/denominator.ts <brain.db> --all
//   npx tsx validation/second-lanes/instrument/denominator.ts <brain.db> <lang> --json
//   npx tsx validation/second-lanes/instrument/denominator.ts <brain.db> <lang> --kinds   (per-kind table)
//
// EXIT CODES   0 = contract closes and both arms agree · 1 = contract FAILED (no number is quotable)
//              2 = usage / unreadable store
//
// READ-ONLY. This file opens the store readonly and never writes. It is not a gate for the fleet; it
// is the measurement every lane number runs through.
// ─────────────────────────────────────────────────────────────────────────────────────────────
import Database from "better-sqlite3"
import { detectLanguageFromPath } from "../../../src/ast/language-detection"
import {
  isByDesignPolicy,
  byDesignPolicySql,
  declaredExternalSql,
  gapSql,
  unattributedRowsSql,
} from "../../../src/ast/binding-policy-taxonomy"

const argv = process.argv.slice(2)
const dbPath = argv[0]
if (!dbPath) {
  console.error("usage: denominator.ts <brain.db> [language ... | --all] [--json] [--kinds]")
  process.exit(2)
}
const FLAGS = new Set(argv.filter((a) => a.startsWith("--")))
const JSON_OUT = FLAGS.has("--json")
const SHOW_KINDS = FLAGS.has("--kinds")
const ALL = FLAGS.has("--all")
const wanted = argv.slice(1).filter((a) => !a.startsWith("--"))

/** The ten languages this workstream owns. --all reports exactly these plus anything else present. */
const OURS = [
  "clojure", "solidity", "php", "erlang", "lua", "julia", "graphql", "protobuf", "objective-c", "scala",
]

type Bucket = {
  edges: number
  resolved: number
  external: number
  byDesign: number
  gap: number
  /** a `bindingPolicy` present that the canonical taxonomy recognises as NEITHER external NOR
   *  by-design. Never silently absorbed into another bucket — it is a finding, not a rounding. */
  residualPolicy: number
  /** GAP rows carrying NO policy and NO externalReason: the defect population. */
  gapUnexplained: number
}
const empty = (): Bucket => ({
  edges: 0, resolved: 0, external: 0, byDesign: 0, gap: 0, residualPolicy: 0, gapUnexplained: 0,
})

/** File-level row ids: `<pid>:rel:file:<path>:<target>:<kind>:<line>` — path is the segment after the
 *  marker, up to the first colon that is followed by target text. See the header for why. */
const KIND_LINE_TAIL = /:([a-z_]+):(\d+)(?::.*)?$/
const FILE_LEVEL_MARK = ":rel:file:"
function pathFromFileLevelId(id: string): string | null {
  const at = id.indexOf(FILE_LEVEL_MARK)
  if (at < 0) return null
  const rest = id.slice(at + FILE_LEVEL_MARK.length)
  const tail = KIND_LINE_TAIL.exec(rest)
  if (!tail) return null
  const before = rest.slice(0, tail.index)
  const c = before.indexOf(":")
  if (c <= 0) return null
  return before.slice(0, c)
}

/** Tolerant truthiness: the flag is written `true` by one pass and `1` by another (measured). */
function isExternal(md: string | null): boolean {
  if (!md) return false
  let parsed: any
  try {
    parsed = JSON.parse(md)
  } catch {
    return false
  }
  // --- THE TAXONOMY DEFINES EXTERNAL AS A DISJUNCTION, AND THIS READ ONE TERM ----------------
  //
  // `binding-policy-taxonomy.ts:declaredExternalSql` is
  //     (bindingPolicy = 'declared-external' OR isExternalTarget = 1)
  // and this function implemented only the second half. Every lane that promotes a checkable claim to
  // the external column — go, java, kotlin, and now solidity's S2-13 — was therefore reported as
  // `residual-policy` instead of `external`, which made the cross-check arm DISAGREE with the taxonomy
  // and the run INVALID.
  //
  // Caught by the instrument's own cross-check on the first store that used the policy, which is what
  // that arm is for. The two terms are now spelled the same way the taxonomy spells them.
  const v = parsed?.isExternalTarget
  const flagged = v === true || v === 1 || v === "true" || v === "1"
  return flagged || parsed?.bindingPolicy === "declared-external"
}

function policyOf(md: string | null): string | null {
  if (!md) return null
  try {
    return JSON.parse(md)?.bindingPolicy ?? null
  } catch {
    return null
  }
}

function hasExternalReason(md: string | null): boolean {
  if (!md) return false
  try {
    return JSON.parse(md)?.externalReason != null
  } catch {
    return false
  }
}

/**
 * THE FOUR-BUCKET PARTITION, read from the CANONICAL taxonomy rather than restated here.
 *
 * `src/ast/binding-policy-taxonomy.ts` is the one place that decides whether an unresolved row is a
 * RESULT or a GAP, and its header documents the identical NULL trap this instrument hit on its first
 * run (§1.4 of the ledger). Restating that predicate here — which the first version did — is how the
 * campaign's hand-written prefix lists drifted apart in the first place. So the JS side calls
 * `isByDesignPolicy` and the SQL side calls `byDesignPolicySql`/`declaredExternalSql`/`gapSql`, and
 * neither can drift from the other.
 *
 * `residualPolicy` exists because the taxonomy's two predicates do NOT cover every row: a policy
 * spelled outside the `refused-`/`withdrawn-`/`declined-`/`suppressed-` families and not equal to a
 * standalone entry is neither external nor by-design. Such a row is a defect in the POLICY
 * VOCABULARY, and the first version of this instrument folded it silently into "named". It is now
 * its own counted column.
 */
function classify(
  md: string | null,
  resolved: boolean
): "resolved" | "external" | "byDesign" | "gap" | "residualPolicy" {
  if (resolved) return "resolved"
  if (isExternal(md)) return "external"
  const policy = policyOf(md)
  if (policy != null && policy !== "") {
    return isByDesignPolicy(policy) ? "byDesign" : "residualPolicy"
  }
  // No policy at all. The taxonomy's gapSql additionally requires every external-ish key to be
  // absent; a row carrying only `externalReason` with no flag is a different (also counted) shape.
  return "gap"
}

// ── ARM 1: map-based attribution through the indexer's own router ────────────────────────────────
let db: Database.Database
try {
  db = new Database(dbPath, { readonly: true, fileMustExist: true })
} catch (e) {
  console.error(`denominator: cannot open ${dbPath} read-only: ${(e as Error).message}`)
  process.exit(2)
}

// ── THE ROUTING AXIS, AND WHY THE TWO ARMS EVER DISAGREED ────────────────────────────────────────
//
// `detectLanguageFromPath(path)` is FILENAME-ONLY. It is not the indexer's whole decision. For the
// one ambiguous extension — `.h`, shared by C, C++ and Objective-C — the indexer calls it WITH the
// file CONTENT (`language-detection.ts: if (ext === "h" && content)`) and sniffs
// `@interface`/`@protocol`/`@implementation`. Called with a path and no content it falls through to
// `EXTENSION_LANGUAGE` and answers **c**.
//
// That asymmetry was live in this file: ARM 1 routed symbol rows by the router and file-level rows
// by the router, while ARM 2 filtered symbol rows by `f.language` — the STORED language, which is
// the content-aware answer. On a store whose headers are Objective-C the two arms therefore counted
// different populations of the same rows and DISAGREED by exactly the header rows:
//
//     objective-c  arm1 7,560  vs arm2 7,853   (+293 = symbol rows on .h files stored objective-c)
//     c            arm1   546  vs arm2   253   (arm1 invented 293 C rows out of Objective-C headers)
//
// So the store's own `brain_file.language` is the FIRST authority — it is the indexer's verdict,
// content included — and the router is the FALLBACK, for rows whose source file the store no longer
// holds (a stale row whose path still routes). Both arms now call `languageOf`, so the arms stay
// independent where independence matters (the classification predicates, which is what the
// cross-check exists to test) and cannot drift on the routing axis.
const storeLanguage = new Map<string, string>()
for (const f of db.prepare(`SELECT relative_path p, language l FROM brain_file`).all() as Array<{
  p: string
  l: string
}>) {
  storeLanguage.set(f.p, f.l)
}

/** Stored language first (content-aware), router second (for paths the store no longer holds). */
function languageOf(relativePath: string): string {
  return storeLanguage.get(relativePath) ?? detectLanguageFromPath(relativePath) ?? "<unrouted>"
}

const arm1 = new Map<string, Bucket>()

const arm1Kinds = new Map<string, Map<string, Bucket>>()
const bump = (lang: string, kind: string, cls: ReturnType<typeof classify>) => {
  const b = arm1.get(lang) ?? empty()
  const k = arm1Kinds.get(lang) ?? new Map<string, Bucket>()
  const kb = k.get(kind) ?? empty()
  b.edges++
  kb.edges++
  if (cls === "resolved") { b.resolved++; kb.resolved++ }
  else if (cls === "external") { b.external++; kb.external++ }
  else if (cls === "byDesign") { b.byDesign++; kb.byDesign++ }
  else if (cls === "residualPolicy") { b.residualPolicy++; kb.residualPolicy++ }
  else { b.gap++; kb.gap++ }
  arm1.set(lang, b)
  k.set(kind, kb)
  arm1Kinds.set(lang, k)
}

const symRows = db
  .prepare(
    `SELECT r.relationship_type kind, r.target_symbol_id tgt, r.metadata md, f.relative_path path
     FROM brain_relationship r
     JOIN brain_symbol s ON s.id = r.source_symbol_id
     JOIN brain_file f ON f.id = s.file_id`
  )
  .all() as Array<{ kind: string; tgt: string | null; md: string | null; path: string }>
for (const r of symRows) {
  const lang = languageOf(r.path)
  bump(lang, r.kind, classify(r.md, r.tgt != null))
}

const fileRows = db
  .prepare(`SELECT r.id, r.relationship_type kind, r.target_symbol_id tgt, r.metadata md
            FROM brain_relationship r WHERE r.source_symbol_id IS NULL`)
  .all() as Array<{ id: string; kind: string; tgt: string | null; md: string | null }>
let unparsedFileLevel = 0
for (const r of fileRows) {
  const p = pathFromFileLevelId(r.id)
  if (!p) { unparsedFileLevel++; continue }
  const lang = languageOf(p)
  bump(lang, r.kind, classify(r.md, r.tgt != null))
}

// ── ARM 2: the independent form — a nested WITH query, one language at a time ─────────────────────
// Different mechanism on purpose: it does not reuse the map loop, so a bug in the classification
// cannot hide by agreeing with itself. Its predicates come from the CANONICAL taxonomy in SQL form,
// not from a local restatement — see the `classify` doc comment.
const EXTERNAL_SQL = declaredExternalSql("json_extract(r.metadata, '$.bindingPolicy')", "r.metadata")
const BYDESIGN_SQL = byDesignPolicySql("json_extract(r.metadata, '$.bindingPolicy')")
const GAP_SQL = gapSql("json_extract(r.metadata, '$.bindingPolicy')", "r.metadata")
const arm2 = (lang: string): Bucket => {
  const sym = db
    .prepare(
      `SELECT COUNT(*) edges,
        SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) resolved,
        SUM(CASE WHEN r.target_symbol_id IS NULL AND ${EXTERNAL_SQL} THEN 1 ELSE 0 END) external,
        SUM(CASE WHEN r.target_symbol_id IS NULL AND NOT ${EXTERNAL_SQL} AND ${BYDESIGN_SQL} THEN 1 ELSE 0 END) byDesign,
        SUM(CASE WHEN r.target_symbol_id IS NULL AND ${GAP_SQL} THEN 1 ELSE 0 END) gap
       FROM brain_relationship r
       JOIN brain_symbol s ON s.id = r.source_symbol_id
       JOIN brain_file f ON f.id = s.file_id
       WHERE f.language = ?`
    )
    .get(lang) as any
  // file-level population for this language: enumerated in JS from the ids (routing is JS-only)
  const fl = fileRows.filter((r) => {
    const p = pathFromFileLevelId(r.id)
    return p && languageOf(p) === lang
  })
  const b = empty()
  const add = (n: number | null) => (n ?? 0)
  b.edges = add(sym?.edges)
  b.resolved = add(sym?.resolved)
  b.external = add(sym?.external)
  b.byDesign = add(sym?.byDesign)
  b.gap = add(sym?.gap)
  for (const r of fl) {
    b.edges++
    const cls = classify(r.md, r.tgt != null)
    if (cls === "resolved") b.resolved++
    else if (cls === "external") b.external++
    else if (cls === "byDesign") b.byDesign++
    else if (cls === "residualPolicy") b.residualPolicy++
    else b.gap++
  }
  // residualPolicy is DERIVED by subtraction, never by a third negation. A row that is unresolved and
  // neither external nor by-design nor gap-shaped is, by definition, carrying something none of the
  // taxonomy's predicates names — and `NOT A AND NOT B AND NOT C` over nullable predicates is exactly
  // the shape that produced the campaign's GAP-0 defect. Subtraction over a closed partition cannot
  // be defeated by a NULL. (First version used the negation and reported 1,727 residual rows on a
  // store where the truth was 0; the cross-check caught it.)
  const symResidual =
    add(sym?.edges) - add(sym?.resolved) - add(sym?.external) - add(sym?.byDesign) - add(sym?.gap)
  b.residualPolicy += symResidual
  return b
}

// ── store health, stated because a number from an unwell store is not quotable ───────────────────
let unattributed = { rows: 0, note: "", populations: [] as Array<{ id: string; language: string; rows: number }> }
try {
  // The taxonomy's own definition of "belongs to NO language line". Reported SEPARATELY and never
  // folded into a language, because folding it in inflates that language (34,562 rows in the go store).
  const u = db
    .prepare(`SELECT COUNT(*) n FROM brain_relationship r WHERE ${unattributedRowsSql("r.project_id")} AND r.source_symbol_id IS NULL`)
    .get() as any
  // --- THIS COUNT WAS QUOTED AS A LANGUAGE CLAIM AND THE SQL IT COMES FROM MAKES NONE ------------
  //
  // `unattributedRowsSql` is `NOT EXISTS (SELECT 1 FROM brain_symbol _us WHERE _us.id = r.source_symbol_id)`,
  // and for a NULL `source_symbol_id` the subquery matches nothing, so the predicate is TRUE. Conjoined
  // with `r.source_symbol_id IS NULL` the whole thing reduces to `source_symbol_id IS NULL`: it counts
  // EVERY file-level row, and says nothing about whether a language claims it. On the objective-c store
  // that number was "826 unattributed rows — no source symbol AND no language claims them", and all 826
  // were claimed: 807 by the header routing this file got wrong (see `languageOf`), 19 by swift, ruby,
  // c and markdown. The line now enumerates the populations by the SAME `languageOf` the arms use, so
  // the ones no language claims are named by id rather than assumed to be everything.
  const unclaimed = fileRows.filter((r) => {
    const p = pathFromFileLevelId(r.id)
    return p == null || languageOf(p) === "<unrouted>"
  })
  const groups = new Map<string, number>()
  for (const r of unclaimed) {
    const p = pathFromFileLevelId(r.id)
    const l = p == null ? "<unparsed-id>" : languageOf(p)
    groups.set(l, (groups.get(l) ?? 0) + 1)
  }
  unattributed = {
    rows: unclaimed.length,
    note: "file-level rows (source_symbol_id IS NULL) that NO language claims under languageOf: an unparsable id, or a path the store does not hold and the router does not route. Claimed-by-a-language rows are counted in that language.",
    populations: [...groups.entries()].map(([language, rows]) => ({ id: "unclaimed", language, rows })),
  }
} catch (e) {
  unattributed = { rows: -1, note: `could not measure: ${(e as Error).message}`, populations: [] }
}

let storeHealth: Record<string, unknown> = {}
try {
  const st = db
    .prepare(
      `SELECT status, total_files, indexed_files, total_symbols, total_relationships, indexing_errors
       FROM brain_index_status LIMIT 1`
    )
    .get() as any
  const qc = db.prepare("PRAGMA quick_check").get() as any
  storeHealth = {
    status: st?.status ?? "unknown",
    totalFiles: st?.total_files ?? null,
    indexedFiles: st?.indexed_files ?? null,
    totalRelationships: st?.total_relationships ?? null,
    indexingErrors: st?.indexing_errors ?? null,
    quickCheck: Object.values(qc ?? {})[0] ?? "unknown",
  }
} catch (e) {
  storeHealth = { error: (e as Error).message }
}

// ── report ──────────────────────────────────────────────────────────────────────────────────────
const languages = ALL
  ? [...new Set([...arm1.keys(), ...OURS])].sort()
  : wanted.length > 0
    ? wanted
    : [...arm1.keys()].sort()

let contractFailed = false
const out: any[] = []
const pct = (n: number, d: number) => (d > 0 ? ((n / d) * 100).toFixed(1) + "%" : "n/a")

for (const lang of languages) {
  const b = arm1.get(lang) ?? empty()
  const other = arm2(lang)
  const sums = b.resolved + b.external + b.byDesign + b.residualPolicy + b.gap
  const agrees =
    other.edges === b.edges &&
    other.resolved === b.resolved &&
    other.external === b.external &&
    other.byDesign === b.byDesign &&
    other.residualPolicy === b.residualPolicy &&
    other.gap === b.gap
  const contractOk = sums === b.edges
  if (!contractOk || !agrees) contractFailed = true

  const row = {
    language: lang,
    edges: b.edges,
    resolved: b.resolved,
    external: b.external,
    byDesign: b.byDesign,
    residualPolicy: b.residualPolicy,
    gap: b.gap,
    /** the DEFECT column: no policy, no flag, no externalReason — the taxonomy's gapSql population */
    gapUnexplained: b.gap,
    coverage: b.edges - b.external > 0 ? +((b.resolved / (b.edges - b.external)) * 100).toFixed(1) : null,
    contract: contractOk ? "closes" : "FAILS",
    crossCheck: agrees ? "agrees" : "DISAGREES",
    crossCheckOther: agrees ? null : other,
    verdict:
      !contractOk || !agrees
        ? "INVALID"
        : b.gap === 0
          ? "QUOTABLE"
          : "POPULATION-NOT-QUOTABLE",
    quoteBlockingReason: !contractOk
      ? "buckets do not sum to edges"
      : !agrees
        ? "the two attribution arms disagree"
        : b.gap > 0
          ? `${b.gap} rows carry no bindingPolicy, no isExternalTarget and no externalReason (GAP)`
          : null,
  }
  out.push(row)

  if (!JSON_OUT) {
    console.log(`== ${lang}`)
    console.log(
      `  edges ${b.edges} = resolved ${b.resolved} + external ${b.external} + by_design ${b.byDesign}` +
        ` + residual-policy ${b.residualPolicy} + gap ${b.gap}`
    )
    // --- BOTH RATIOS, BECAUSE THE SUBTRACTED ONE FLATTERS (2026-12-13) ----------------------------
    //
    // `resolved / (edges - external)` removes every external row from the denominator. That is a
    // DEFENSIBLE measure on the merits — an external dependency is not the project's to resolve — but it
    // is not the coverage of the lane, and quoting it alone is how "84.4%" and "54%" came to describe the
    // same clojure store. Clojure has 15,329 external rows of 42,727 edges: **36% of the population leaves
    // the denominator before the division.**
    //
    // The RAW ratio is now printed on its own line, first, so a reader cannot see one without the other.
    // Any ledger or page that quotes coverage must say WHICH denominator it is quoting; R4 ("refusals must
    // not inflate coverage") is about the merits of the move, and this is about not letting the move
    // disappear from the arithmetic.
    const rawDen = b.edges
    const netDen = b.edges - b.external
    console.log(
      `  coverage ${pct(b.resolved, rawDen)}  (RAW denominator ${rawDen} = every emitted edge)` +
        `  ·  ${pct(b.resolved, netDen)} net of external (denominator ${netDen}, ${b.external} external set aside)`,
    )
    console.log(`  contract: ${row.contract}   cross-check: ${row.crossCheck}`)
    console.log(`  verdict: ${row.verdict}${row.quoteBlockingReason ? `  (${row.quoteBlockingReason})` : ""}`)
    if (SHOW_KINDS) {
      const kinds = arm1Kinds.get(lang)
      if (kinds) {
        for (const [k, kb] of [...kinds.entries()].sort((a, c) => c[1].edges - a[1].edges)) {
          console.log(
            `    ${k.padEnd(14)} edges ${String(kb.edges).padStart(7)}  resolved ${String(kb.resolved).padStart(7)}` +
              `  by_design ${String(kb.byDesign).padStart(6)}  residual ${String(kb.residualPolicy).padStart(4)}` +
              `  GAP ${String(kb.gap).padStart(6)}`
          )
        }
      }
    }
  }
}

if (JSON_OUT) {
  console.log(
    JSON.stringify(
      {
        db: dbPath,
        store: storeHealth,
        unparsedFileLevelRows: unparsedFileLevel,
        unattributed,
        languages: out,
        contractFailed,
      },
      null,
      2
    )
  )
} else {
  console.log("")
  console.log(`store: ${JSON.stringify(storeHealth)}`)
  console.log(`file-level rows that could not be parsed: ${unparsedFileLevel} of ${fileRows.length}`)
  console.log(`unattributed (no source symbol, no language claims them): ${unattributed.rows}`)
  console.log(contractFailed ? "CONTRACT FAILED — no number above is quotable" : "CONTRACT CLOSES — buckets sum, both arms agree")
}
db.close()
process.exit(contractFailed ? 1 : 0)
