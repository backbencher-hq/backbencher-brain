// ─────────────────────────────────────────────────────────────────────────────
// Macro binding that consults the INCLUDE GRAPH.
//
// THE DEFECT THIS EXISTS FOR (ledger J1-J4, owner-reported and reproduced).
//
// Fixture: `include/util.h` defines `CHECK(x) do_check(x)`; `include/decoy.h`
// defines `CHECK(x) other_check(x)`; `a.c` and `b.cpp` include `util.h`; `d.c`
// includes `decoy.h`.
//
// Measured store, before this module:
//
//   calls | a.c:fa:2   -> include/decoy.h:CHECK | confidence 1.0   <-- WRONG
//   calls | b.cpp:fb:2 -> include/decoy.h:CHECK | confidence 0.5   <-- WRONG
//   calls | d.c:fd:2   -> include/decoy.h:CHECK | confidence 1.0   (right)
//
// Three separable things were wrong:
//
//   1. NO EVIDENCE. The name pass picks a same-named symbol by `MIN(id)` when a
//      name repeats, and `include/decoy.h` sorts before `include/util.h`, so
//      a.c and b.cpp bound to a header they never include. The translation
//      unit's own include list was never read — even though `brain_import`
//      holds it exactly right (three rows: a.c->util.h, b.cpp->util.h,
//      d.c->decoy.h).
//
//   2. FALSE CERTAINTY. a.c stored 1.0 with `evidenceClass: usage_contextual`
//      and NO declared unknown. The edge was a guess presented as a grammar
//      fact.
//
//   3. NO SYMMETRY. b.cpp stored 0.5 / `bindingBasis: name-only` for the same
//      wrong binding. Confidence tracked the LANGUAGE (the C analyzer writes
//      1.0, the C++ analyzer floors to 0.5), not the evidence, which was
//      identical in both cases.
//
// WHAT THIS MODULE DOES. For every C-family `calls`/`references`/`uses` row
// whose target is a MACRO, resolve the macro through the include graph of the
// calling translation unit — direct includes first, then transitively, in
// preprocessor order — and:
//
//   include-graph:direct        exactly one reachable header defines it, at
//                               include depth 1                          -> 0.95
//   include-graph:transitive    exactly one reachable header defines it, and
//                               it is reached through another header      -> 0.90
//   include-graph:first-order   several reachable headers define it; the
//                               first in preprocessor order wins, and the
//                               conditional-compilation / redefinition
//                               unknowns are DECLARED                    -> 0.85
//   include-graph:self          the translation unit defines it itself    -> 0.95
//   not reachable               no reachable header defines it: the row is
//                               left UNRESOLVED, confidence 0, with the
//                               declared unknown
//                               `declaration-not-reachable-from-this-`
//                               `translation-unit`
//
// WHY THE GRAPH IS ALLOWED TO REPLACE A BINDING. A macro call has exactly one
// meaning per translation unit: the preprocessor expands the FIRST matching
// `#define` it reaches. Unlike a function name (where two modules may
// legitimately export the same name and only a type system can choose), the
// include graph is a COMPLETE account of where a macro could have come from.
// That is why this pass may overwrite a name-resolution target while every
// other resolution pass in the pipeline is `IS NULL`-only.
//
// WHY 0.95 AND NOT 1.0. The residual uncertainty is exactly the one a static
// reader cannot remove: the preprocessor is textual, so `#ifdef` regions and
// macro-composed include arguments (C-D2) are not decidable here. The row
// therefore declares `conditional-compilation` in `metadata.unknowns` and sits
// below the tier that means "the grammar stated this".
import * as Log from "../tool/brain-log"

const log = Log.create({ service: "macro-include-binding" })

type RawDb = {
  prepare(sql: string): { all(...params: unknown[]): unknown[]; get(...params: unknown[]): unknown; run(...params: unknown[]): { changes?: number } }
  run(sql: string): { changes?: number } | undefined
}

export interface MacroIncludeBindingOutcome {
  /** Rows the pass considered (C-family edges whose target name is a macro). */
  scanned: number
  /** Rows re-bound to a header reachable directly from the translation unit. */
  reboundDirect: number
  /** Rows re-bound to a header reachable transitively. */
  reboundTransitive: number
  /** Rows re-bound to the first defining header in preprocessor order. */
  reboundByOrder: number
  /** Rows left unresolved because no reachable header defines the name. */
  unresolvedNotReachable: number
  /** Rows whose calling file has no include record at all — the pass has no evidence, so it changes nothing. */
  noIncludeRecord: number
}

/** Languages whose `#include` graph is stored in `brain_import`. A language
 *  without an include target form has no include evidence, and treating "no
 *  imports" as "not included" would withdraw a correct binding. */
const C_HEADER_LANGUAGES = ["c", "cpp", "objective-c"] as const

/** Header-ish extensions, used only to RECOGNISE a declaration site (a macro
 *  may also be defined in a `.c` that is `#include`d, which is ugly and real). */
const HEADER_EXTENSIONS = new Set([".h", ".hpp", ".hh", ".hxx", ".inc", ".def", ".inl", ".ipp", ".tcc", ".c", ".cc", ".cpp", ".cxx", ".m", ".mm"])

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
 * Every spelling a stored include path may take, so it can be compared with
 * `brain_file.relative_path`. C's rule for `"..."` is "relative to the including
 * file first, then the include path"; for `<...>` it is the include path only.
 * The store does not record which form was written, so all the resolvable
 * spellings are tried and the first that names a real project file wins.
 */
export function includePathCandidates(includePath: string, includingFileRelPath: string): string[] {
  const raw = includePath.trim().replace(/\\/g, "/")
  if (raw === "") return []
  const out: string[] = []
  const push = (p: string) => {
    const norm = normalizeSegments(p)
    if (norm && !out.includes(norm)) out.push(norm)
  }
  if (raw.startsWith("/")) {
    // An absolute system path cannot name a project file; the basename is the
    // only chance, and it is a NAME — so it is deliberately not offered.
    return out
  }
  const dir = dirname(includingFileRelPath)
  if (dir !== "") push(`${dir}/${raw}`) // relative to the including file
  push(raw) // project-root relative, which is how the analyzers store a quoted include
  return out
}

interface Reachable {
  fileId: string
  relativePath: string
  /** 1 = directly included by the translation unit; >1 = reached through another header. */
  depth: number
  /** Preprocessor order: depth-1 includes in written order, then deeper ones. */
  order: number
}

interface EdgeRow {
  relId: string
  sourceFileId: string | null
  sourceRelPath: string | null
  targetName: string
  targetSymbolId: string | null
}

/**
 * Re-bind C-family macro references through the include graph.
 *
 * Runs AFTER every name-resolution strategy and BEFORE the cross-file /
 * cross-language markers, so those markers are computed from THIS binding rather
 * than from the guess it replaced. Idempotent: the include graph is a fact, so a
 * second run re-derives the same answer.
 */
export function applyMacroIncludeBinding(
  rawDb: RawDb,
  projectId: string,
  logger: { warn: (msg: string, data?: Record<string, any>) => void } = log,
): MacroIncludeBindingOutcome {
  const outcome: MacroIncludeBindingOutcome = {
    scanned: 0,
    reboundDirect: 0,
    reboundTransitive: 0,
    reboundByOrder: 0,
    unresolvedNotReachable: 0,
    noIncludeRecord: 0,
  }

  const langList = C_HEADER_LANGUAGES.map((l) => `'${l}'`).join(",")

  // ── Every macro definition in the project, keyed by name. One query, so a
  // candidate set is a map lookup rather than a query per edge.
  const macroSymbols = new Map<string, Map<string, string>>() // name -> fileId -> symbolId
  try {
    const defs = rawDb
      .prepare(
        `SELECT s.name AS name, s.file_id AS fileId, s.id AS symbolId
           FROM brain_symbol s
          WHERE s.project_id = ? AND lower(s.symbol_type) = 'macro'
          ORDER BY COALESCE(s.line_start, 0) ASC, s.id ASC`,
      )
      .all(projectId) as Array<{ name: string; fileId: string; symbolId: string }>
    for (const d of defs) {
      const byFile = macroSymbols.get(d.name) ?? new Map<string, string>()
      // First definition in a file wins: a redefinition is the later one for the
      // preprocessor only inside conditional regions this pass cannot evaluate.
      if (!byFile.has(d.fileId)) byFile.set(d.fileId, d.symbolId)
      macroSymbols.set(d.name, byFile)
    }
  } catch (err: any) {
    logger.warn("macro include binding skipped (definitions unreadable)", { error: err?.message })
    return outcome
  }
  if (macroSymbols.size === 0) return outcome

  // ── The population: C-family edges whose TARGET NAME is a macro, resolved or
  // not. An unresolved row is included on purpose: a name pass that left it
  // alone may simply have had no evidence, while the include graph does.
  let rows: EdgeRow[]
  try {
    rows = rawDb
      .prepare(
        `SELECT r.id AS relId,
                ss.file_id AS sourceFileId,
                sf.relative_path AS sourceRelPath,
                COALESCE(ts.name, r.target_external) AS targetName,
                r.target_symbol_id AS targetSymbolId
           FROM brain_relationship r
           LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
           LEFT JOIN brain_file sf ON sf.id = ss.file_id
           LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id
          WHERE r.project_id = ?
            AND r.relationship_type IN ('calls', 'references', 'uses')
            AND sf.id IS NOT NULL
            AND lower(COALESCE(sf.language, '')) IN (${langList})
            AND (lower(COALESCE(ts.symbol_type, '')) = 'macro'
                 OR (r.target_symbol_id IS NULL AND r.target_external IS NOT NULL))`,
      )
      .all(projectId) as EdgeRow[]
  } catch (err: any) {
    logger.warn("macro include binding skipped (population unreadable)", { error: err?.message })
    return outcome
  }
  if (rows.length === 0) return outcome

  // ── The include graph, per FILE. `brain_import` is the authoritative record:
  // every C/C++ analyzer writes a row per `preproc_include`, carrying the path
  // and its line — which is the include ORDER this pass needs.
  const includesByFile = new Map<string, Array<{ importPath: string; line: number }>>()
  const includesOf = (fileId: string) => {
    const cached = includesByFile.get(fileId)
    if (cached) return cached
    let list: Array<{ importPath: string; line: number }> = []
    try {
      list = rawDb
        .prepare(
          `SELECT import_path AS importPath, COALESCE(line_number, 0) AS line
             FROM brain_import
            WHERE file_id = ?
            ORDER BY COALESCE(line_number, 0) ASC, import_path ASC`,
        )
        .all(fileId) as Array<{ importPath: string; line: number }>
    } catch {
      list = []
    }
    includesByFile.set(fileId, list)
    return list
  }

  // fileId -> relative path, and relative path -> fileId, for include resolution.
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
  /**
   * Basename -> project file ids, for the `-I` fallback. Built once per pass.
   *
   * C and C++ write `#include "precomp.h"` and let the COMPILER's include path find
   * it; the index does not store `-I`, so `includePathCandidates` correctly returns
   * nothing for a bare basename. Refusing the basename outright is what made the whole
   * macro chain unreachable (ledger P2): measured on the aspnetcore corpus, 36,152 of
   * 37,652 stored includes are bare basenames, so the walk died at depth 1 for the
   * majority of translation units and every macro behind a precompiled header was
   * declared `declaration-not-reachable-from-this-translation-unit` — including the
   * `DBGERROR_HR` call family this product's cross-language claim is about.
   */
  const idsByBasename = new Map<string, string[]>()
  {
    for (const [rel, id] of idByRelPath) {
      const base = rel.slice(rel.lastIndexOf("/") + 1).toLowerCase()
      const list = idsByBasename.get(base)
      if (list) list.push(id)
      else idsByBasename.set(base, [id])
    }
  }
  /** Every project file a stored include specifier could name, in preference
   *  order: path-resolved candidates first, then the `-I` basename candidates.
   *
   *  A bare `#include "precomp.h"` is resolved by the COMPILER's include path, which
   *  the index does not store. It is common for several files to share that basename
   *  (measured: `precomp.h` in this corpus exists twice), so returning only the UNIQUE
   *  case dropped the entire chain rooted at such a header — which is where most C++
   *  translation units get their macros from. Every candidate is explored instead, and
   *  the ambiguity is DECLARED by the `first-order` tier rather than being resolved by
   *  a silent preference. */
  const resolveIncludes = (importPath: string, sourceRelPath: string): string[] => {
    const out: string[] = []
    for (const candidate of includePathCandidates(importPath, sourceRelPath)) {
      const id = idByRelPath.get(candidate)
      if (id && !out.includes(id)) out.push(id)
    }
    if (out.length > 0) return out
    const raw = importPath.trim().replace(/\\/g, "/")
    if (raw === "" || raw.startsWith("/")) return out
    const base = raw.slice(raw.lastIndexOf("/") + 1).toLowerCase()
    if (base === "") return out
    for (const id of idsByBasename.get(base) ?? []) if (!out.includes(id)) out.push(id)
    return out
  }

  /** Breadth-first over the include graph, in preprocessor order. Depth-1
   *  includes are visited in written order first, then their includes, and so
   *  on — which is the order the preprocessor reaches them for a flat include
   *  list, and the closest a static reader gets without evaluating `#ifdef`. */
  const reachableCache = new Map<string, Reachable[]>()
  const reachableFrom = (sourceFileId: string): Reachable[] => {
    const cached = reachableCache.get(sourceFileId)
    if (cached) return cached
    const seen = new Set<string>()
    const out: Reachable[] = []
    const queue: Array<{ fileId: string; depth: number }> = []
    const sourceRel = relPathById.get(sourceFileId) ?? ""
    for (const inc of includesOf(sourceFileId)) {
      for (const fileId of resolveIncludes(inc.importPath, sourceRel)) {
        if (fileId === sourceFileId || seen.has(fileId)) continue
        seen.add(fileId)
        out.push({ fileId, relativePath: relPathById.get(fileId) ?? "", depth: 1, order: out.length })
        queue.push({ fileId, depth: 1 })
      }
    }
    while (queue.length > 0) {
      const cur = queue.shift()!
      if (cur.depth >= 8) continue // bounded: an include cycle is a bug in the source, not a walk
      const curRel = relPathById.get(cur.fileId) ?? ""
      for (const inc of includesOf(cur.fileId)) {
        for (const fileId of resolveIncludes(inc.importPath, curRel)) {
          if (fileId === sourceFileId || seen.has(fileId)) continue
          seen.add(fileId)
          out.push({ fileId, relativePath: relPathById.get(fileId) ?? "", depth: cur.depth + 1, order: out.length })
          queue.push({ fileId, depth: cur.depth + 1 })
        }
      }
    }
    reachableCache.set(sourceFileId, out)
    return out
  }

  const setBinding = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?,
            is_cross_file = CASE WHEN ? <> ? THEN 1 ELSE 0 END,
            confidence = ?,
            metadata = json_set(COALESCE(metadata, '{}'),
                                '$.evidenceClass', ?,
                                '$.bindingBasis', 'include-graph',
                                '$.macroBindingBasis', ?,
                                '$.bindingUnknowns', ?)
      WHERE id = ?`,
  )
  // The candidate tier. A macro whose name repeats in the project and whose
  // binding no include record can confirm is a CANDIDATE, never an edge.
  const floorNameOnly = rawDb.prepare(
    `UPDATE brain_relationship
        SET confidence = CASE WHEN confidence IS NULL OR confidence > 0.5 THEN 0.5 ELSE confidence END,
            metadata = json_set(COALESCE(metadata, '{}'),
                                '$.evidenceClass', 'inferred',
                                '$.bindingBasis', 'name-only',
                                '$.bindingUnknowns', ?)
      WHERE id = ?`,
  )
  const unbind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL,
            is_cross_file = 0,
            is_cross_language = 0,
            bridge_mechanism = NULL,
            confidence = 0,
            metadata = json_set(COALESCE(metadata, '{}'),
                                '$.evidenceClass', 'inferred',
                                '$.bindingBasis', 'include-graph',
                                '$.macroBindingBasis', 'include-graph:not-reachable',
                                '$.bindingUnknowns', ?,
                                '$.bindingPolicy', 'refused-macro-not-in-included-header')
      WHERE id = ?`,
  )

  for (const row of rows) {
    const byFile = macroSymbols.get(row.targetName)
    // Not a macro name this project defines: the include graph has nothing to
    // say, and the row keeps whatever the name pass decided.
    if (!byFile || byFile.size === 0) continue
    outcome.scanned++
    if (!row.sourceFileId || !row.sourceRelPath) continue

    // A definition in the translation unit ITSELF wins outright: the local
    // `#define` is reached before any include.
    const selfId = byFile.get(row.sourceFileId)
    if (selfId) {
      // Stamped even when the target already matches: the CONFIDENCE has to
      // track the evidence, and before this pass a locally-defined macro bound
      // by name sat at whatever the analyzer wrote (1.0 in C, 0.5 in C++, for
      // the same evidence). A row the name pass happened to get right for the
      // wrong reason is still a row with no stated evidence.
      setBinding.run(
        selfId,
        row.sourceFileId,
        row.sourceFileId,
        0.95,
        "structural",
        "include-graph:self",
        JSON.stringify(["conditional-compilation"]),
        row.relId,
      )
      if (row.targetSymbolId !== selfId) outcome.reboundDirect++
      continue
    }

    const reachable = reachableFrom(row.sourceFileId)
    if (reachable.length === 0 && includesOf(row.sourceFileId).length === 0) {
      // No include record at all: this pass has no evidence and must not
      // withdraw a binding it cannot disprove. It MUST, however, stop the
      // binding from claiming certainty — a macro name that repeats in the
      // project and is bound with no reachability evidence is a name-only
      // candidate in every language, so it is floored to the candidate tier and
      // says what it does not know. This is the J2/J3 rule made uniform: the C
      // analyzer used to write 1.0 here while the C++ analyzer wrote 0.5 for the
      // same evidence.
      if (byFile.size > 1 && row.targetSymbolId !== null) {
        floorNameOnly.run(
          JSON.stringify(["include-graph-unavailable-no-include-record"]),
          row.relId,
        )
      }
      outcome.noIncludeRecord++
      continue
    }

    // Reachable headers that define the name, in preprocessor order.
    const defining = reachable.filter((r) => byFile.has(r.fileId))

    if (defining.length === 1) {
      const only = defining[0]!
      const symbolId = byFile.get(only.fileId)!
      const depth1 = only.depth === 1
      setBinding.run(
        symbolId,
        only.fileId,
        row.sourceFileId,
        depth1 ? 0.95 : 0.9,
        depth1 ? "structural" : "usage_contextual",
        depth1 ? "include-graph:direct" : "include-graph:transitive",
        JSON.stringify(["conditional-compilation"]),
        row.relId,
      )
      if (row.targetSymbolId !== symbolId) {
        if (depth1) outcome.reboundDirect++
        else outcome.reboundTransitive++
      }
      continue
    }

    if (defining.length > 1) {
      // Several reachable headers define it. The preprocessor expands the FIRST
      // one it reaches, so preprocessor order is the answer — and because a
      // `#undef`/re-`#define` pair or a conditional region can change which one
      // that is in some build configurations, BOTH unknowns are declared.
      const first = defining[0]!
      const symbolId = byFile.get(first.fileId)!
      setBinding.run(
        symbolId,
        first.fileId,
        row.sourceFileId,
        0.85,
        "usage_contextual",
        "include-graph:first-in-preprocessor-order",
        JSON.stringify(["conditional-compilation", "multiple-reachable-definitions"]),
        row.relId,
      )
      if (row.targetSymbolId !== symbolId) outcome.reboundByOrder++
      continue
    }

    // Included headers exist, none of them defines the name.
    //
    // TWO causes, and only one of them justifies withdrawing the binding:
    //
    //   (a) NONE of this file's include paths resolved to a project file — every
    //       one is a system header (`<stdio.h>`) or a path this project does not
    //       index. The include graph is present but UNUSABLE as evidence here,
    //       because a project header the file really includes may simply be
    //       unindexed. Withdrawing on that would trade one wrong binding for a
    //       different wrong answer, so the row is floored as a candidate and the
    //       unknown is declared.
    //   (b) At least one include DID resolve to a project file, and none of the
    //       reachable headers defines the name. The graph is usable and it says
    //       the declaration is not reachable from this translation unit, so the
    //       binding is a name coincidence. Withdraw it and declare why.
    const resolvedIncludeCount = reachable.length
    if (resolvedIncludeCount === 0) {
      if (byFile.size > 1 && row.targetSymbolId !== null) {
        floorNameOnly.run(
          JSON.stringify(["include-graph-unusable-only-system-headers-indexed"]),
          row.relId,
        )
      }
      outcome.noIncludeRecord++
      continue
    }
    if (row.targetSymbolId !== null) {
      unbind.run(
        JSON.stringify(["declaration-not-reachable-from-this-translation-unit"]),
        row.relId,
      )
      outcome.unresolvedNotReachable++
    }
  }

  return outcome
}

/** Exported so a census/gate can agree with this pass about what a declaration
 *  site is, instead of restating the list. */
export function isHeaderPath(p: string): boolean {
  const i = p.lastIndexOf(".")
  return i >= 0 && HEADER_EXTENSIONS.has(p.slice(i).toLowerCase())
}

/** The languages this pass serves. */
export const MACRO_INCLUDE_LANGUAGES: readonly string[] = C_HEADER_LANGUAGES
