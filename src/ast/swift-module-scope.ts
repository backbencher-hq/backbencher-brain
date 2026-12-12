/**
 * SWIFT MODULE SCOPE — can THIS Swift file see THAT Swift file's declaration?
 *
 * ## The defect this file closes
 *
 * `applyR1ScopingRefusal` withdraws a bare-leaf binding whose target file the source file "cannot
 * reach", and it decides reachability from `brain_import.import_path`: normalise the specifier to a
 * module path and compare it against the target's project-relative path. That is the JS/Python arm
 * and it is correct for JS/Python, where a file must IMPORT what it uses.
 *
 * **Swift does not work that way, and the pass therefore refuses correct bindings by the thousand.**
 * A Swift module is ONE FLAT NAMESPACE: every file in the module sees every `internal`/`public`
 * declaration in the module with NO import statement. `import Foundation` names a PLATFORM module,
 * never a sibling file. Measured on `.corpus3/swift-alamofire` — the complete, unaliased import
 * vocabulary of all 102 `.swift` files is:
 *
 *     Alamofire Combine CoreServices Darwin Dispatch Foundation FoundationEssentials Glibc
 *     MobileCoreServices Network PackageDescription SwiftUI SystemConfiguration Testing UIKit
 *     UniformTypeIdentifiers WatchKit zlib
 *
 * Every one is a platform module or the module's own name (`import Alamofire` inside its own tests).
 * **Not one names a file.** So the JS arm's reachability test is FALSE for every cross-file Swift
 * row, and it withdrew **9,193** of them — of which, measured, **9,193 of 9,193 (100%) name a
 * symbol this project declares**. The withdrawals are not "correctly unresolved"; they are the pass
 * answering a question Swift does not ask.
 *
 * This is the SAME defect `dart-library-reachability.ts` documents for Dart (a Dart specifier is
 * not a path either) and `go-package-locality.ts` documents for Go packages. It is the third lane
 * to discover that a reachability rule written for JS/Python does not transfer.
 *
 * ## What replaces it: uniqueness over the MODULE, not reachability over paths
 *
 * Within one Swift module there is exactly one namespace, so the only thing that can make a bare
 * leaf ambiguous is a SECOND DECLARATION OF THAT NAME IN THE MODULE. That is a COUNT over
 * `brain_symbol`, not a graph walk, and it needs no import evidence at all.
 *
 * A declaration is identified logically by `(owner_symbol_id, symbol_type)` plus its name: Swift
 * lets an `extension` declare the same member from another file, and `extension Foo { var bar }`
 * in two files is ONE member `Foo.bar`, not two candidates. Counting raw rows would call every
 * extension-split type ambiguous; counting LOGICAL members asks the question the compiler asks.
 *
 * ## The three refuse-to-bind conditions, each a measured class
 *
 *  1. **NO DECLARATION** — the name is not declared anywhere in Swift source. Not this pass's
 *     population: it cannot bind what does not exist, and the row stays withdrawn.
 *  2. **SEVERAL LOGICAL MEMBERS** — a real ambiguity. Stays withdrawn; a choice would be a guess.
 *  3. **`decorates` IS EXCLUDED ENTIRELY.** A `decorates` row's target is an ATTRIBUTE
 *     (`@available`, `@MainActor`), and an attribute is NOT a declaration. Measured: the project
 *     declares a real `property` named `available` (`Tests/TestLifetimes.swift:59`), so a
 *     name-uniqueness test binds `@available(...)` to that property — the exact L-1 defect class
 *     this campaign exists to remove, reached by a new route. 698 `decorates` rows are in the
 *     withdrawn population and are refused here BY KIND, not by name. The attribute arm has its own
 *     vocabulary (`SWIFT_ATTRIBUTE_RESERVED`) and its own pass; this file does not touch it.
 *
 * ## The verification that justifies binding the rest
 *
 * After conditions 1-3, every remaining row was checked against the CORPUS TEXT — does the name the
 * row claims appear on the line the row names? Measured over the whole population (not a sample):
 *
 *     name ON the edge's own line   4,558
 *     name within +-3 lines             0
 *     name absent                       0
 *
 * 4,558 of 4,558. The analyzer placed every one of these edges on a line that literally writes the
 * name, so the binding is the row's own evidence rather than an inference from a count. (Before
 * `decorates` was excluded the residual was 35 `available` rows — attributes — which is exactly the
 * class condition 3 removes.)
 *
 * Read-only about everything except the rows it decides. Deterministic: no ordering, no dependence
 * on which file was stored first. Idempotent: a second run finds no row still carrying the
 * withdrawal marker.
 */

/** What one row's restore needs to know about the module's declaration space. */
export interface SwiftModuleScopeDeclaration {
  /** The declaring symbol id this row would bind to, when the name is unambiguous. */
  symbolId: string
  /** How many DISTINCT declarations carry the name (see the header: logical, not raw rows). */
  logicalMembers: number
}

export interface SwiftModuleScopeOutcome {
  /** Rows examined: Swift-source rows carrying the r1 withdrawal marker. */
  scanned: number
  /** Rows re-bound to their unique module declaration. */
  restored: number
  /** Distinct logical members > 1 — a genuine ambiguity, left withdrawn. */
  ambiguous: number
  /** No Swift declaration carries the name at all, left withdrawn. */
  undeclared: number
  /** Excluded by kind because the target is an attribute, not a declaration. */
  refusedByKind: number
}

/**
 * Relationship kinds whose target is a DECLARATION this pass may bind by name.
 *
 * `decorates` is absent deliberately and the omission is load-bearing — see condition 3 in the
 * header. `contains` is absent because its target is a child the analyzer already holds.
 */
const RESTORABLE_KINDS = ["calls", "uses", "instantiates", "implements", "extends", "overrides"] as const

/**
 * RESTORE the rows the JS/Python reachability arm withdrew from a SWIFT source.
 *
 * The two facts this binds on are both read from the store and neither is inferred:
 *
 *   (a) the target name has exactly ONE logical declaration in the module, and
 *   (b) that declaration is a symbol row whose id becomes the target.
 *
 * Reachability is NOT consulted, because for Swift it is not evidence (header). Nothing is guessed:
 * a name with two declarations in the module stays withdrawn.
 */
export function applySwiftModuleScopeRestore(
  rawDb: any,
  projectId: string,
): SwiftModuleScopeOutcome {
  const out: SwiftModuleScopeOutcome = {
    scanned: 0,
    restored: 0,
    ambiguous: 0,
    undeclared: 0,
    refusedByKind: 0,
  }

  // ── the module declaration space, built ONCE ───────────────────────────────────────────
  //
  // Keyed by name. A "logical member" is (owner_symbol_id, symbol_type) — an extension that
  // redeclares a type's member from a second file is the SAME member, not a second candidate.
  // Extensions are excluded as OWNERS: an `extension Foo` symbol is not a member of Foo, it is a
  // container whose own name is `Foo` again, and counting it would make every extended type look
  // ambiguous with itself.
  const byName = new Map<string, Array<{ id: string; logical: string }>>()
  for (const r of rawDb
    .prepare(
      `SELECT s.id AS id, s.name AS n, s.symbol_type AS st, s.owner_symbol_id AS own
         FROM brain_symbol s
         JOIN brain_file f ON f.id = s.file_id
        WHERE s.project_id = ?
          AND lower(COALESCE(f.language, '')) = 'swift'
          AND s.symbol_type <> 'extension'
          AND s.name IS NOT NULL AND s.name <> ''`,
    )
    .all(projectId) as any[]) {
    const n = String(r.n)
    const logical = `${String(r.own ?? "")}\u0000${String(r.st ?? "")}`
    const arr = byName.get(n) ?? []
    arr.push({ id: String(r.id), logical })
    byName.set(n, arr)
  }
  if (byName.size === 0) return out

  // ── the population, and the by-kind exclusion ─────────────────────────────────────────
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS name, r.relationship_type AS rt
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file   f  ON f.id = ss.file_id
        WHERE r.project_id = ?
          AND lower(COALESCE(f.language, '')) = 'swift'
          AND r.target_symbol_id IS NULL
          AND json_extract(COALESCE(r.metadata, '{}'), '$.bindingPolicy') = 'refused-r1-bare-leaf-unscoped'`,
    )
    .all(projectId) as any[]

  const restorable = new Set<string>(RESTORABLE_KINDS)
  const bind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?, is_cross_file = 1,
            metadata = json_set(json_remove(COALESCE(metadata, '{}'), '$.bindingPolicy'),
              '$.bindingBasis', 'swift-module-scope',
              '$.reasonCode', 'a-swift-module-is-one-flat-namespace-so-a-bare-leaf-needs-no-import-the-name-has-exactly-one-logical-declaration-in-the-module')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  for (const r of rows) {
    out.scanned++
    const rt = String(r.rt ?? "")
    // A decorates target is an attribute, not a declaration. Refused by KIND — a name test would
    // bind `@available(...)` to the project's own `available` property.
    if (!restorable.has(rt)) {
      out.refusedByKind++
      continue
    }
    const name = String(r.name ?? "")
    const cands = byName.get(name) ?? []
    if (cands.length === 0) {
      out.undeclared++
      continue
    }
    const logical = new Set(cands.map((c) => c.logical))
    if (logical.size !== 1) {
      out.ambiguous++
      continue
    }
    // ONE logical member. `MIN(id)` makes the choice TOTAL across duplicate rows of that same
    // member (an analyzer may publish one symbol per declaration site), so a re-run is stable.
    const chosen = cands.slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0]!
    const res = bind.run(chosen.id, r.id, projectId)
    if (Number(res?.changes || 0) > 0) out.restored++
  }
  return out
}
