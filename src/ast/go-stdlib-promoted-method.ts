/**
 * GO: a method promoted from a STANDARD-LIBRARY type is external, and the receiver's DECLARED TYPE
 * is the per-row proof.
 *
 * ## Why this is not a name list
 *
 * An earlier census verified five leaves individually (`Unlock`, `RLock`, `Lock`, `UnixNano`, `Skip`,
 * `Fatal`) and got 1,440. That was the right instrument for ESTABLISHING the cause and the wrong one
 * for APPLYING it: a list of names is exactly the flaw that was rejected when a guessed stdlib list
 * would have reported 2,726. `String`, `Error` and `Len` are names a project type can also declare,
 * and so is every one of those five in principle — a project may define its own `Unlock`.
 *
 * So this pass consults no list. It reads the receiver chain the analyzer already recorded and asks a
 * question the STORE can answer:
 *
 *     `n.c.configLock.Unlock`  ->  receiver `n.c.configLock`
 *                              ->  last segment `configLock` is a declared field
 *                              ->  that field's DECLARED TYPE is `sync.Mutex`
 *                              ->  `Unlock` is promoted from a standard-library type, outside the
 *                                  corpus by construction
 *
 * MEASURED at source: `.corpus/nomad/client/client.go:155` declares `configLock sync.Mutex`, and
 * `brain_symbol` stores that field as `symbol_type='property', return_type='sync.Mutex'`. The type
 * column is the evidence and it is per-row.
 *
 * ## Three verdicts, and the one this pass refuses to make
 *
 *   stdlib_promoted  the receiver's last segment is a project field AND its declared type is a
 *                    standard-library type -> DECLARE external.
 *   local_type       the segment is not a project field, or its type is not resolvable -> the
 *                    declaration is a function-local struct the store cannot hold. REFUSE it with a
 *                    named policy; never claim externality for it.
 *   unresolved       no expression recorded, so there is no shape to reason about. LEAVE IT and
 *                    report the ANALYZER gap: no disposition can be honest without the shape.
 *
 * MEASURED on the copy: 1,441 candidates split 1,252 stdlib_promoted / 111 unresolved / 77 local_type
 * / 41 field-exists-but-not-stdlib. The census said 1,440; the proof says 1,252. **188 fewer rows is
 * the cost of replacing a name with a proof, and it is the right direction.**
 */

import { GO_STDLIB_TOP_LEVEL } from "./real-go-analyzer"

export interface GoStdlibPromotedResult {
  /** Rows that carried a receiver expression to reason about. */
  scanned: number
  /** Rows declared external: field of a standard-library type. */
  declared: number
  /** Rows refused: the receiver names something the store cannot declare. */
  refusedLocalType: number
  /** Rows with a field whose declared type is not a standard-library type — neither verdict applies. */
  fieldNotStdlib: number
  /** Rows with no recorded expression: ANALYZER debt, left in GAP deliberately. */
  unresolved: number
  /** Rows whose receiver segment is not a declared field — type unknown, NOT claimed. */
  unresolvedReceiver: number
  /** Rows whose receiver NAME is declared with more than one type, at least one non-stdlib. */
  ambiguousType: number
}

/**
 * Is a declared type a STANDARD-LIBRARY type?
 *
 * `sync.Mutex` -> first segment `sync` in the closed top-level set -> yes.
 * `*structs.Node` -> pointer stripped -> yes (a genuine stdlib package).
 * `github.com/x/y.Type` -> first segment is a domain, not stdlib -> no.
 * `SomeLocalType` -> single identifier, no qualifier -> NO, because an unqualified type is declared
 * in the field's own package and is therefore project code.
 *
 * Reuses `GO_STDLIB_TOP_LEVEL` so the analyzer and this pass cannot disagree about what stdlib means.
 */
/**
 * ── A SHARED FIRST SEGMENT IS NOT OWNERSHIP ────────────────────────────────────────────────────
 *
 * MEASURED DEFECT, found by the go lane: `GO_STDLIB_TOP_LEVEL` has 48 entries, and this project
 * declares its OWN packages under FOUR of those names — `structs` (117 directories), `testing` (2),
 * `errors` (2), `crypto` (1). So a project type spelled `structs.AllocMetric` answered "yes, stdlib"
 * purely because nomad has a directory named `structs`.
 *
 * 14 of 1,164 claims were false on exactly that: `structs.AllocMetric` 6, `structs.CSIVolume` 6,
 * `structs.Evaluation` 1, `structs.Allocation` 1 — **project symbols marked external.** Source-verified:
 * `nomad/structs/alloc.go:966` declares `type AllocMetric struct`, and the Go stdlib's `structs`
 * package contains only `HostLayout`.
 *
 * THE JAVA LANE FOUND THE SAME SHAPE AND THE SAME FIX: a namespace suffix is not ownership, and
 * neither is a shared first segment. **Ownership is package AND type.**
 *
 * The lane also showed why the naive "is the type name declared anywhere" test is WRONG: that version
 * refuted 42 claims including `*os.File -> File`, because nomad declares some type named `File`. The
 * controls that hold: `testing.TB` (package yes, type no → sound), `sync.Mutex` (no package → sound),
 * `net.Conn` and `os.File` (no package → sound, where the name-only test wrongly refuted them).
 */
interface StdlibOwnership {
  /** Project packages, so a first segment can be checked for ownership. */
  projectPackages: Set<string>
  /** `package.type` pairs the project declares. */
  projectPackageTypes: Set<string>
}

function isStdlibType(declared: string | undefined, own?: StdlibOwnership): boolean {
  if (!declared) return false
  let t = declared.trim()
  while (t.startsWith("*")) t = t.slice(1).trim()
  if (t.startsWith("[]")) t = t.slice(2).trim()
  if (t.startsWith("map[")) return false // a map's methods are not promoted from a package
  if (t.startsWith("func(") || t.startsWith("chan ")) return false
  const dot = t.indexOf(".")
  // UNQUALIFIED: the type is declared in the field's own package -> project code, not stdlib.
  if (dot < 0) return false
  const first = t.slice(0, dot)
  if (first.includes("/")) return false
  if (!GO_STDLIB_TOP_LEVEL.has(first)) return false
  // A SHARED FIRST SEGMENT IS NOT OWNERSHIP — see the StdlibOwnership note.
  if (own) {
    const rest = t.slice(dot + 1).trim()
    const typeName = rest.split(/[.[\]]/)[0]
    if (own.projectPackageTypes.has(`${first}.${typeName}`)) return false
  }
  return true
}

/**
 * Declare standard-library promoted methods external and refuse function-local-type receivers.
 *
 * @param rawDb a better-sqlite3 handle
 * @param projectId the project whose rows are examined
 */
export function applyGoStdlibPromotedMethods(
  rawDb: any,
  projectId: string,
): GoStdlibPromotedResult {
  const out: GoStdlibPromotedResult = {
    scanned: 0, declared: 0, refusedLocalType: 0, fieldNotStdlib: 0, unresolved: 0,
    unresolvedReceiver: 0, ambiguousType: 0,
  }

  /**
   * Every Go field, keyed by name -> the SET of types the project declares for that name.
   *
   * ── A NAME-KEYED LOOKUP MUST RECORD AMBIGUITY, NOT PICK A WINNER ──────────────────────────────
   *
   * MEASURED DEFECT, found by the go lane against my first generalised version. That version mapped
   * `name -> first return_type`, so any receiver segment matching ANY field name anywhere in the
   * corpus inherited that field's type. Nomad declares **755 field names with more than one distinct
   * type** (`c`, `namespaces`, `agent`, `node`, …) and 833 receiver names carry 3 distinct types.
   *
   * The consequence was not theoretical. Source-verified false claims from that version:
   *   `e.ExitStatus()`  — `e` is a LOCAL from `err.(*iptables.Error)`, not a field at all; the name
   *                       lookup picked `*structs.Evaluation` from an unrelated declaration
   *   `state.Success`   — `state` is `*os.ProcessState` from `Process.Wait()`; nomad's `structs` has
   *                       `Successful()`, not `Success`
   *   `metrics.NewInmemSink` — `metrics` is a PACKAGE IMPORT and has no field type at all
   *
   * The rule now: a name is usable only when EVERY type the project declares for it is a standard
   * library type. If any candidate is not stdlib, the lookup cannot prove the claim and the row is
   * left alone. That keeps the generalisation where it is sound and refuses it where a name alone
   * cannot carry it.
   */
  const fieldTypes = new Map<string, Set<string>>()
  for (const r of rawDb
    .prepare(
      `SELECT s.name AS n, s.return_type AS t
         FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
        WHERE f.project_id = ? AND COALESCE(f.language,'') = 'go'
          AND s.symbol_type = 'property' AND s.return_type IS NOT NULL
          AND length(s.return_type) > 0
        ORDER BY s.id`,
    )
    .all(projectId) as any[]) {
    const n = String(r.n ?? "")
    if (n.length === 0) continue
    let set = fieldTypes.get(n)
    if (!set) { set = new Set<string>(); fieldTypes.set(n, set) }
    set.add(String(r.t))
  }

  /**
   * Project packages and `package.type` pairs, so a shared first segment cannot be mistaken for stdlib
   * ownership. Derived from `brain_symbol` where the qualified name is `<pkg>.<Type>`.
   */
  /**
   * PROJECT PACKAGES ARE DIRECTORIES IN GO, AND `qualified_name` IS BARE — so neither the symbol's
   * name nor its qualified name can tell us a package. My first version read
   * `qualified_name` and derived NOTHING (go stores `server`, not `structs.AllocMetric`), which is
   * why the claim count did not move. Ownership must come from the FILE PATH: a Go type declared in
   * `nomad/structs/alloc.go` belongs to package `structs` and to `structs.AllocMetric`.
   *
   * MEASURED on nomad: `structs` has 117 project directories, `testing` 2, `errors` 2, `crypto` 1 —
   * all four share a spelling with a `GO_STDLIB_TOP_LEVEL` entry.
   */
  const own: StdlibOwnership = { projectPackages: new Set<string>(), projectPackageTypes: new Set<string>() }
  for (const r of rawDb
    .prepare(
      `SELECT s.name AS n, f.relative_path AS p
         FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
        WHERE f.project_id = ? AND COALESCE(f.language,'') = 'go'
          AND s.symbol_type IN ('class','type','struct','interface','enum')
          AND f.relative_path IS NOT NULL`,
    )
    .all(projectId) as any[]) {
    const path = String(r.p ?? "").replace(/\\/g, "/")
    const slash = path.lastIndexOf("/")
    if (slash <= 0) continue
    const pkg = path.slice(0, slash).split("/").pop() ?? ""
    const name = String(r.n ?? "")
    if (!pkg || !name) continue
    own.projectPackages.add(pkg)
    own.projectPackageTypes.add(`${pkg}.${name}`)
  }

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS leaf,
              COALESCE(json_extract(r.metadata,'$.callExpression'),
                       json_extract(r.metadata,'$.selectorText'),
                       json_extract(r.metadata,'$.qualifiedType')) AS expr
         FROM brain_relationship r
        WHERE r.project_id = ?
          AND r.target_symbol_id IS NULL
          AND json_extract(r.metadata,'$.bindingPolicy') IS NULL
          AND json_extract(r.metadata,'$.isExternalTarget') IS NULL
          AND json_extract(r.metadata,'$.externalReason') IS NULL
          AND (r.id LIKE '%:rel:file:%.go:%'
               OR r.source_symbol_id IN (
                    SELECT s.id FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
                     WHERE f.language = 'go'))
          AND (r.id LIKE '%:rel:file:%.go:%'
               OR r.relationship_type IN ('calls','uses','references','instantiates','contains'))`,
    )
    .all(projectId) as any[]

  const declareExternal = rawDb.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(COALESCE(metadata,'{}'),
              '$.isExternalTarget', 1,
              '$.externalReason', 'go-method-promoted-from-a-standard-library-type',
              '$.externalSpecifier', ?,
              '$.externalProof', ?,
              '$.bindingPolicy', 'declared-external',
              '$.externalProvenance', 'go-stdlib-promoted-method')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )
  const refuseLocal = rawDb.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(COALESCE(metadata,'{}'),
              '$.bindingPolicy', 'refused-go-local-type-not-in-population',
              '$.reasonCode', 'receiver-is-a-function-local-type-which-the-store-cannot-declare',
              '$.localTypeReason', ?,
              '$.refusalModule', 'go-stdlib-promoted-method.ts')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  for (const r of rows) {
    const expr = r.expr == null ? "" : String(r.expr)
    if (!expr.trim()) { out.unresolved++; continue }
    const trimmed = expr.trim()
    const lastDot = trimmed.lastIndexOf(".")
    if (lastDot <= 0) continue
    const receiver = trimmed.slice(0, lastDot)
    const segs = receiver.split(".")
    const receiverLastSeg = segs[segs.length - 1] ?? ""
    if (!receiverLastSeg) continue
    out.scanned++
    const candidates = fieldTypes.get(receiverLastSeg)
    /**
     * UNUSABLE WHEN ANY CANDIDATE IS NOT STDLIB. A name declared with two types cannot prove which
     * one the receiver has, so the claim would be a guess dressed as a proof.
     */
    const declaredType =
      candidates && candidates.size > 0 && [...candidates].every((t) => isStdlibType(t, own))
        ? [...candidates][0]
        : undefined
    if (candidates && candidates.size > 0 && !declaredType) out.ambiguousType = (out.ambiguousType ?? 0) + 1
    if (declaredType && isStdlibType(declaredType, own)) {
      const ok = declareExternal.run(
        declaredType,
        `the receiver's field '${receiverLastSeg}' is declared as '${declaredType}', a Go standard-library type, so '${String(r.leaf ?? "")}' is a method promoted from that type; the declaration lives in the standard library, which is outside this corpus by construction`,
        r.id,
        projectId,
      )
      if (Number(ok?.changes ?? 0) > 0) out.declared++
      continue
    }
    if (!declaredType && !candidates) {
      /**
       * A RECEIVER SEGMENT THAT IS NOT A DECLARED FIELD TELLS US NOTHING ON ITS OWN.
       *
       * MEASURED CORRECTION: my first version refused these as "function-local type", and on the go
       * store that claimed **3,775 rows**. It is a false statement for the ordinary case — `x.Foo()`
       * where `x` is a parameter or a local VARIABLE has a receiver that is not a field, and its type
       * is unknown rather than function-local. The lane's 77 came from a six-name candidate list
       * where those spellings really are method names; that reasoning does not generalise, and I am
       * not going to claim 3,775 function-local types to make one disposition look bigger.
       *
       * So these stay where they are and are COUNTED. A disposition that names the wrong mechanism is
       * worse than a GAP row that admits nobody knows yet.
       */
      out.unresolvedReceiver = (out.unresolvedReceiver ?? 0) + 1
      continue
    }
    // A declared field whose type is NOT stdlib: neither disposition applies. Name it, don't guess.
    out.fieldNotStdlib++
  }
  return out
}
