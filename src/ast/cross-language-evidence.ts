// ─────────────────────────────────────────────────────────────────────────────
// Cross-language EVIDENCE. The restricted, evidence-backed replacement for the
// name-collision stamp, and the ONE writer of `is_cross_language` /
// `bridge_mechanism`.
//
// THE DEFECT THIS EXISTS FOR (ledger C2, C3, I1, I2, I3, I4, I5).
//
// `resolveRelationships()` ended with an UPGRADE-ONLY stamp:
//
//   UPDATE brain_relationship
//      SET is_cross_language = CASE WHEN <two endpoint files have different
//                                   language labels> THEN 1 ELSE ... END,
//          bridge_mechanism = COALESCE(bridge_mechanism,
//                                      CASE WHEN <same> THEN 'name-resolution' END)
//
// The only evidence in that predicate is "the two files are in different
// languages". Measured by replaying it on this repository's own index, it flags
// 52,023 of 1,577,443 edges, and the population is dominated by name collisions
// with no bridge in them at all: TS->JS `join` 12,581 (`Array.join`), `add`
// 3,867, `writeFileSync` 1,489, `now` 1,270 — every one a Node stdlib call
// matched by NAME to an unrelated `.cjs` script's symbol, because the `.cjs`
// script happens to declare a `function join(...)`. TS->Python binds `main` to
// `ROOT` across unrelated scripts for the same reason. The code itself named the
// mechanism `name-resolution`, which is the honest name for a guess and the
// wrong claim for a bridge.
//
// AND IT WAS UNREACHABLE. The same function materialised `_res_best`
// (`CREATE TEMP TABLE ... ROW_NUMBER() OVER`) 423 lines earlier, inside the same
// `try`, and that statement needs ~50 GB of transient storage on this corpus and
// throws SQLITE_FULL. The single `catch` at the end of the function LOGS AND
// RETHROWS, so both the flag write and the bridge write were dead code on every
// run that ever completed — which is why `is_cross_language = 1` on 0 of
// 1,577,443 edges.
//
// WHAT THIS MODULE DOES INSTEAD.
//
// 1. IT CANNOT BE ERASED BY A LATER THROW. It is called as its OWN phase from
//    `runPostProcessing`, not from inside the relationships `try`. A
//    relationships-phase failure therefore cannot zero it, and a failure HERE is
//    recorded as a FAILED PHASE plus a persisted outcome row — which is what
//    makes "none exist" and "could not compute" distinguishable (I7).
//
// 2. IT MARKS A ROW ONLY WHERE A STORED RECORD NAMES THE MECHANISM:
//
//      import-path     the source file's own import/include row names the
//                      target FILE, and the two files are in different language
//                      families. This is the C header binding, the JS/TS `.cjs`
//                      pairing, the Python module import — a stated dependency,
//                      not a name coincidence.
//      ffi             a native boundary an analyzer declared
//                      (`metadata.ffi = 1`): `.node` addon, `.wasm` module,
//                      JNI/C FFI declaration.
//      subprocess      a process-spawn edge an analyzer declared names an
//                      in-project executable/script in another language.
//      http-contract   an analyzer-declared remote contract
//                      (`metadata.bridgeMechanism`), e.g. the
//                      CrossLanguageIntelligence mapper's `HTTP`.
//      generated-code  a code generator's output (`metadata.generatedFrom`).
//
//    A row with NONE of those is marked 0 with `bridge_mechanism = NULL`, and
//    when it previously carried 1 it is CLEARED. That clearing is the part that
//    makes the flag mean something: the previous stamp was UPGRADE-ONLY, so a
//    store written by it could never be repaired.
//
// 3. IT NEVER WRITES 1 WITHOUT A MECHANISM, and never a mechanism without 1.
//    The two columns cannot disagree, and the mechanism is a CLOSED vocabulary
//    declared below, so a reader can enumerate what "cross-language" claims
//    instead of trusting a free-text column.
//
// WHY NAME-RESOLUTION IS NOT IN THE VOCABULARY. It is not evidence. A bare name
// that resolves across a language boundary is either (a) a genuine declared
// bridge, in which case the import/FFI/subprocess record that made it genuine is
// stored and THIS pass cites it, or (b) a collision, in which case the row must
// not be marked. There is no third case, so a mechanism named after the
// resolution method has nothing left to describe.
import * as Log from "../tool/brain-log"

const log = Log.create({ service: "cross-language-evidence" })

type RawDb = {
  prepare(sql: string): {
    all(...params: unknown[]): unknown[]
    get(...params: unknown[]): unknown
    run(...params: unknown[]): { changes?: number }
  }
  run(sql: string): { changes?: number } | undefined
  /** Bun's sqlite handle exposes `transaction(fn)`; the type is optional so a
   *  plain better-sqlite3-shaped handle still satisfies the interface. */
  transaction?<T>(fn: () => T): () => T
}

/**
 * THE CLOSED VOCABULARY. Every `bridge_mechanism` this pass writes is one of
 * these, and every one names a STORED record that justifies the claim.
 *
 * Adding a member is a policy decision: it must be a mechanism whose evidence
 * the index actually holds. A mechanism whose evidence is "the names matched"
 * is not admissible — that is the defect this module exists to remove.
 */
export const CROSS_LANGUAGE_BRIDGE_MECHANISMS = [
  /** The source file's own import/include row names the target file. */
  "import-path",
  /** A native boundary: FFI declaration, `.node` addon, `.wasm` module. */
  "ffi",
  /** A process spawn whose argument names an in-project script/program. */
  "subprocess",
  /** An analyzer-declared remote contract (HTTP/RPC endpoint pair). */
  "http-contract",
  /** A code generator's output, linked to its source by `generatedFrom`. */
  "generated-code",
] as const

export type CrossLanguageBridgeMechanism = (typeof CROSS_LANGUAGE_BRIDGE_MECHANISMS)[number]

export interface CrossLanguageEvidenceOutcome {
  /** Resolved edges in the project that this pass considered (a cheap count, not a census of conflicts). */
  scanned: number
  /** Rows now flagged 1, by mechanism, measured from the written index. */
  marked: Record<CrossLanguageBridgeMechanism, number>
  /** Rows CLEARED from 1 to 0 because no mechanism justified them. */
  cleared: number
  /** Total rows now flagged cross-language in the project. */
  totalFlagged: number
  /** How many edges have endpoints in different language families (the population the old stamp fired on). */
  languageConflicts: number
  /** Why the pass could not compute, when it could not. Non-null means "unavailable", never "zero". */
  unavailable?: string
  /** True when the pass ran scoped to a set of touched files (bounded incremental). */
  scoped: boolean
}

/** The declared mechanisms an edge's own stored metadata may assert. A declared
 *  mechanism is evidence only when it is one of these strings. */
const DECLARED_MECHANISM_VOCAB: ReadonlySet<string> = new Set<string>([
  "ffi",
  "subprocess",
  "http-contract",
  "generated-code",
])

/**
 * Compute and write the cross-language evidence for one project.
 *
 * IDEMPOTENT: derives the whole flag from the evidence each time, so a store
 * written by an older build is repaired in place and a re-run changes nothing.
 *
 * `opts.touchedFileIds` scopes the pass to rows whose SOURCE or TARGET file is in
 * that set (the bounded incremental path). Unscoped is the full derivation.
 *
 * NEVER THROWS for a data reason: a failure to read the population is returned
 * as `unavailable`, and the PHASE that calls it records "failed" — see
 * `runPostProcessing`. That split is deliberate: this module reports, the
 * pipeline declares.
 */
export function applyCrossLanguageEvidence(
  rawDb: RawDb,
  projectId: string,
  opts: { touchedFileIds?: readonly string[] } = {},
): CrossLanguageEvidenceOutcome {
  const marked: Record<CrossLanguageBridgeMechanism, number> = {
    "import-path": 0,
    ffi: 0,
    subprocess: 0,
    "http-contract": 0,
    "generated-code": 0,
  }
  const out: CrossLanguageEvidenceOutcome = {
    scanned: 0,
    marked,
    cleared: 0,
    totalFlagged: 0,
    languageConflicts: 0,
    scoped: Array.isArray(opts.touchedFileIds),
  }

  // A SCOPED run restricts every statement to rows whose source or target file
  // was re-parsed. The materialisation is one temp table so the restriction is a
  // lookup rather than a 1,000-term IN list.
  const useScope = Array.isArray(opts.touchedFileIds) && opts.touchedFileIds.length > 0
  if (useScope) {
    try {
      rawDb.run(`CREATE TEMP TABLE IF NOT EXISTS _xl_scope (file_id TEXT PRIMARY KEY)`)
      rawDb.run(`DELETE FROM _xl_scope`)
      const ins = rawDb.prepare(`INSERT OR IGNORE INTO _xl_scope (file_id) VALUES (?)`)
      for (const id of opts.touchedFileIds!) ins.run(id)
    } catch (err: any) {
      out.unavailable = `scope could not be materialised: ${err?.message ?? String(err)}`
      return out
    }
  }

  // ── The scoped row predicate. ────────────────────────────────────────────────
  //
  // A relationship row has NO file column: its files live only in
  // `brain_symbol.file_id`, one join per endpoint. So the scope test is a pair of
  // EXISTS subqueries through the symbols, aliased `_ss`/`_ts` — and every
  // statement that uses it must expose those aliases in its own FROM clause, or
  // the statement is invalid SQL. That is not a theory: the first version of this
  // predicate referenced `brain_relationship.source_file_id`, which does not
  // exist, and the phase failed loudly with
  // `no such column: brain_relationship.source_file_id` — a scoped run reporting
  // UNAVAILABLE. Declared rather than silent, but still wrong.
  //
  // `scopedRowClause` is written against the canonical aliases the three clearing
  // statements use (`_ss` for the source symbol, `_ts` for the target symbol).
  const scopedRowClause = (): string =>
    useScope
      ? `AND (EXISTS (SELECT 1 FROM _xl_scope xs WHERE xs.file_id = _ss.file_id)
              OR EXISTS (SELECT 1 FROM _xl_scope xt WHERE xt.file_id = _ts.file_id))`
      : ""

  try {
    // ── 0. The flag is DERIVED, so start from a clean slate for the rows this
    // pass owns. An UNRESOLVED row has no target language and can never be a
    // cross-language FACT, so it is cleared here rather than left to a
    // reader-side filter.
    //
    // An UNRESOLVED row has no target, so it has no target FILE either: the
    // scope test for it is the SOURCE side only, and the join is a plain one.
    rawDb.run(`
      UPDATE brain_relationship
         SET is_cross_language = 0, bridge_mechanism = NULL
       WHERE id IN (
         SELECT r.id FROM brain_relationship r
           JOIN brain_symbol _ss ON _ss.id = r.source_symbol_id
          WHERE r.project_id = '${projectId}'
            AND (r.is_cross_language = 1 OR r.bridge_mechanism IS NOT NULL)
            AND r.target_symbol_id IS NULL
            ${useScope ? `AND EXISTS (SELECT 1 FROM _xl_scope xs WHERE xs.file_id = _ss.file_id)` : ""}
       )
    `)

    // ── 1. Every row in scope that is currently flagged is re-derived. Clearing
    // first is what makes the write a derivation rather than an upgrade: a row
    // marked by the old name-collision stamp has to be able to disappear, and an
    // UPGRADE-ONLY statement could never do that.
    rawDb.run(`
      UPDATE brain_relationship
         SET is_cross_language = 0, bridge_mechanism = NULL
       WHERE id IN (
         SELECT r.id FROM brain_relationship r
           JOIN brain_symbol _ss ON _ss.id = r.source_symbol_id
           JOIN brain_symbol _ts ON _ts.id = r.target_symbol_id
          WHERE r.project_id = '${projectId}'
            AND (r.is_cross_language = 1 OR r.bridge_mechanism IS NOT NULL)
            AND r.target_symbol_id IS NOT NULL
            ${scopedRowClause()}
       )
    `)

    // ── 2. MECHANISM: import-path.
    //
    // The source file's OWN import row names the target FILE. This is a stated
    // dependency: `import "./widget.js"`, `require('../lib/parse.cjs')`,
    // `#include "include/util.h"`. The specifier is resolved from the IMPORTING
    // FILE'S DIRECTORY with the same candidate expansion `import-resolution.ts`
    // uses (extension substitution for ESM-style `.js` specifiers that name `.ts`
    // sources, probe suffixes, index basenames), because a stored specifier is
    // never a project-relative path — that is the whole reason a pure string
    // comparison against `brain_file.relative_path` finds nothing.
    //
    // A bare BASENAME is DELIBERATELY not accepted: two headers can share a
    // basename in different directories, and a basename is a name — the exact
    // class of evidence this module refuses.
    const importPathCount = markImportPathEdges(rawDb, projectId, useScope)
    marked["import-path"] = importPathCount

    // ── 3. MECHANISMS ASSERTED BY THE ROW ITSELF (ffi / subprocess /
    // http-contract / generated-code). A declaration is evidence only when it is
    // one of the closed vocabulary strings, so a free-text `bridgeMechanism`
    // cannot smuggle a name collision back in.
    const declaredList = [...DECLARED_MECHANISM_VOCAB].map((m) => `'${m}'`).join(",")
    rawDb.run(`
      UPDATE brain_relationship
         SET is_cross_language = 1,
             bridge_mechanism = CASE
               WHEN json_extract(metadata, '$.ffi') = 1 THEN 'ffi'
               WHEN json_extract(metadata, '$.generatedFrom') IS NOT NULL THEN 'generated-code'
               WHEN lower(COALESCE(json_extract(metadata, '$.bridgeMechanism'), '')) IN (${declaredList})
                 THEN lower(json_extract(metadata, '$.bridgeMechanism'))
               ELSE NULL END
       WHERE id IN (
         SELECT r.id FROM brain_relationship r
           JOIN brain_symbol _ss ON _ss.id = r.source_symbol_id
           JOIN brain_symbol _ts ON _ts.id = r.target_symbol_id
          WHERE r.project_id = '${projectId}'
            AND r.target_symbol_id IS NOT NULL
            AND (json_extract(r.metadata, '$.ffi') = 1
                 OR json_extract(r.metadata, '$.generatedFrom') IS NOT NULL
                 OR lower(COALESCE(json_extract(r.metadata, '$.bridgeMechanism'), '')) IN (${declaredList}))
            ${scopedRowClause()}
       )
    `)

    // ── 4. Any row still flagged WITHOUT a mechanism is cleared. This is the
    // invariant the two columns must satisfy together: `is_cross_language = 1`
    // with `bridge_mechanism IS NULL` is a claim with no evidence.
    const clearedRows = rawDb.run(`
      UPDATE brain_relationship
         SET is_cross_language = 0, bridge_mechanism = NULL
       WHERE project_id = '${projectId}'
         AND is_cross_language = 1
         AND (bridge_mechanism IS NULL OR bridge_mechanism = '')
    `)
    out.cleared = Number(clearedRows?.changes ?? 0)

    // ── 5. Read back what the store now says. The numbers in the report are
    // measured from the written index rather than from the change counts of the
    // statements above, so a statement that silently matched nothing cannot
    // report a number it did not write.
    const byMechanism = rawDb
      .prepare(
        `SELECT COALESCE(bridge_mechanism, '(none)') AS mechanism, COUNT(*) AS n
           FROM brain_relationship
          WHERE project_id = ? AND is_cross_language = 1
          GROUP BY mechanism`,
      )
      .all(projectId) as Array<{ mechanism: string; n: number }>
    for (const row of byMechanism) {
      if (row.mechanism !== "(none)" && DECLARED_MECHANISM_VOCAB.has(row.mechanism)) {
        marked[row.mechanism as CrossLanguageBridgeMechanism] = Number(row.n)
      } else if (row.mechanism === "import-path") {
        marked["import-path"] = Number(row.n)
      }
    }
    out.totalFlagged = byMechanism.reduce((a, r) => a + Number(r.n), 0)
    const unmechanised = byMechanism.find((r) => r.mechanism === "(none)")
    if (unmechanised && Number(unmechanised.n) > 0) {
      // Cannot happen after step 4 in the same transaction; if it does, the
      // report says so rather than folding it into the total.
      out.unavailable = `${unmechanised.n} rows are flagged cross-language with no mechanism`
    }

    // ── 6. How many edges have endpoints in different language families. This is
    // the population the OLD stamp fired on and is reported so a reader can see
    // the two numbers side by side: the collisions that existed, and the
    // evidence-backed boundaries that survived.
    out.scanned = Number(
      (
        rawDb
          .prepare(
            `SELECT COUNT(*) AS c
               FROM brain_relationship r
               JOIN brain_symbol ss ON ss.id = r.source_symbol_id
               JOIN brain_file sf ON sf.id = ss.file_id
               JOIN brain_symbol ts ON ts.id = r.target_symbol_id
               JOIN brain_file tf ON tf.id = ts.file_id
              WHERE r.project_id = ?
                AND COALESCE(sf.language, '') <> ''
                AND COALESCE(tf.language, '') <> ''
                AND ${LANG_FAMILY_SF} <> ${LANG_FAMILY_TF}`,
          )
          .get(projectId) as { c: number }
      )?.c ?? 0,
    )
    out.languageConflicts = out.scanned
  } catch (err: any) {
    out.unavailable = `evidence derivation failed: ${err?.message ?? String(err)}`
  } finally {
    if (useScope) {
      try {
        rawDb.run(`DROP TABLE IF EXISTS temp._xl_scope`)
      } catch {}
    }
  }

  if (out.unavailable) log.warn("cross-language evidence could not be computed", { reason: out.unavailable })
  return out
}


/**
 * The import-path arm: resolve each cross-family edge through the SOURCE file's
 * own import rows, using the module resolver's candidate rules.
 *
 * Returns the number of rows now marked `import-path`, measured from the written
 * index rather than from the number of UPDATEs issued.
 */
function markImportPathEdges(rawDb: RawDb, projectId: string, scoped: boolean): number {
  // The cross-family candidate edges, with both endpoints' files and languages.
  const candidates = rawDb
    .prepare(
      `SELECT r.id AS relId, ss.file_id AS sourceFileId, sf.relative_path AS sourceRelPath,
              ts.file_id AS targetFileId, tf.relative_path AS targetRelPath
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file sf ON sf.id = ss.file_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         JOIN brain_file tf ON tf.id = ts.file_id
        WHERE r.project_id = ?
          AND COALESCE(sf.language, '') <> ''
          AND COALESCE(tf.language, '') <> ''
          AND ${LANG_FAMILY_SF} <> ${LANG_FAMILY_TF}
          ${scoped ? `AND (EXISTS (SELECT 1 FROM _xl_scope xs WHERE xs.file_id = ss.file_id) OR EXISTS (SELECT 1 FROM _xl_scope xt WHERE xt.file_id = ts.file_id))` : ""}`,
    )
    .all(projectId) as Array<{
    relId: string
    sourceFileId: string
    sourceRelPath: string
    targetFileId: string
    targetRelPath: string
  }>
  if (candidates.length === 0) return 0

  // Every project file, by id and by path, so a resolved specifier is one lookup.
  const relPathById = new Map<string, string>()
  const idByRelPath = new Map<string, string>()
  {
    const files = rawDb
      .prepare(`SELECT id, relative_path FROM brain_file WHERE project_id = ?`)
      .all(projectId) as Array<{ id: string; relative_path: string }>
    for (const f of files) {
      relPathById.set(f.id, f.relative_path)
      idByRelPath.set(f.relative_path, f.id)
    }
  }

  // Import rows per source file. Cached: a file with many cross-family edges has
  // one import list, not one per edge.
  const importsByFile = new Map<string, string[]>()
  const importsOf = (fileId: string): string[] => {
    const cached = importsByFile.get(fileId)
    if (cached) return cached
    const rows = rawDb
      .prepare(`SELECT import_path AS p FROM brain_import WHERE file_id = ?`)
      .all(fileId) as Array<{ p: string }>
    const list = rows.map((r) => r.p).filter((p) => typeof p === "string" && p.length > 0)
    importsByFile.set(fileId, list)
    return list
  }

  // The set of target files a given importing file's specifiers actually name.
  const resolvedTargetsCache = new Map<string, Set<string>>()
  const targetsNamedBy = (sourceFileId: string, sourceRelPath: string): Set<string> => {
    const cached = resolvedTargetsCache.get(sourceFileId)
    if (cached) return cached
    const out = new Set<string>()
    for (const spec of importsOf(sourceFileId)) {
      for (const candidate of resolveSpecifierCandidates(spec, sourceRelPath)) {
        const id = idByRelPath.get(candidate)
        if (id) out.add(id)
      }
    }
    resolvedTargetsCache.set(sourceFileId, out)
    return out
  }

  const mark = rawDb.prepare(
    `UPDATE brain_relationship
        SET is_cross_language = 1, bridge_mechanism = 'import-path'
      WHERE id = ?`,
  )
  let markedRows = 0
  const applyAll = () => {
    for (const c of candidates) {
      const named = targetsNamedBy(c.sourceFileId, c.sourceRelPath)
      if (!named.has(c.targetFileId)) continue
      mark.run(c.relId)
      markedRows++
    }
  }
  // One transaction when the handle offers one: a project-sized candidate list is
  // thousands of single-row commits otherwise, which is the difference between
  // seconds and a minute.
  if (typeof rawDb.transaction === "function") rawDb.transaction(applyAll)()
  else applyAll()

  // The report number comes from the written index, not from the loop counter.
  const row = rawDb
    .prepare(
      `SELECT COUNT(*) AS c FROM brain_relationship
        WHERE project_id = ? AND is_cross_language = 1 AND bridge_mechanism = 'import-path'`,
    )
    .get(projectId) as { c: number }
  return Number(row?.c ?? 0)
}

/**
 * Every project-relative path a stored import specifier could name, when read
 * from the importing file's directory. Mirrors `candidatePaths()` in
 * `import-resolution.ts` (which this module deliberately does not import: the
 * evidence pass must not depend on the resolution PLAN, only on the same file
 * naming rules) for the four expansions that occur in stored specifiers:
 *
 *   - relative specifiers resolved against the importer's directory
 *   - ESM-style `.js`/`.mjs`/`.cjs` specifiers naming `.ts`/`.mts`/`.cts` sources
 *   - extensionless specifiers gaining `.ts`, `.js`, … (probe suffixes)
 *   - directory specifiers resolving to an index file
 *
 * A bare package specifier (`lodash`, `node:fs`, `stdio.h`) resolves to nothing:
 * it names no project file, which is correct.
 */
export function resolveSpecifierCandidates(specifier: string, importerRelPath: string): string[] {
  const out: string[] = []
  const push = (p: string) => {
    const norm = normalizeSegments(p)
    if (norm && !out.includes(norm)) out.push(norm)
  }
  const raw = specifier.trim().replace(/\\/g, "/")
  if (raw === "") return out
  const dir = dirname(importerRelPath)
  let base: string | null = null
  if (raw === "." || raw === ".." || raw.startsWith("./") || raw.startsWith("../")) {
    base = dir === "" ? raw : `${dir}/${raw}`
  } else if (raw.startsWith("/")) {
    base = raw.slice(1)
  } else {
    // A quoted C include relative to the file, or a root-relative project path.
    // Both spellings occur; the header case is why this arm serves C at all.
    base = dir === "" ? raw : `${dir}/${raw}`
  }
  if (!base) return out
  push(base)
  // Extension substitution (ESM `.js` -> `.ts`).
  const dot = base.lastIndexOf(".")
  const slash = base.lastIndexOf("/")
  if (dot > slash && dot > 0) {
    const ext = base.slice(dot).toLowerCase()
    const siblings = JS_EXT_SIBLINGS[ext]
    if (siblings) for (const sib of siblings) push(base.slice(0, dot) + sib)
  }
  // Probe suffixes for an extensionless specifier.
  for (const ext of PROBE_SUFFIXES) if (ext) push(base + ext)
  // Directory index files.
  for (const idx of INDEX_BASENAMES) push(`${base}/${idx}`)
  return out
}

const JS_EXT_SIBLINGS: Record<string, string[]> = {
  ".js": [".ts", ".tsx", ".mts", ".cts", ".jsx", ".mjs", ".cjs", ".js"],
  ".mjs": [".mts", ".ts", ".mjs"],
  ".cjs": [".cts", ".ts", ".cjs"],
  ".jsx": [".tsx", ".jsx"],
}

const PROBE_SUFFIXES = [
  "", ".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs",
  ".h", ".hpp", ".hh", ".hxx", ".c", ".cc", ".cpp", ".cxx",
  ".py", ".go", ".rs", ".java", ".kt", ".scala", ".rb", ".php", ".cs", ".swift", ".m", ".mm",
]

const INDEX_BASENAMES = ["index.ts", "index.tsx", "index.js", "index.jsx", "index.mjs", "index.cjs", "mod.rs", "__init__.py"]

function dirname(p: string): string {
  const i = p.lastIndexOf("/")
  return i < 0 ? "" : p.slice(0, i)
}

function normalizeSegments(p: string): string {
  const parts = p.replace(/\\/g, "/").split("/")
  const stack: string[] = []
  for (const part of parts) {
    if (part === "" || part === ".") continue
    if (part === "..") {
      if (stack.length === 0) return ""
      stack.pop()
      continue
    }
    stack.push(part)
  }
  return stack.join("/")
}

/**
 * LANGUAGE FAMILY, as a SQL expression — the SAME expression the rest of the
 * indexer uses. Kept in this module so the evidence pass cannot drift from the
 * pipeline about what a language family is; a divergence here would mark a
 * `.tsx` import of a `.ts` module cross-language, which is the defect the
 * collapse exists to prevent.
 */
const LANG_FAMILY_SF = `CASE lower(sf.language) WHEN 'tsx' THEN 'typescript' WHEN 'jsx' THEN 'javascript' WHEN 'mts' THEN 'typescript' WHEN 'cts' THEN 'typescript' WHEN 'mjs' THEN 'javascript' WHEN 'cjs' THEN 'javascript' ELSE lower(sf.language) END`
const LANG_FAMILY_TF = `CASE lower(tf.language) WHEN 'tsx' THEN 'typescript' WHEN 'jsx' THEN 'javascript' WHEN 'mts' THEN 'typescript' WHEN 'cts' THEN 'typescript' WHEN 'mjs' THEN 'javascript' WHEN 'cjs' THEN 'javascript' ELSE lower(tf.language) END`

/**
 * The declared-absence text both `bb_health` and `bb_cross_language` use when the
 * phase did not run. One string, one place: "unavailable" must read the same on
 * every surface, or it is not a declaration.
 */
export const CROSS_LANGUAGE_UNAVAILABLE_REASON =
  "unavailable: the cross-language phase failed or has not run for this project — a zero here would mean 'could not compute', not 'none exist'"

/** The `brain_project_meta` key the phase outcome is persisted under. */
export const CROSS_LANGUAGE_PHASE_META_KEY = "last_cross_language_phase"

/**
 * Read the last recorded cross-language phase outcome for a project.
 *
 * Returns `null` when the store has no record at all — which is NOT the same as
 * "the phase succeeded with zero facts", and callers must not collapse the two.
 */
export function readCrossLanguagePhaseOutcome(
  rawDb: RawDb,
  projectId: string,
): { outcome: "ok" | "failed" | "skipped"; reason: string | null; at: number | null; totalFlagged: number | null } | null {
  try {
    const row = rawDb
      .prepare(`SELECT value FROM brain_project_meta WHERE project_id = ? AND key = ?`)
      .get(projectId, CROSS_LANGUAGE_PHASE_META_KEY) as { value: string | null } | undefined
    if (!row?.value) return null
    const parsed = JSON.parse(row.value) as { outcome?: string; reason?: string | null; at?: number; totalFlagged?: number }
    const outcome = parsed.outcome === "failed" ? "failed" : parsed.outcome === "skipped" ? "skipped" : "ok"
    return {
      outcome,
      reason: parsed.reason ?? null,
      at: typeof parsed.at === "number" ? parsed.at : null,
      totalFlagged: typeof parsed.totalFlagged === "number" ? parsed.totalFlagged : null,
    }
  } catch {
    return null
  }
}

/** Persist the phase outcome so the read surfaces can declare absence. */
export function writeCrossLanguagePhaseOutcome(
  rawDb: RawDb,
  projectId: string,
  outcome: CrossLanguageEvidenceOutcome | { unavailable: string } | { skipped: string },
): void {
  const failed = "unavailable" in outcome && typeof outcome.unavailable === "string" && outcome.unavailable.length > 0
  const skipped = "skipped" in outcome
  const value = JSON.stringify({
    outcome: failed ? "failed" : skipped ? "skipped" : "ok",
    reason: failed ? (outcome as { unavailable: string }).unavailable : skipped ? (outcome as { skipped: string }).skipped : null,
    at: Date.now(),
    ...(failed || skipped ? {} : { totalFlagged: (outcome as CrossLanguageEvidenceOutcome).totalFlagged ?? 0 }),
  })
  try {
    rawDb
      .prepare(
        `INSERT INTO brain_project_meta (project_id, key, value, time_updated)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(project_id, key) DO UPDATE SET value = excluded.value, time_updated = excluded.time_updated`,
      )
      .run(projectId, CROSS_LANGUAGE_PHASE_META_KEY, value, Date.now())
  } catch (err: any) {
    log.warn("could not record cross-language phase outcome", { error: err?.message })
  }
}

