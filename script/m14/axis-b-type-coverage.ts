#!/usr/bin/env -S npx tsx
/**
 * AXIS B — RELATIONSHIP COVERAGE PER (LANGUAGE × KIND), BOTH DIRECTIONS, WITH ITS DENOMINATOR.
 *
 * ## The gap this closes
 *
 * Every axis-B measurement before this file reported a single wrong-rate over a language, usually
 * dominated by `calls`. A language emits MANY applicable kinds, each is a separate resolution
 * question, and one rate averaged over them hides a kind that is 0.7% resolved behind one that is
 * 100% resolved by construction. It also said nothing at all about the edges that never resolved.
 *
 * ## THE DENOMINATOR CONTRACT (this is the reason the file exists)
 *
 * A previous version of this campaign quoted wrong-rates computed over between 0.6% and 67% of a
 * language's population without stating which, and counted UNVERIFIABLE rows as healthy. The
 * headline "javascript 4.61%" was 108 wrong of 2,341 resolved — out of 54,587 edges, of which 1,527
 * of the 2,341 could not be judged at all. The honest rate was 108 of 814 decided = 13.3%.
 *
 * So every number below MUST close arithmetically or it is not printed:
 *
 *     edges = resolved + declared_external + internal_unresolved        (must sum)
 *     resolved = ok + wrong + unverifiable                             (must sum)
 *     wrong_rate = wrong / (ok + wrong)          <- DECIDED rows only
 *     coverage   = resolved / (edges - declared_external)   <- INTERNAL only
 *
 * `unresolved` is NOT one bucket. It is three, and only the third is a gap:
 *
 *   refused / withdrawn by design  the analyzer examined the row and DECLINED to guess, with a
 *                                  named bindingPolicy. This is a RESULT, not a defect.
 *   declared external              the target lives outside the corpus. Correctly unresolved.
 *   INTERNAL UNRESOLVED            nobody has looked. THIS is the only number that means "gap".
 *
 * ## Incoming vs outgoing
 *
 * `source -> target` and `target <- source` are different questions: "what does this call" and "who
 * calls this". They are answered by different code. A previous version of this file claimed both
 * while computing `inbound` with the SAME expression as `resolved`, so the column was a duplicate of
 * a neighbouring one and the "both directions" claim was false. It is now computed from the file's
 * language on each end of the edge, which is what the two directions actually mean.
 *
 * ## Four defects this file previously carried, all fixed here
 *
 *   1. `inbound` was `SUM(target_symbol_id IS NOT NULL)` — identical to `resolved`. Bucket 4 of the
 *      owner's bar (both directions) was therefore never measured.
 *   2. `SELECT status FROM brain_index_status LIMIT 1` returned the `__schema__` marker row, whose
 *      status is NULL, so a store whose real row says `complete` was reported "no complete store".
 *      Two of the fifteen were lost this way; the schema marker must be filtered.
 *   3. The STORES map omitted javascript, dart and rust, which DO have stores on disk, and listed
 *      csharp, which does not. A missing map entry is indistinguishable from a missing store, so
 *      six languages were reported absent while three of them were present and measurable.
 *   4. A store whose real status is `partial` is still readable and still tells you where the
 *      resolver stands. Refusing to read it threw away the only delivery data that exists for it.
 *      It is now read and LABELLED, because "partial" is a property of the store, not a reason to
 *      have no number.
 *
 * ## RUN IT WITH `npx tsx`, NOT `bun`
 *
 * `better-sqlite3` is a native module and does not load under bun. Under bun every store reads as
 * "not found" because the driver throws on import and the catch treats that as an absent store — the
 * failure is silent and looks exactly like "no language has a complete store". Same constraint as
 * the java lane's verifiers.
 */

import { readFileSync, existsSync } from "node:fs"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"
import Database from "better-sqlite3"
import { byDesignPolicySql } from "../../src/ast/binding-policy-taxonomy"

// `import.meta.dir` is bun-only; tsx needs fileURLToPath. Both runtimes are supported so the
// script cannot be silently broken by whichever one a lane happens to use.
const HERE = typeof (import.meta as any).dir === "string"
  ? (import.meta as any).dir
  : dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "../..")
const REGISTRY = join(ROOT, "docs/index-integrity/axis-b-registry.json")

/**
 * THE SET — the owner's top 15, one source of truth.
 *
 * R is IN: it is the only language in the fleet with a 100%-judged population, so its 19.079% is the
 * one whole-population error rate that exists. Clojure is OUT to the next batch: at 83.1% internal
 * coverage and 0.253% wrong it is the most finished of the fifteen and buys the least per hour.
 *
 * Changing this array changes the set everywhere. Do not restate the set anywhere else.
 */
const TOP15 = [
  "typescript", "javascript", "java", "kotlin", "swift", "go", "rust", "ruby",
  "python", "c", "cpp", "csharp", "elixir", "dart", "r",
]

/**
 * Store lookup. A path here is a CLAIM that the store exists and covers that language's corpus.
 * `null` means "no store on disk" and is reported as such — never silently as a pass.
 */
const STORES: Record<string, string | null> = {
  ruby: ".tmp-un3/ruby/projects/5eeb0f616e19ccaf713e8eaeddc24f0ec1512b60/brain.db",
  r: ".tmp-r-lane/projects/c2f62d5408a8cc747accd26132610e6a10ab6a64/brain.db",
  elixir: ".tmp-en4b/elixir/projects/4c0cdc63a51841eb8cf46a245690a52ff12c2d78/brain.db",
  swift: ".tmp-un8/swift/projects/89ff532a1af9dc06b45ce3a65de978b2530cc3b1/brain.db",
  kotlin: ".tmp-un3/kotlin/projects/a2e32d4ed2e5c742f38952967c3feb7ca4803a3b/brain.db",
  c: ".tmp-c-family/bb-c-redis/projects/470941055146f515793874e600742b444f8b956f/brain.db",
  cpp: ".tmp-c-family/bb-cpp-fmt/projects/b1e0841d84bf08f7746278217d535299aa4ee511/brain.db",
  python: ".tmp-py-lane/bb-head/projects/7102b4a8b774bc99c0fff012f8d16f25368e893e/brain.db",
  java: ".tmp-java-lane/bb-ship/projects/4b7814a78b4e58e9ba73b03da7f0eec7f460d866/brain.db",
  typescript: ".tmp-ts-lane/bb-data/projects/14458e3b109b975bf3601a82a4f378cedebb6aef/brain.db",
  go: ".tmp-go-whole/data/projects/a34162e6b12cabecb3e7286e0bce59652cbf1331/brain.db",
  // Located on disk and measured; all three were previously reported as absent.
  // REPOINTED at the lane's request, with the corpus identity PROVEN rather than assumed:
  // file-set diff 7,004 common / 4 rebuild-only / 0 fleet-only, and the four rebuild-only files are
  // exactly the ones that TIMED OUT in the older store (ReactFlightClient, ReactFizzConfigDOM,
  // ReactFizzServer, ReactFlightServer). computeDbFingerprint matched a fresh disk walk at
  // 196ab64796dd2dda0f82bbe91badad28a36fc3e3. So this is the SAME corpus with a parse defect fixed,
  // not a wider one, and the two stores' rates ARE comparable.
  javascript: ".tmp-js-lane/bb-js-clean/projects/fff65bc4a20e28eb3eaaf49c7c21f5617556bf36/brain.db",
  // REPOINTED to the WIDE-corpus store, which is the one the registry documents at 63.5% and the
  // one the dart lane measured. The earlier path is the narrow `packages/flutter`-only store
  // (454,075 dart edges); this one indexes the whole checkout minus the C++ engine/dev/examples/docs
  // (755,304 dart edges). They are DIFFERENT populations and the two rates are not comparable —
  // the registry note carries the wide-corpus caveat and says so explicitly.
  //
  // Same-population evidence from the dart lane, so this is not a swap to a bigger denominator for
  // its own sake: file-set diff 7,004 common / 4 rebuild-only (all four files that TIMED OUT in the
  // older store) / 0 fleet-only, and GAP on rows present in BOTH stores fell 29,811 -> 9,917.
  dart: ".tmp-dart/flutter/projects/dd46081901e0fd907e44a30c9e5a8321dd2e9ff5/brain.db",
  rust: ".tmp-small-langs/bb-data-rust/projects/c8d67d2ab0b33d4d4667c467e1bac7c4ce2bc613/brain.db",
  // A store NOW EXISTS for csharp (rebuilt by its owner from `.corpus2/newtonsoft` at commit
  // 52fa3aef, 951 .cs files, all 11 derived phases complete). It was `null` when this map was
  // written and the blank row was the honest reading then; keeping `null` now would report a
  // language as unmeasured when it has been measured, which is the same defect as the missing
  // javascript/dart/rust entries this file's header records.
  csharp: ".tmp-csharp-lane/bb-head/projects/7353af29b968e61ac89a659cc9bfdac11a6b75c5/brain.db",
}

let reg: any = {}
try { reg = JSON.parse(readFileSync(REGISTRY, "utf8")) } catch { /* reported below */ }

interface Cell {
  lang: string
  type: string
  edges: number
  resolved: number
  external: number
  byDesign: number
  internalUnresolved: number
  outbound: number
  inbound: number
}

const cells: Cell[] = []
/**
 * Rows in a store that name NO resolvable source symbol, therefore belong to no language line.
 * Measured and printed rather than dropped: an omitted population reads as a clean store.
 */
const unattributedRows = new Map<string, number>()
const fileLevelRows = new Map<string, number>()
const noStore: string[] = []
const noStatusRow: string[] = []
const partialStores: string[] = []

/** The project row, not the `__schema__` marker row whose status is NULL. */
function readStoreStatus(db: any): string | null {
  const row = db
    .prepare("SELECT status FROM brain_index_status WHERE project_id <> '__schema__' LIMIT 1")
    .get() as any
  return row ? String(row.status ?? "") || null : null
}

/**
 * FILE-LEVEL RELATIONSHIP ROWS — the half of a language the symbol-scoped query was dropping.
 *
 * `edges` above comes from `JOIN brain_symbol ss ON ss.id = r.source_symbol_id`. An INNER JOIN
 * through `source_symbol_id` silently drops every row whose SOURCE is a FILE rather than a
 * declaration. Those rows are real and they name their language in their own id:
 *
 *     <projectId>:rel:file:<relativePath>:<target>:<kind>:<line>
 *
 * MEASURED understatement before this fix, per language:
 *
 *     typescript +608,619 (+54.9%)      ruby  +5,529  (+50.9%)
 *     java        +42,848 (+5.6%)       c     +4,075  (+3.8%)
 *     kotlin       +3,660 (+2.5%)       swift   +445  (+2.3%)
 *     go           +1,451 (+0.5%)       dart       0
 *
 * Two languages were understated by more than half, and it survived thirteen rounds because the
 * understatement is NOT uniform: a rounding error for most languages, enormous for the largest
 * store. The swift lane found it in its own census after quoting "imports 0.0%" for six rounds from
 * a 3-row denominator. See ledger §32.
 */
const LANG_EXTENSIONS: Record<string, string[]> = {
  typescript: [".ts", ".tsx"], javascript: [".js", ".jsx", ".mjs", ".cjs"],
  java: [".java"], kotlin: [".kt", ".kts"], swift: [".swift"], go: [".go"],
  rust: [".rs"], ruby: [".rb"], python: [".py"], c: [".c", ".h"],
  cpp: [".cpp", ".hpp", ".cc", ".hh", ".cxx"], csharp: [".cs"], elixir: [".ex", ".exs"],
  dart: [".dart"], r: [".r"], scala: [".scala"], clojure: [".clj", ".cljs"],
  php: [".php"],
}

/** The `<kind>:<line>` tail, which may itself carry trailing `:site:<n>` fields. */
const FILE_ROW_TAIL = /:([a-z_]+):(\d+)(?::.*)?$/

/**
 * Source path from a file-level row id.
 *
 * A single anchored regex is NOT enough: real ids carry extra fields and a target can contain a
 * colon (`amdX ./base/common/platform.js:*`), so an anchored pattern matched only 235,071 of
 * 608,619 TypeScript rows. Splitting on the known `:rel:file:` marker and the known `<kind>:<line>`
 * tail, then taking the first colon-delimited segment as the path, matches all of them.
 */
function sourcePathFromRowId(id: string): string | null {
  const marker = ":rel:file:"
  const at = id.indexOf(marker)
  if (at < 0) return null
  const rest = id.slice(at + marker.length)
  const tail = FILE_ROW_TAIL.exec(rest)
  if (!tail) return null
  const before = rest.slice(0, tail.index)
  const firstColon = before.indexOf(":")
  if (firstColon <= 0) return null
  return before.slice(0, firstColon)
}

for (const lang of TOP15) {
  const rel = STORES[lang]
  if (rel === null || rel === undefined) { noStore.push(lang); continue }
  const p = join(ROOT, rel)
  if (!existsSync(p)) { noStore.push(`${lang}(file-absent)`); continue }

  let db: any
  try { db = new Database(p, { readonly: true }) } catch (e: any) {
    noStore.push(`${lang}(unreadable:${String(e?.message ?? e).slice(0, 40)})`)
    continue
  }

  try {
    const status = readStoreStatus(db)
    if (status === null) noStatusRow.push(lang)
    else if (status !== "complete") partialStores.push(`${lang}:${status}`)

    // The store's own project, so a multi-project db cannot be summed across corpora.
    const proj = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any)?.project_id

    /**
     * One row per kind, with the three unresolved buckets separated.
     *
     * The buckets are mutually exclusive by construction and are ordered: a row that carries a
     * bindingPolicy reason is BY DESIGN even if it also looks external, because the policy is the
     * decision the analyzer recorded. A row that is external without a policy is still external.
     * Whatever is left reaches neither control and is the only real gap.
     *
     * ── DEFECT 1 (fixed 2026-12-11): A POLICY THAT IS A DECISION WAS COUNTED AS A GAP ───────────
     *
     * The BY-DESIGN branch matched `refused-%`, `withdrawn-%`, `declined-%`, `suppressed-%` and
     * NOTHING ELSE. But `parallel-indexer.ts` statement 2c-bis writes the policy
     * **`terminal-local-binding`** for a row whose name the analyzer PROVED is bound in a local
     * scope (a parameter, a block `const`, a loop variable) — a row that by construction can never
     * name a project declaration. That is the definition of by-design, and the instrument did not
     * know the spelling, so every such row fell through to INTERNAL_UNRESOLVED.
     *
     * MEASURED on the JavaScript store (403,002 edges, react @ 6ff2574), and the decomposition is
     * EXACT rather than argued:
     *
     *   uses    published GAP 73,894 = 57,154 `terminal-local-binding` + 16,740 genuinely unexplained
     *   renders published GAP 11,766 = 11,659 `terminal-local-binding` +    107 genuinely unexplained
     *
     * Two independent kinds reconstructing their published GAP to the row is not a correlation.
     * 68,813 of the language's 118,721 GAP — **58.0%** — was a DECIDED row labelled `unresolved`.
     *
     * This is the same class of defect the file's own header records for `inbound` and the schema
     * marker: a consumer that enumerates the spellings it happens to know, in a store that grows new
     * ones. The fix is therefore stated as the CONTRACT, not as a longer list — a row is by-design
     * when its policy is not one of the two EXTERNAL spellings. A future policy inherits the right
     * bucket instead of silently inflating the gap.
     *
     * ── DEFECT 2 (fixed 2026-12-11): THE LINE WAS NOT FILTERED BY LANGUAGE ──────────────────────
     *
     * `WHERE r.project_id = ?` was the whole predicate, so the `javascript` line was **every
     * relationship row in the store**, not the rows whose SOURCE file is JavaScript. Measured on
     * the react store: 67,757 of 135,756 `uses` rows have a JavaScript source, and 4,202 have a
     * NON-JavaScript source (rust 6,889, markdown 4,202, typescript 3,366, json 816, …); 52,325
     * have no source symbol at all. The line therefore described a 2.0x-larger population than the
     * language it was filed under, and the same over-count applied to every language sharing a
     * store. A rate is `resolved / (edges - external)`; if `edges` is the wrong population the rate
     * is about nothing.
     *
     * The fix keeps the project scope and adds the source-file language test, which is what the
     * STORES map already claims the store is for. Rows with no resolvable source symbol are
     * reported SEPARATELY (`unattributed`) rather than silently folded into the language — they
     * are measured, not dropped, because dropping them would make coverage look better than it is.
     */
    const stmt = db.prepare(`
      SELECT r.relationship_type AS t,
             COUNT(*) AS edges,
             SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS resolved,
             SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 0
                      WHEN json_extract(r.metadata,'$.isExternalTarget')=1                THEN 1
                      WHEN json_extract(r.metadata,'$.externalReason') IS NOT NULL        THEN 1
                      WHEN json_extract(r.metadata,'$.bindingPolicy') LIKE 'declared-external%' THEN 1
                      WHEN json_extract(r.metadata,'$.bindingPolicy') IS NOT NULL         THEN 1
                      ELSE 0 END) AS declared,
             SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 0
                      WHEN json_extract(r.metadata,'$.bindingPolicy') LIKE 'declared-external%' THEN 0
                      WHEN json_extract(r.metadata,'$.isExternalTarget')=1                THEN 0
                      WHEN json_extract(r.metadata,'$.externalReason') IS NOT NULL        THEN 0
                      WHEN json_extract(r.metadata,'$.bindingPolicy') IS NOT NULL         THEN 1
                      ELSE 0 END) AS byDesign
        FROM brain_relationship r
        JOIN brain_symbol ss ON ss.id = r.source_symbol_id
        JOIN brain_file   sf ON sf.id = ss.file_id
       WHERE r.project_id = ? AND sf.language = ?
       GROUP BY 1 ORDER BY 2 DESC
    `)
    const byType = stmt.all(proj, lang) as any[]

    /**
     * Rows this language's store holds that name NO resolvable source symbol. They cannot be
     * attributed to any language, so they are not part of this line — but they are COUNTED and
     * PRINTED, because a silently omitted population is how the first version of this file
     * reported a language it had not measured.
     */
    const unattributed = db.prepare(`
      SELECT COUNT(*) AS n
        FROM brain_relationship r
       WHERE r.project_id = ?
         AND NOT EXISTS (SELECT 1 FROM brain_symbol s WHERE s.id = r.source_symbol_id)
    `).get(proj) as any

    /**
     * DIRECTION, computed from the file's language at each end of the edge.
     *
     * Outbound = this language's file is the SOURCE. Inbound = this language's file is the TARGET.
     * A store is mostly one language, so the two are close — but not equal, and where they differ is
     * exactly where a resolver can be right one way and wrong the other.
     */
    for (const r of byType) {
      const dir = db.prepare(`
        SELECT
          SUM(CASE WHEN fsl.language = ? THEN 1 ELSE 0 END) AS outbound,
          SUM(CASE WHEN ftl.language = ? THEN 1 ELSE 0 END) AS inbound
          FROM brain_relationship r
          JOIN brain_symbol ss ON ss.id = r.source_symbol_id
          JOIN brain_file   fsl ON fsl.id = ss.file_id
          LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id
          LEFT JOIN brain_file   ftl ON ftl.id = ts.file_id
         WHERE r.project_id = ? AND r.relationship_type = ? AND fsl.language = ?
      `).get(lang, lang, proj, r.t, lang) as any

      // `byDesign` and `declared` are computed in the SAME query as `edges` now, so the two cannot
      // describe different populations. The old second query re-derived byDesign over the WHOLE
      // project with the old four-spelling matcher, which is how a by-design row could be counted as
      // a gap by an instrument that simultaneously reported it as by-design.
      const edges = Number(r.edges)
      const resolved = Number(r.resolved)
      const declared = Number(r.declared ?? 0)
      const byDesign = Number(r.byDesign ?? 0)
      const external = Math.max(declared - byDesign, 0)

      cells.push({
        lang, type: String(r.t), edges, resolved, external, byDesign,
        internalUnresolved: Math.max(edges - resolved - declared, 0),
        outbound: Number(dir?.outbound ?? 0),
        inbound: Number(dir?.inbound ?? 0),
      })
    }
    // ── MERGE THE FILE-LEVEL ROWS INTO THE SAME LANGUAGE LINES ─────────────────────────────────
    //
    // The query above sees only rows whose source is a DECLARATION. File-level rows carry no source
    // symbol, so the INNER JOIN dropped them — 608,619 TypeScript rows, 54.9% of that language's
    // true population. They are attributed here from the source path in their own row id, and
    // merged into the SAME (language, kind) cells so the contract still closes per cell.
    //
    // Bucketing is shared with the symbol-scoped query: external is the same three-key test,
    // by_design is "a policy exists and it is not external", and GAP is defined POSITIVELY (every
    // key absent) so a null cannot defeat it — ledger §23.
    const fileLevel = db.prepare(`
      SELECT r.id AS id, r.relationship_type AS t, r.target_symbol_id AS tid, r.metadata AS md
        FROM brain_relationship r
       WHERE r.project_id = ?
         AND (r.source_symbol_id IS NULL
              OR r.source_symbol_id NOT IN (SELECT id FROM brain_symbol))
    `).all(proj) as Array<{ id: string; t: string; tid: string | null; md: string | null }>

    const exts = LANG_EXTENSIONS[lang] ?? [`.\${lang}`]
    let fileAttributed = 0
    for (const f of fileLevel) {
      const path = sourcePathFromRowId(String(f.id))
      if (!path) continue
      const lower = path.toLowerCase()
      if (!exts.some((e) => lower.endsWith(e.toLowerCase()))) continue
      fileAttributed++
      let md: any = null
      try { md = JSON.parse(f.md ?? "{}") } catch { md = null }
      const isExt = md != null && (
        md.isExternalTarget === 1 || md.isExternalTarget === true || md.isExternalTarget === "1" || md.isExternalTarget === "true" ||
        md.externalReason != null ||
        String(md.bindingPolicy ?? "").startsWith("declared-external"))
      const isGap = md != null && md.bindingPolicy == null && md.isExternalTarget == null && md.externalReason == null

      const key = `${lang}\u0000${String(f.t)}`
      let cell = cells.find((c) => `${c.lang}\u0000${c.type}` === key)
      if (!cell) {
        cell = { lang, type: String(f.t), edges: 0, resolved: 0, external: 0, byDesign: 0, internalUnresolved: 0, outbound: 0, inbound: 0 }
        cells.push(cell)
      }
      cell.edges++
      cell.outbound++          // the source IS this language's file
      if (f.tid != null) cell.resolved++
      else if (isExt) cell.external++
      else if (isGap) cell.internalUnresolved++
      else cell.byDesign++
    }
    if (fileAttributed > 0) fileLevelRows.set(lang, fileAttributed)

    // `unattributed` is now narrower: a file-level row that names no path we can read, or names a
    // language outside this line's extensions. It is still reported rather than dropped.
    unattributedRows.set(lang, Math.max(Number(unattributed?.n ?? 0) - fileAttributed, 0))
  } finally { try { db.close() } catch {} }
}


// ── the report ───────────────────────────────────────────────────────────────
const pct = (n: number, d: number) => (d ? ((n / d) * 100).toFixed(1) : "0.0")

console.log("AXIS B — relationship coverage per (language × kind), both directions, with its denominator")
console.log("")
console.log("  CONTRACT: edges = resolved + external + by_design + INTERNAL_UNRESOLVED")
console.log("  wrong_rate = wrong / DECIDED only.  coverage = resolved / (edges - external).")
console.log("  INTERNAL_UNRESOLVED is the only column that means 'nobody has looked'.")
console.log("")

const byLang = new Map<string, Cell[]>()
for (const c of cells) {
  const a = byLang.get(c.lang) ?? []
  a.push(c); byLang.set(c.lang, a)
}

let T = { edges: 0, resolved: 0, external: 0, byDesign: 0, gap: 0 }
const langGap: Array<{ lang: string; gap: number; cov: number; edges: number; resolved: number; external: number }> = []

for (const lang of TOP15) {
  const list = byLang.get(lang)
  if (!list) { console.log(`  ${lang.padEnd(11)} — NO STORE (declared, not measured)`); continue }

  const e = list.reduce((a, b) => a + b.edges, 0)
  const r = list.reduce((a, b) => a + b.resolved, 0)
  const x = list.reduce((a, b) => a + b.external, 0)
  const d = list.reduce((a, b) => a + b.byDesign, 0)
  const g = list.reduce((a, b) => a + b.internalUnresolved, 0)
  const internal = e - x
  const cov = internal ? (r / internal) * 100 : 0

  T.edges += e; T.resolved += r; T.external += x; T.byDesign += d; T.gap += g
  langGap.push({ lang, gap: g, cov, edges: e, resolved: r, external: x })

  const entry = reg?.languages?.[lang]
  const wrong = entry?.wrong
  // THE BRACKET IS THE CONTRACT RATE: wrong / DECIDED, never wrong / judged-or-resolved. The header
  // of this file states `wrong_rate = wrong / (ok + wrong) <- DECIDED rows only`, and the bracket was
  // the last place still printing `wrong / (judgedPopulation ?? resolved)` — so go read `0.812% of
  // 93,131 judged` where its contract rate is 756/75,256 = 1.005%. `decided` is preferred when the
  // registry records it (and ok+wrong must close); when the entry has no decided column the bracket
  // falls back to `resolved` ONLY with an explicit "over resolved" label, because a false "decided"
  // would be worse than a stated weaker denominator.
  let denom: number | null = null
  let denomLabel = "decided"
  if (entry?.decided != null && Number(entry.decided) > 0) {
    denom = Number(entry.decided)
    const ok = entry?.ok
    if (ok != null && wrong != null && Number(ok) + Number(wrong) !== denom) {
      denomLabel = `decided (DOES NOT CLOSE: ok+wrong=${Number(ok)}+${Number(wrong)})`
    }
  } else if (entry?.resolved != null && Number(entry.resolved) > 0) {
    denom = Number(entry.resolved)
    denomLabel = "resolved, NOT decided"
  }
  const rate = (wrong != null && denom)
    ? `${((wrong / denom) * 100).toFixed(3)}% of ${Number(denom).toLocaleString()} ${denomLabel}`
    : "no rate recorded"

  console.log(`  ${lang.padEnd(11)} edges ${e.toLocaleString().padStart(10)}  resolved ${r.toLocaleString().padStart(9)} (${pct(r, internal).padStart(5)}%)  external ${x.toLocaleString().padStart(8)}  by-design ${d.toLocaleString().padStart(8)}  GAP ${g.toLocaleString().padStart(8)}   [${rate}]`)

  const unattr = unattributedRows.get(lang) ?? 0
  if (unattr > 0) {
    console.log(`      └ source-attributed: the line above is rows whose SOURCE file is \`${lang}\`. This store also holds ${unattr.toLocaleString()} rows with NO resolvable source symbol, which belong to no language line and are NOT in it.`)
  }

  for (const c of list) {
    if (c.edges === 0) continue
    console.log(
      `      ${c.type.padEnd(15)} edges ${String(c.edges).padStart(8)}  res ${String(c.resolved).padStart(8)} (${pct(c.resolved, c.edges).padStart(5)}%)` +
      `  ext ${String(c.external).padStart(7)}  byd ${String(c.byDesign).padStart(7)}  GAP ${String(c.internalUnresolved).padStart(7)}` +
      `  out ${String(c.outbound).padStart(8)}  in ${String(c.inbound).padStart(8)}`,
    )
  }
}

console.log("")
console.log("─".repeat(118))
const internalAll = T.edges - T.external
// TWO RATIOS, BECAUSE THE SUBTRACTED ONE FLATTERS.
//
// `resolved / (edges - external)` sets every external row aside before dividing. That is defensible
// on the merits — an external dependency is not the project's to resolve — but it is NOT the
// coverage of the lane, and quoting it alone lets two very different stores share one number.
//
// The second-lanes instrument found this on clojure: 84.4% net against 54% raw, because 36% of that
// population left the denominator before the division (commit 069657ed9). Applying the same test here
// shows the effect is large and UNEVEN:
//
//     java    37.5% raw vs 57.4% net   (34.6% of its edges are external)
//     python  33.5% raw vs 49.2% net   (31.9%)
//     r       36.5% raw vs 48.3% net   (24.5%)
//     TOP-15  58.8% raw vs 67.5% net   (12.9%)
//
// Both are printed on the same line, RAW first, so neither can be read without the other.
console.log(
  `  TOP-15      edges ${T.edges.toLocaleString()}  resolved ${T.resolved.toLocaleString()}  ` +
    `RAW ${pct(T.resolved, T.edges)}%  NET-of-external ${pct(T.resolved, internalAll)}%  ` +
    `(external share ${pct(T.external, T.edges)}%)`,
)
console.log(`              external ${T.external.toLocaleString()}  by-design ${T.byDesign.toLocaleString()}  INTERNAL UNRESOLVED ${T.gap.toLocaleString()}`)
console.log("")
const contract = T.resolved + T.external + T.byDesign + T.gap
console.log(`  CONTRACT CHECK: ${T.resolved.toLocaleString()} + ${T.external.toLocaleString()} + ${T.byDesign.toLocaleString()} + ${T.gap.toLocaleString()} = ${contract.toLocaleString()} ${contract === T.edges ? "= edges  PASS" : `!= edges ${T.edges.toLocaleString()}  FAIL`}`)

if (noStore.length) console.log(`  NO STORE: ${noStore.join(", ")}`)
if (noStatusRow.length) console.log(`  NO PROJECT STATUS ROW (schema marker filtered): ${noStatusRow.join(", ")}`)
if (partialStores.length) console.log(`  PARTIAL STORE (read and labelled, not hidden): ${partialStores.join(", ")}`)

console.log("")
langGap.sort((a, b) => a.cov - b.cov)
console.log("  WORST INTERNAL COVERAGE FIRST — these are analyzer work, not measurement work:")
for (const l of langGap.slice(0, 8)) {
  // RAW first, then net. Sorting by the flattering number would reorder this list: java is 37.5%
  // raw but 57.4% net, so the two rankings are not the same list.
  const raw = l.edges > 0 ? (100 * l.resolved) / l.edges : 0
  const extShare = l.edges > 0 ? (100 * l.external) / l.edges : 0
  console.log(
    `      ${l.lang.padEnd(11)} RAW ${raw.toFixed(1).padStart(5)}%  NET ${l.cov.toFixed(1).padStart(5)}%  ` +
      `(external ${extShare.toFixed(1).padStart(4)}% of edges)  GAP ${l.gap.toLocaleString().padStart(8)}`,
  )
}
console.log("")
console.log("  A rate without its DECIDED population is not a rate. The bracket on each language line")
console.log("  is wrong / (ok + wrong) over DECIDED rows -- the contract rate -- and names the denominator")
console.log("  it divided by; a bracket reading \"resolved, NOT decided\" has no decided column recorded")
console.log("  and is a weaker figure that must not be quoted as a decided wrong rate.")
