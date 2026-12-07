/**
 * SMALL-LANGUAGES LANE (lua, rust, scala, r) — THE CLAIM CENSUS, MEASURED.
 *
 * ## The one question this answers
 *
 * For each of this lane's four languages: of the edges the analyzer emits, how many carry an
 * external claim **the STORE can see**, how many of those are **unrefutable** (no project symbol
 * bears the target's name), and how many the store cannot see at all?
 *
 * ## Why "the STORE can see" is a separate number from "the GATE can see"
 *
 * There are TWO external-claim key spaces in this project and they are not interchangeable:
 *
 *   * `metadata.isExternal` — listed in `script/m14/incoming-rule.ts` `EXTERNAL_KEYS`, so the
 *     incoming GATE reads it and classifies the row `externalVerified`;
 *   * `metadata.isExternalTarget` / `metadata.languageNamespace` — what `brain_relationship`'s
 *     generated `target_basis` column and the shared promotion at `parallel-indexer.ts` statement
 *     2c test, i.e. what the STORE can see.
 *
 * A row proven on a key the gate reads but the store does not is reported by the store as a
 * resolution failure while the analyzer has already proven where the name comes from.
 *
 * ## What each language was found to carry (measured on the live store's own corpus)
 *
 *   * **lua** published its whole standard-library proof on `metadata.external` — a THIRD spelling
 *     in neither key space. The gate read it; the store did not. Closed here.
 *   * **r** published no base-package claim at all, so every `paste`/`as.character`/`tryCatch` row
 *     read `unresolved` although the project declares none of them. Closed here.
 *   * **rust** and **scala** ALREADY published `languageNamespace` (the prelude and platform-type
 *     claims), so they needed no key fix — their residuals are genuine method-call leaves.
 *
 * ## READ-ONLY
 *
 * This parses files and counts. It writes no store, reindexes nothing, and touches no database
 * file. `--json` emits the same numbers as JSON for a ledger.
 *
 * Usage: npx tsx src/ast/small-langs-claim-census.ts [--json]
 */
import { readFileSync, existsSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { RealLuaAnalyzer } from "./real-lua-analyzer.js"
import { RealRustAnalyzer } from "./real-rust-analyzer.js"
import { RealScalaAnalyzer } from "./real-scala-analyzer.js"
import { RealRAnalyzer } from "./real-r-analyzer.js"
import { getParser } from "./engine.js"

const ROOT = new URL("../../", import.meta.url).pathname
const JSON_MODE = process.argv.includes("--json")

/** The store the lane measures against. Read-only, always. */
const DEFAULT_DB =
  "<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db"

type ParserLang = Parameters<typeof getParser>[0]

interface LangSpec {
  file: string
  make: () => any
  parser: ParserLang
}

const LANGS: Record<string, LangSpec> = {
  lua: { file: "real-lua-analyzer.ts", make: () => new RealLuaAnalyzer(), parser: "lua" },
  rust: { file: "real-rust-analyzer.ts", make: () => new RealRustAnalyzer(), parser: "rust" },
  scala: { file: "real-scala-analyzer.ts", make: () => new RealScalaAnalyzer(), parser: "scala" },
  r: { file: "real-r-analyzer.ts", make: () => new RealRAnalyzer(), parser: "r" },
}

interface Totals {
  files: number
  parsed: number
  edges: number
  /** edges carrying a claim the STORE's `target_basis` column can resolve */
  storeVisible: number
  /** of those, how many name a target the project does NOT declare (so the claim is unrefutable) */
  unrefutable: number
  /** of those, how many name a target the project DOES declare (the claim must be strict-absent) */
  declarable: number
  /** edges proven only on a key the store cannot see (the defect class) */
  storeInvisibleProof: number
  /** edges carrying no claim at all — the honest residual */
  unclaimed: number
  /** target -> edge count, for the unrefutable claims */
  byTarget: Record<string, number>
}

function storeQuery(sql: string): string {
  const db = process.env.BB_STORE ?? DEFAULT_DB
  if (!existsSync(db)) return ""
  try {
    return execFileSync("sqlite3", [`file:${db}?mode=ro`, sql], {
      encoding: "utf8",
      maxBuffer: 1 << 28,
      stdio: ["ignore", "pipe", "ignore"],
    })
  } catch {
    return ""
  }
}

/** The project's own declaration set, read from the store read-only. */
const decl = new Set(
  storeQuery("select distinct name from brain_symbol").split("\n").map((s) => s.trim()).filter(Boolean),
)

/** The store's own corpus for one language, from `brain_file`. */
function corpusFiles(lang: string): string[] {
  return storeQuery(`select relative_path from brain_file where language='${lang}' order by 1`)
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean)
}

const totals: Record<string, Totals> = {}

for (const lang of Object.keys(LANGS)) {
  const spec = LANGS[lang]
  const t: Totals = {
    files: 0, parsed: 0, edges: 0, storeVisible: 0, unrefutable: 0,
    declarable: 0, storeInvisibleProof: 0, unclaimed: 0, byTarget: {},
  }
  const files = corpusFiles(lang)
  if (files.length > 0) {
    const parser: any = await getParser(spec.parser)
    const analyzer = spec.make()
    for (const relPath of files) {
      const abs = `${ROOT}${relPath}`
      if (!existsSync(abs)) continue
      t.files++
      let src: string
      try {
        src = readFileSync(abs, "utf8")
      } catch {
        continue
      }
      const tree = parser.parse(src)
      if (!tree?.rootNode) continue
      t.parsed++
      const result: any = await analyzer.analyze(tree.rootNode, src, abs, { projectRoot: ROOT })
      for (const rel of result.relationships ?? []) {
        t.edges++
        const md = (rel.metadata ?? {}) as Record<string, any>
        const target = String(rel.target ?? "")
        // THE STORE'S OWN PREDICATE, spelled once. `target_basis` tests `isExternalTarget`; the
        // shared promotion (parallel-indexer 2c) additionally promotes `isExternal` and
        // `languageNamespace`, so those are store-visible AROUND that statement. `external` alone
        // is NOT: no consumer in src/ reads that path.
        const storeVisible =
          md.isExternalTarget === true || md.isExternal === true || md.languageNamespace !== undefined
        if (storeVisible) {
          t.storeVisible++
          if (decl.has(target)) t.declarable++
          else {
            t.unrefutable++
            t.byTarget[target] = (t.byTarget[target] ?? 0) + 1
          }
        } else if (md.external !== undefined || md.externalKind !== undefined) {
          // PROVEN, BUT ON A KEY THE STORE CANNOT SEE — the defect this lane closed for lua.
          t.storeInvisibleProof++
        } else {
          t.unclaimed++
        }
      }
    }
  }
  totals[lang] = t
}

/**
 * ── THE PROMOTION AUDIT (`--promotion`) ──────────────────────────────────────────────────────
 *
 * A SECOND, INDEPENDENT question about the STORE rather than about an analyzer: does the shared
 * cross-key promotion in `parallel-indexer.ts` statement 2c (a) see every claim key that exists,
 * (b) leave alone every row whose name the project declares, and (c) refuse a TEXT-valued
 * `metadata.external`?
 *
 * It is a verification of LEAD code, so it reports its findings and edits nothing. Run it against a
 * store produced by `bb index` on a real corpus:
 *
 *     BB_STORE=/path/to/brain.db npx tsx src/ast/small-langs-claim-census.ts --promotion
 *
 * THE THREE ARMS, each one a question with a wrong answer available:
 *
 *   1. MISSED KEYS. Every JSON key on an unresolved row whose name is a *claim-like* spelling is
 *      counted. A key carrying a proof that no promotion reads is a defect of the same class
 *      `isExternal`/`languageNamespace`/`external` were.
 *   2. THE REFUTABILITY GUARD. Of the rows statement 2c promoted (`externalReason =
 *      'claimed-key-promoted'`), how many name a symbol the project DECLARES? The answer must be
 *      zero: the guard's whole purpose is that a promotion can never launder a local name.
 *   3. THE `= 1` RULE. `metadata.external` is also used as a TEXT marker (`"providedFunction"`).
 *      A TEXT value must never be promoted; this arm counts any that were.
 *
 * AND ONE ORDERING FINDING, measured rather than asserted. `2c` requires `target_symbol_id IS NULL`
 * and runs BEFORE statement 4, which UNBINDS cross-language rows and stamps
 * `bindingPolicy = 'refused-cross-language-leaf'`. A row that 4 unbinds is therefore not visible to
 * 2c on that pass: it keeps its proof and its unbound state, and the store reports it unresolved.
 * Arm 4 counts exactly that population — proof present, unrefutable, still unpromoted, and stamped
 * by the later rejection — so the size of the ordering gap is a number rather than an argument.
 */
if (process.argv.includes("--promotion")) {
  const auditSql = (sql: string) => storeQuery(sql)
  const one = (sql: string): number => Number(auditSql(sql).trim() || 0)
  const rows = (sql: string): string[] => auditSql(sql).split("\n").filter(Boolean)
  const out: Record<string, any> = {}

  // ARM 1 — every claim-like key on an unresolved row, with its value SHAPE.
  out.claimLikeKeys = rows(`
    SELECT j.key || '=' || COALESCE(j.type,'?') || '  n=' || COUNT(*)
    FROM brain_relationship r, json_each(r.metadata) j
    WHERE r.target_symbol_id IS NULL
      AND (j.key LIKE '%xternal%' OR j.key LIKE '%tandard%' OR j.key LIKE 'isStdlib%'
           OR j.key LIKE '%amespace%' OR j.key LIKE '%ostGlobal%' OR j.key LIKE '%tandalone%')
    GROUP BY j.key, j.type ORDER BY COUNT(*) DESC`)

  // ARM 2 — the refutability guard on the rows 2c promoted.
  out.promoted = one(`SELECT COUNT(*) FROM brain_relationship
    WHERE json_extract(metadata,'$.externalReason') = 'claimed-key-promoted'`)
  out.promotedButRefutable = one(`SELECT COUNT(*) FROM brain_relationship r
    WHERE json_extract(r.metadata,'$.externalReason') = 'claimed-key-promoted'
      AND r.target_symbol_id IS NULL
      AND EXISTS (SELECT 1 FROM brain_symbol bs WHERE bs.name = r.target_external)`)

  // ARM 3 — a TEXT-valued `external` must never be promoted.
  out.promotedTextExternal = one(`SELECT COUNT(*) FROM brain_relationship
    WHERE json_type(metadata,'$.external') = 'text'
      AND json_extract(metadata,'$.isExternalTarget') = 1`)

  // ARM 4 — THE ORDERING GAP: proof present, unrefutable, unpromoted, and stamped by the
  // LATER cross-language rejection (which can only tag a row it had just unbound).
  out.orderingGap = one(`SELECT COUNT(*) FROM brain_relationship r
    WHERE r.target_symbol_id IS NULL
      AND json_extract(r.metadata,'$.isExternalTarget') IS NOT 1
      AND (json_extract(r.metadata,'$.isExternal') = 1
           OR json_type(r.metadata,'$.languageNamespace') IS NOT NULL
           OR json_extract(r.metadata,'$.external') = 1)
      AND json_extract(r.metadata,'$.bindingPolicy') = 'refused-cross-language-leaf'
      AND NOT EXISTS (SELECT 1 FROM brain_symbol bs WHERE bs.name = r.target_external)`)

  if (JSON_MODE) console.log(JSON.stringify(out, null, 2))
  else {
    console.log("PROMOTION AUDIT — statement 2c against this store")
    console.log("")
    console.log("ARM 1 · claim-like keys on unresolved rows:")
    for (const r of out.claimLikeKeys) console.log("   " + r)
    console.log("")
    console.log(`ARM 2 · rows promoted by 2c: ${out.promoted}`)
    console.log(`        of those, naming a project declaration (MUST be 0): ${out.promotedButRefutable}`)
    console.log(`ARM 3 · TEXT-valued external promoted (MUST be 0): ${out.promotedTextExternal}`)
    console.log(`ARM 4 · ORDERING GAP (proof + unrefutable + unpromoted + later-rejected): ${out.orderingGap}`)
  }
  process.exit(0)
}

if (JSON_MODE) {
  console.log(JSON.stringify({ declarations: decl.size, languages: totals }, null, 2))
} else {
  console.log(`project declarations visible: ${decl.size}`)
  console.log("")
  for (const [lang, t] of Object.entries(totals)) {
    console.log(`${lang}: files=${t.files}/${t.parsed} edges=${t.edges}`)
    console.log(
      `   storeVisibleClaims=${t.storeVisible} (unrefutable=${t.unrefutable} strictAbsent=${t.declarable})`,
    )
    console.log(`   storeInvisibleProof=${t.storeInvisibleProof} unclaimed=${t.unclaimed}`)
    const top = Object.entries(t.byTarget).sort((a, b) => b[1] - a[1])
    if (top.length > 0) console.log(`   unrefutable targets: ${JSON.stringify(top)}`)
  }
}
