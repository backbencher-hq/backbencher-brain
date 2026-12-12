/**
 * A DECLARATION CANNOT CONTAIN ITSELF — and there are three kinds where that is not merely odd but
 * impossible, each with a measured population.
 *
 * ## The rule, and why it is impossibility rather than preference
 *
 * `source_symbol_id = target_symbol_id` on a containment or conformance edge asserts that a
 * declaration encloses itself. No language in the fleet can express that: enclosure is a strict
 * relation on a syntax tree, and conformance is a relation between two DIFFERENT types. Both are
 * irreflexive by construction. So a row asserting either is not a weak binding or an ambiguity to
 * settle later — it is a statement the language cannot make, and there is no evidence that repairs
 * it. That is the bar this campaign's guards are held to.
 *
 * ## The three kinds, and the evidence for each
 *
 * `contains` — a declaration containing itself. MEASURED on code files only (JSON and YAML sources
 * are excluded: their self-`contains` rows are a different question about document structure, and
 * on the C store 1,701 of 1,723 are json):
 *
 *     kotlin 405 (385 constructors + 20 properties) · c 21 · dart 2 · java 2 · typescript 1
 *
 * A CONSTRUCTOR containing itself is the sharpest case: `TestDb|constructor` appears as both ends at
 * the same symbol, which the grammar physically cannot produce.
 *
 * `implements` — a type satisfying an interface it IS. Irreflexive: conformance is declared between
 * two types, and `enum Error: Swift.Error` in Swift means the PLATFORM protocol `Swift.Error`, not
 * the local `Error`. MEASURED:
 *
 *     typescript 62 · swift 5 · dart 4
 *
 * The Swift 5 are all `enum Error: Swift.Error` — five separate local enums each declaring that they
 * conform to a protocol whose name collides with their own. Verified at source:
 * `ParameterEncoding.swift:247 public enum Error: Swift.Error`.
 *
 * `extends` — a type extending itself. MEASURED: typescript 2.
 *
 * ## What is deliberately NOT refused
 *
 * `instantiates` self-edges are NOT impossible and are left alone: a factory type may legitimately
 * construct an instance of itself, and the row `Foo -> Foo` for a static factory is a real edge.
 * There are 1,299 of them in the fleet (typescript 373, java 245, dart 59, go 59, kotlin 24, swift
 * 21) and refusing them would delete legitimate structure. This is the same discipline the override
 * guard applies when it declines to extend to `extends` in Scala, where a self-edge is a SELF-TYPE
 * ANNOTATION rather than a defect.
 *
 * ## Idempotent and additive
 *
 * Only bounded rows are examined; each withdrawal writes a named policy, so the row becomes a
 * DECISION rather than a gap. A second run withdraws 0.
 */

export interface ReflexiveEdgeResult {
  /** Rows examined: bound self-edges on the refused kinds. */
  scanned: number
  /** Rows withdrawn. */
  withdrawn: number
  /** Rows skipped because a policy already decided them. */
  alreadyDecided: number
  /** Per-kind counts, so a report can name which rule fired. */
  byKind: Record<string, number>
}

/** Kinds whose edges are irreflexive BY LANGUAGE FACT. `instantiates` is absent on purpose. */
export const REFUSED_REFLEXIVE_KINDS = ["contains", "implements", "extends"] as const

/** The refusal marker. One policy for the class; `refusedReflexiveKind` names which. */
export const REFLEXIVE_EDGE_POLICY = "refused-reflexive-edge"

/** Source languages whose files are CODE. A JSON/YAML document's self-containment is not this rule. */
const CODE_LANGUAGES = [
  "kotlin", "java", "c", "cpp", "csharp", "go", "rust", "ruby", "python", "swift",
  "typescript", "tsx", "javascript", "jsx", "dart", "scala", "clojure", "elixir",
  "php", "perl", "lua", "r", "julia", "haskell", "fsharp", "erlang", "groovy",
  "solidity", "powershell", "bash", "zig", "nim", "objc", "protobuf", "hcl", "sql",
]

export function applyReflexiveEdgeRefusal(
  rawDb: any,
  projectId: string,
): ReflexiveEdgeResult {
  const out: ReflexiveEdgeResult = { scanned: 0, withdrawn: 0, alreadyDecided: 0, byKind: {} }

  const kindPlaceholders = REFUSED_REFLEXIVE_KINDS.map(() => "?").join(",")
  const langPlaceholders = CODE_LANGUAGES.map(() => "?").join(",")

  /**
   * One statement selects every candidate, carrying the policy test so an already-decided row is
   * counted rather than re-withdrawn. The language gate is on the SOURCE file: the row's claim is
   * about two declarations in one code file, so a document kind is a different rule.
   */
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.relationship_type AS kind,
              CASE WHEN json_extract(r.metadata, '$.bindingPolicy') IS NOT NULL THEN 1 ELSE 0 END AS already
         FROM brain_relationship r
         JOIN brain_symbol s ON s.id = r.source_symbol_id
         JOIN brain_file   f ON f.id = s.file_id
        WHERE r.project_id = ?
          AND r.target_symbol_id IS NOT NULL
          AND r.source_symbol_id = r.target_symbol_id
          AND r.relationship_type IN (${kindPlaceholders})
          AND lower(COALESCE(f.language, '')) IN (${langPlaceholders})`,
    )
    .all(projectId, ...REFUSED_REFLEXIVE_KINDS, ...CODE_LANGUAGES) as Array<{
    id: string
    kind: string
    already: number
  }>

  const unbind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL, is_cross_file = 0,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', ?,
              '$.refusedReflexiveKind', ?,
              '$.reasonCode', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )

  for (const r of rows) {
    out.scanned++
    if (r.already) { out.alreadyDecided++; continue }
    const kind = String(r.kind)
    const reason =
      kind === "contains"
        ? "a-containment-edge-asserts-lexical-enclosure-and-a-declaration-cannot-enclose-itself"
        : kind === "implements"
          ? "a-conformance-edge-joins-two-different-types-and-a-type-cannot-conform-to-itself"
          : "an-inheritance-edge-joins-two-different-types-and-a-type-cannot-extend-itself"
    const info = unbind.run(REFLEXIVE_EDGE_POLICY, kind, reason, r.id, projectId)
    if (Number(info?.changes ?? 0) > 0) {
      out.withdrawn++
      out.byKind[kind] = (out.byKind[kind] ?? 0) + 1
    }
  }

  return out
}
