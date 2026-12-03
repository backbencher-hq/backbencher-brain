// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the project-stats engine: SQL aggregates for files, lines, symbols, relationships and coupling edges, plus a per-language breakdown.
// WHICH TOOL IT SERVES — bb_analyze (mutability read, requiresIndex true, modes
//   stats).
// WHY IT IS SHAPED THIS WAY — one number must not carry two meanings: relationships is every row, callEdges is the declared coupling types, and avgComplexity states its own denominator.
// WHERE ITS EVIDENCE LIVES — docs/tools/bb_analyze.md, docs/BB_ANALYZE.md, validation/tools/bb_analyze/**;
//   gates: npx tsx script/m13/verify-analyze-modes.ts, npx tsx script/verify-analyze.ts.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/mcp/tools/bb_analyze/handler.ts,
//   script/tool-docs/curation/bb_analyze.ts, and the gates named above.
// CONTRACTS IT MUST NOT BREAK — declared bounds, declared absence, freshness flags,
//   the read/write boundary, and the no-regex policy (validation/tools/regex-allowlist.json).
// ─────────────────────────────────────────────────────────────────────────────

import { BrainDatabase } from "../../brain/database"
import type { ProjectID } from "../../project/schema"
import type { ProjectStats } from "../contracts"
import { makeProvenance } from "../evidence"

type AggregateRow = {
  files: number | null
  linesOfCode: number | null
  avgFileSize: number | null
  symbols: number | null
  avgComplexity: number | null
  relationships: number | null
  testFiles: number | null
  productionFiles: number | null
  toolingFiles: number | null
  symbolsWithComplexity: number | null
  callEdges: number | null
}

type LanguageRow = { language: string; files: number; linesOfCode: number; symbols: number }

const ENGINE = "project-stats@intelligence"
const ENGINE_VERSION = "m10.05"

/** The relationship types that represent a dependency between two program
 *  elements. `exports` and `contains` are index bookkeeping, not dependency
 *  edges, and counting them inflated the coupling figure by 1.20x on
 *  backbencher-brain/src and 1.29x on commander. Declared here so the two
 *  numbers in this report can never be confused for one another again. */
export const COUPLING_RELATIONSHIP_TYPES = [
  "calls", "instantiates", "references", "uses", "imports", "extends", "implements",
  // EXTENDED 2026-10-18 (canonical vocabulary). These are real couplings and leaving them out
  // UNDER-reports the metric with no disclosure: `renders` is a component-to-component dependency,
  // `mixes_in` composes a supertype, `decorates` is a dependency on the decorator, and `part_of` is
  // a compilation-unit inclusion (module-level coupling, like imports). The two copies of this
  // constant are a known duplication; both are updated here and in the same words.
  "renders", "decorates", "mixes_in", "part_of",
] as const

/** A file with no recorded language is reported as "unknown" rather than
 *  dropped: an unclassified file is a fact about the project, and hiding it
 *  makes the breakdown look complete when it is not. */
const UNKNOWN = "unknown"

export async function getProjectStats(projectId: ProjectID): Promise<ProjectStats> {
  const raw = await BrainDatabase.getRawInstance(projectId)
  const placeholders = COUPLING_RELATIONSHIP_TYPES.map(() => "?").join(",")
  const row = raw
    .prepare(
      `
    SELECT
      (SELECT COUNT(*) FROM brain_file WHERE project_id = ?) AS files,
      (SELECT COALESCE(SUM(line_count), 0) FROM brain_file WHERE project_id = ?) AS linesOfCode,
      (SELECT COALESCE(AVG(size_bytes), 0) FROM brain_file WHERE project_id = ?) AS avgFileSize,
      (SELECT COUNT(*) FROM brain_symbol WHERE project_id = ?) AS symbols,
      (SELECT COALESCE(AVG(complexity), 0) FROM brain_symbol WHERE project_id = ?) AS avgComplexity,
      (SELECT COUNT(*) FROM brain_relationship WHERE project_id = ?) AS relationships,
      (SELECT COUNT(*) FROM brain_file WHERE project_id = ? AND COALESCE(is_test_file,0) = 1) AS testFiles,
      -- ── W16: "NOT A TEST" IS NOT "PRODUCTION" ────────────────────────────
      --
      -- This counted every file that is not flagged as a test, so this repository's
      -- MEASUREMENT SCAFFOLDING was published as product code: 4,649 of the 5,880 indexed
      -- TypeScript files live under script/ and 863 under validation/, and the tool
      -- called all of them production. Every "top call target", "orphan" and "complexity
      -- hotspot" list inherits that and becomes dominated by the harness.
      --
      -- productionFiles keeps its definition (not-a-test) so no existing reader changes
      -- meaning, and the distinction is published BESIDE it: a file whose path segment is
      -- script/, script*/ , validation/ or validation*/ is tooling. Both numbers are given,
      -- so a reader can see the ratio that the single number hid.
      (SELECT COUNT(*) FROM brain_file WHERE project_id = ? AND COALESCE(is_test_file,0) = 0) AS productionFiles,
      (SELECT COUNT(*) FROM brain_file f WHERE f.project_id = ? AND COALESCE(f.is_test_file,0) = 0
         AND (
           LOWER(f.relative_path) LIKE 'script/%' OR LOWER(f.relative_path) LIKE 'scripts/%'
           OR LOWER(f.relative_path) LIKE '%/script/%' OR LOWER(f.relative_path) LIKE '%/scripts/%'
           OR LOWER(f.relative_path) LIKE 'validation/%' OR LOWER(f.relative_path) LIKE '%/validation/%'
           OR LOWER(f.relative_path) LIKE 'test/%' OR LOWER(f.relative_path) LIKE '%/test/%'
         )
      ) AS toolingFiles,
      (SELECT COUNT(*) FROM brain_symbol WHERE project_id = ? AND complexity IS NOT NULL) AS symbolsWithComplexity,
      (SELECT COUNT(*) FROM brain_relationship WHERE project_id = ? AND relationship_type IN (${placeholders})) AS callEdges
  `,
    )
    // W16: the tooling subquery adds one more `project_id` bind. Listed per placeholder so
    // a mismatch is a type error rather than a runtime "too few parameter values".
    .get(
      projectId, // files
      projectId, // linesOfCode
      projectId, // avgFileSize
      projectId, // symbols
      projectId, // avgComplexity
      projectId, // relationships
      projectId, // testFiles
      projectId, // productionFiles
      projectId, // toolingFiles  <- W16
      projectId, // symbolsWithComplexity
      projectId, // callEdges
      ...COUPLING_RELATIONSHIP_TYPES,
    ) as AggregateRow

  // A per-language breakdown, because "what is this project written in?" is
  // the first question asked of a code index over a polyglot repository, and
  // the answer used to be unrepresentable — bb_analyze mode=stats on a
  // six-language corpus had no field for it. One grouped query, not N+1.
  const languages = (
    raw
      .prepare(
        `SELECT COALESCE(NULLIF(LOWER(f.language), ''), '${UNKNOWN}') AS language,
                COUNT(f.id) AS files,
                COALESCE(SUM(f.line_count), 0) AS linesOfCode,
                COALESCE(SUM(s.sym_count), 0) AS symbols
         FROM brain_file f
         LEFT JOIN (
           SELECT file_id, project_id, COUNT(*) AS sym_count
           FROM brain_symbol
           WHERE project_id = ?
           GROUP BY file_id, project_id
         ) s ON s.file_id = f.id AND s.project_id = f.project_id
         WHERE f.project_id = ?
         GROUP BY language
         ORDER BY files DESC, language ASC`,
      )
      .all(projectId, projectId) as LanguageRow[]
  ).map((l) => ({ ...l, files: Number(l.files), linesOfCode: Number(l.linesOfCode), symbols: Number(l.symbols) }))

  return {
    files: Number(row.files ?? 0),
    linesOfCode: Number(row.linesOfCode ?? 0),
    avgFileSize: Number(row.avgFileSize ?? 0),
    // The unit the column is measured in. `size_bytes` is bytes; the field was
    // published as a bare "avgFileSize" with no unit anywhere in the payload.
    avgFileSizeUnit: "bytes",
    symbols: Number(row.symbols ?? 0),
    // How many symbols actually carry a complexity measurement. `avgComplexity`
    // is a SQLite AVG, which SKIPS nulls — so its denominator is this number,
    // not `symbols`, and the two differ the moment any symbol is unmeasured.
    symbolsWithComplexity: Number(row.symbolsWithComplexity ?? 0),
    avgComplexity: Number(row.avgComplexity ?? 0),
    relationships: Number(row.relationships ?? 0),
    callEdges: Number(row.callEdges ?? 0),
    couplingRelationshipTypes: [...COUPLING_RELATIONSHIP_TYPES],
    testFiles: Number(row.testFiles ?? 0),
    productionFiles: Number(row.productionFiles ?? 0),
    // W16: the part of `productionFiles` that is measurement/verification scaffolding
    // (`script/`, `validation/`, `test/`) rather than shipped code. Published as its own
    // field because a single "not a test" count made a 93.7%-scaffolding corpus look like
    // product source, and every ranking downstream inherited it.
    toolingFiles: Number(row.toolingFiles ?? 0),
    productionCodeFiles: Number(row.productionFiles ?? 0) - Number(row.toolingFiles ?? 0),
    languages,
    projectId,
    provenance: makeProvenance({
      evidenceClass: "indexed",
      engine: ENGINE,
      engineVersion: ENGINE_VERSION,
      projectId,
      source: "brain_file+brain_symbol+brain_relationship",
      limitations: [
        "Aggregates are over indexed rows only; unindexed sources are not counted.",
        // W25: this string said "non-blank lines, not physical lines" and the
        // STORE contradicted it. Measured twice, on five files this lane never
        // edited, `line_count` equals the physical count and not the non-blank
        // one: engine.ts 3,040 vs 2,870 non-blank, doctor.ts 806 vs 768,
        // brain/semantic/engine.ts 592 vs 551, edit-engine.ts 2,741 vs 2,627,
        // verify-engine.ts 132 vs 106. Both reads returned identical values.
        // So the CODE's honesty string was the false side; it is corrected to
        // the measurement (the ledger W1 fix made the column a physical count).
        "linesOfCode sums brain_file.line_count, which is the file's PHYSICAL line count — every line on disk, blank and comment lines included.",
        `avgComplexity is averaged over the ${Number(row.symbolsWithComplexity ?? 0)} symbols that carry a complexity measurement, not over all ${Number(row.symbols ?? 0)} symbols.`,
        "A test file is one brain_file.is_test_file=1, set by src/ast/test-classification.ts; a project whose tests are not recognisable counts as having none.",
      ],
    }),
  }
}
