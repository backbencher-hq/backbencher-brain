/**
 * Member resolution through the RECEIVER'S OWNER, and through that owner's ancestors.
 *
 * ## Why this exists
 *
 * Every strategy in `storeResults`' resolution block resolves a target BY NAME:
 * `_res_qname` (exact qualified name) and `_res_name_unique` (the name is unique project-wide),
 * plus a dotted-name fallback. That is the right rule when a name identifies the thing — and it is
 * simply unavailable for a member, because a member name is not identifying: `render` is a method on
 * many classes at once and `_res_name_unique` therefore declines every one of them. The php lane's
 * whole-population census measured the consequence: of 350,368 edges, **169,156 (48.3%)** resolve to
 * more than one declaration, and it priced which of them are closable by a rule rather than a
 * preference:
 *
 *   - **24,223 endpoints (14.3%)** resolve by walking the enclosing class's ANCESTORS. A member
 *     read written in a subclass whose ancestor declares it is not a guess about which of N
 *     same-named declarations was meant; it is PHP's own method resolution.
 *   - **2,756 more (1.6%)** are resolved by the owner channel directly — the receiver's class
 *     declares the member, so the candidate set narrows to exactly one.
 *   - The rest are a type-inference wall (`metadata`, `value`, `result`, … member reads off
 *     receivers whose type nothing knows) or PREFERENCES that would REPLACE a resolution rather
 *     than narrow one, which this pass deliberately does not implement. See
 *     `validation/m14/fixtures/php/reason-census.mts` for the ladder and its stated order.
 *
 * The signal this reads is the analyzer's own: a member-position edge carries `metadata.owner` ONLY
 * when the receiver really is the enclosing class or a named scope (`$this->m()`, `self::m()`,
 * `static::m()`, `parent::m()`, `C::m()`). `$obj->m()` and `$this->svc->m()` carry NO owner, on
 * purpose, because the receiver's type is not knowable from one file — so this pass cannot act on
 * them, and that silence is the analyzer's decision rather than this pass's omission.
 *
 * ## The rule, and what it refuses to do
 *
 * For each `calls`/`uses` row that carries an owner:
 *
 *   1. PHP's canonical `ownerIdentity` must identify exactly one declaration, with case-insensitive
 *      class lookup and no leaf fallback. Legacy owner names must identify exactly one class-like
 *      symbol unless the source's own owner supplies the identity;
 *   2. the candidates are the members that name the target whose `owner_symbol_id` is that symbol;
 *      the type's KIND filter is applied first (`calls` → callable kinds, `uses` → member kinds), so
 *      a `uses` against a name a class carries as both a method and a property stays unresolved;
 *   3. exactly one candidate resolves. Zero candidates fall through to the ancestors. TWO OR MORE
 *      candidates of the SAME KIND are one member published more than once (python's annotation
 *      beside its instance assignment, or `@overload` stubs beside the implementation), so they
 *      resolve too, to the smallest id. Two or more candidates of DIFFERENT KINDS decline, because
 *      "which one" between a method and a property is not something this pass is allowed to decide;
 *   4. the ANCESTOR walk uses PHP's canonical `superTypeIdentities` when present, otherwise
 *      `brain_symbol.super_types`, which the analyzers publish and this pass
 *      reads as the class's own statement of its heritage. A parent name that is ambiguous, or that
 *      names no symbol in this project, ends that branch — a class whose parent is outside the
 *      population stays unresolved rather than being resolved to a stranger. Traits are absent from
 *      `super_types` by the publishing analyzers' decision, which makes the ancestor count a LOWER
 *      bound;
 *   5. the default mode fills unresolved rows. Reconciliation also checks bound rows and writes
 *      only changed targets, including withdrawing a binding the receiver cannot support. Neither
 *      mode changes confidence or creates edges.
 *
 * ## Degradation
 *
 * `super_types` is NULL for every symbol written before it was published (and for every heritage the
 * analyzer cannot resolve), `owner_symbol_id` is NULL for file-level declarations, and `metadata.owner`
 * is absent on every edge whose receiver is not the enclosing class. With no hierarchy, no members or
 * no owners there is simply nothing to walk, and the pass changes nothing — the pre-existing
 * name-only behaviour, which is the correct fallback.
 */

/** Kinds a class-like declaration can be, for the owner lookup. */
import { createPhpMemberResolver } from "./php-member-dispatch"
import { crossFileSql } from "../brain/cross-file"
import { BINDING_SEP } from "./types"

const CLASS_LIKE = ["class", "interface", "trait", "enum"] as const

/**
 * The kind filter, MIRRORED from `validation/m14/fixtures/php/reason-census.mts`'s `FILTER_KINDS`
 * rather than re-derived, because that table is what the 24,223 + 2,756 were priced with: a pass
 * whose filter differed from the price would move a DIFFERENT number than the one the lane
 * published, and the difference would look like a measurement.
 *
 * A `calls` target must be callable; a `uses` target may be any member the language publishes as a
 * member symbol. Both lists are deliberately the census's, including `constructor` in `calls` and
 * `variable` in `uses`.
 */
/**
 * Does a stored `return_type` DECLARE a callable type? Used only to admit a `property` member into
 * a `calls` resolution (see membersOf). Deliberately a narrow, positive test on the stored type
 * string: an arrow signature (`(c: string) => void`), a parenthesised signature, or the bare
 * `Function` type. A `string`/`number`/object-typed property is NOT callable and stays filtered, so
 * package.json script keys cannot be bound as calls.
 */
function isCallablePropertyType(returnType: unknown): boolean {
  if (typeof returnType !== "string") return false
  const t = returnType.trim()
  if (t === "") return false
  if (t.includes("=>")) return true
  if (t === "Function" || t === "function") return true
  return t.startsWith("(")
}

const FILTER_KINDS: Record<string, Set<string>> = {
  calls: new Set(["function", "method", "constructor"]),
  uses: new Set(["function", "method", "property", "constant", "enum_member", "variable"]),
}
const PHP_MEMBER_KINDS = {
  callable: new Set(["method"]),
  property: new Set(["property"]),
  constant: new Set(["constant", "enum_member"]),
}

/** Ancestors are walked breadth-first; the M60 override retarget measured depth 14 on scala. */
const MAX_DEPTH = 16

/**
 * THE ONE PLACE A WITHDRAWAL IS DEFINED (fix 1a).
 *
 * A withdrawal is a DECISION, and it used to be an inscrutable one. Every site below did
 *
 *     UPDATE brain_relationship SET target_symbol_id = NULL, is_cross_file = 0 WHERE id = ?
 *
 * — nulling the target and leaving `metadata.bindingBasis` in place. Measured at HEAD on this
 * project's live store: **297,065 rows carried a `bindingBasis` for a target that was gone**, while
 * **118,694 rows that DID hold a target carried no basis at all**. The store therefore said "I
 * decided this" and "I never decided this" about the same row, and no census could tell a
 * deliberately-withdrawn binding from one the resolver never found. Every count in the resolution
 * campaign had to carry a hand-written caveat because of it.
 *
 * The withdrawal itself is CORRECT: `resolveMemberTargetsByOwner` refuses a member call whose
 * receiver type was never proved, and refusing is right — the name model would otherwise bind
 * `x.foo()` to an arbitrary same-named method in an unrelated file, which is the L-1 defect class.
 * What was wrong is that the refusal destroyed its own evidence and recorded nothing in its place.
 *
 * So a withdrawal now writes BOTH halves of what it did:
 *   - clears `bindingBasis` — the row has no binding, so it must not advertise how one was chosen;
 *   - sets `bindingPolicy='withdrawn-<cause>'` — the reason, named, so the census can count it.
 *
 * The marker is cleared again by any later successful binding (see `MARKER_CLEAR_ON_BIND`), because
 * a description of a state the row is no longer in is worse than no description at all.
 */
export const WITHDRAWAL_POLICY_PREFIX = "withdrawn-"

/** `metadata` expression for a withdrawal: drop the basis, name the cause. */
export const withdrawMetadataSql = (cause: string): string =>
  `metadata = json_set(json_remove(COALESCE(metadata, '{}'), '$.bindingBasis'), '$.bindingPolicy', ` +
  `'${WITHDRAWAL_POLICY_PREFIX}${cause}')`

/**
 * `metadata` expression applied by a successful binding: whatever a previous run refused or
 * withdrew about this row is no longer true. `withdrawn-*` policies are removed unconditionally;
 * `refused-*` ones are re-derived by `applyP02BindingGates` at the end of the pass, and the bind
 * happens before it, so clearing here cannot hide a live refusal.
 */
export const MARKER_CLEAR_ON_BIND = `json_remove(COALESCE(metadata, '{}'), '$.bindingPolicy')`

export type MemberOwnerResolutionResult = {
  /** Unresolved `calls`/`uses` rows carrying an owner — the pass's whole input. */
  scanned: number
  /** Resolved because the owner itself declares the member. */
  ownerResolved: number
  /**
   * Of `ownerResolved`, the number that resolved over a SET of same-kind candidates that are the
   * SAME member published more than once (python's `x: T` annotation beside `self.x = ...`, or a
   * run of `@overload` stubs beside the implementation). Split out because it is a different fact
   * from "the class declares the member exactly once", and folding it in would hide how much of
   * the owner channel is answering a duplicate rather than a unique declaration.
   */
  sameKindDuplicateResolved: number
  /** Resolved because exactly one resolvable ancestor declares the member. */
  inheritedResolved: number
  /** Resolved in total (the two above). */
  resolved: number
  /** The owner name names no class-like symbol in this project. */
  ownerNotInPopulation: number
  /** The owner name names MORE than one symbol — the channel is a guess, so it declines. */
  ownerAmbiguous: number
  /** The owner and no resolvable ancestor declares the name in the kinds the type can point at. */
  notDeclared: number
  /** More than one declaration in the owner+ancestor chain: declined, never picked between. */
  ambiguousInChain: number
  /** Reconciliation only: rows whose stored target actually changed. */
  reconciledChanges?: number
  /** PHP member syntax whose receiver supplies no declaration identity. */
  unknownReceiverWithdrawn?: number
  /** Rows the LIKE-prefixed SELECT returned, before the typed predicate narrowed them. */
  unknownReceiverScanned?: number
  /**
   * Class-like symbols whose ancestry had to be derived from their own `extends`/`implements`
   * RELATIONSHIP rows because `brain_symbol.super_types` was empty for them.
   *
   * Reported separately because it is a different fact from "this project has a hierarchy": it
   * says how much of the class graph exists ONLY as edges. On a store where the column is filled
   * for one language only (TypeScript in production; C# is empty), this is the number that keeps
   * ancestry and inherited-member resolution working for everyone else.
   */
  heritageFilledFromEdges?: number
  /**
   * Same-class calls written `this.method()` bound through the caller's OWN `owner_symbol_id`.
   *
   * A different identity channel from the owner-NAME one above: the receiver is the enclosing
   * declaration, which the store already knows by id, so no name matching happens and a class
   * name collision elsewhere in the project cannot make the answer ambiguous.
   */
  thisReceiverResolved?: number
  /** `super.m()` rows resolved against the parent class / its ancestors. */
  superReceiverResolved?: number
  /** `this.` rows this channel saw but declined (property chains, absent or ambiguous member). */
  thisReceiverDeclined?: number
}

/**
 * The owner channel's CLAIM over the rows that state their own receiver.
 *
 * ## The defect this closes
 *
 * `storeResults`' `resolveTargetStmt` attaches a bare member name to the nearest same-named symbol
 * and otherwise to the LEXICOGRAPHICALLY SMALLEST id — `${projectId}:${relativePath}:${name}:${line}`,
 * compared as TEXT. A member name is not identifying (`act` is a method on many classes at once), so
 * for a member read whose own file does not declare the name the winner is whichever declaration
 * sorts first. The row is then stored RESOLVED, and nothing about it says the choice was arbitrary.
 *
 * That is the shape that makes an agent hallucinate rather than abstain: `SubWidget::run` calling
 * `$this->act()` with the graph answering `ZetaStore::act` is not an unresolved edge, it is a
 * confident false statement about which method the call reaches — and the honest answers are both
 * available (PHP's own lookup says the declared ancestor; where nothing declares it, the answer is
 * "not known").
 *
 * ## What it does
 *
 * A relation carrying `metadata.owner` is one whose receiver the ANALYZER could name (`$this->`,
 * `self::`, `static::`, `parent::`, `C::`), which is exactly the input `resolveMemberTargetsByOwner`
 * implements a rule for. So those rows are WITHDRAWN from the name-based binding and re-resolved by
 * the owner channel: the pass is authoritative for them, and a row it declines is left NULL rather
 * than handed back to the ranking.
 *
 * The withdrawal is not cosmetic: the pass only ever fills a NULL, so without it the ranking's wrong
 * answer would simply survive. Both halves are in one function on purpose — a caller that withdrew
 * and then failed to re-resolve would silently delete every owner-carrying binding in the project.
 *
 * Measured on php's whole admitted population (5,094 files, 350,368 edges) by
 * `validation/m14/fixtures/php/store-resolution-census.mts`, which builds this exact configuration as
 * its phase B: 40,699 rows owner-resolved by the ranking become **45,166**, and 5,964 of the 6,114
 * rows the ranking had bound elsewhere move to a declaration the receiver's own chain holds. The
 * trade it does make is stated rather than hidden: a row the ranking happened to get right and the
 * pass declines becomes an honest NULL instead of a lucky guess.
 *
 * ## Scope, by the DATA and not by a language switch
 *
 * The predicate is the presence of a receiver on the relation, not the file's language, because that
 * is what makes the pass applicable. php is the only lane publishing the key today (`withMemberOwner`
 * in `real-php-analyzer.ts`), so the blast radius is php today and widens automatically for any lane
 * that later publishes the same fact. A project with no owner-carrying rows costs one indexed
 * prefilter query and nothing else.
 *
 * It never creates or deletes an edge and never touches a row of another relationship type: `calls`
 * and `uses` are the pass's input, so they are the only types withdrawn, and a row that is withdrawn
 * is re-bound or left NULL by the same pass that would have been handed it anyway.
 */
export function claimOwnerCarryingTargets(
  rawDb: any,
  projectId: string,
): MemberOwnerResolutionResult & { withdrawn: number } {
  const withdrawnIds: string[] = []
  try {
    // The LIKE is a PREFILTER that the index can answer cheaply; the test is the parsed key below.
    // It cannot match `ownerKind` (whose key text is `"ownerKind":`), and a literal `"owner":`
    // inside some other metadata string is still rejected by the parse.
    const candidates = rawDb
      .prepare(
        `SELECT id, metadata FROM brain_relationship
          WHERE project_id = ? AND relationship_type IN ('calls','uses')
            AND target_symbol_id IS NOT NULL AND metadata IS NOT NULL AND metadata LIKE '%"owner":%'`,
      )
      .all(projectId) as any[]
    for (const r of candidates) {
      let owner = ""
      try {
        const parsed = JSON.parse(String(r?.metadata ?? "{}"))
        if (parsed && typeof parsed === "object" && typeof (parsed as any).owner === "string") {
          owner = (parsed as any).owner
        }
      } catch {
        // Unparseable metadata is not a receiver: the row keeps the binding it has.
      }
      if (!owner) continue
      withdrawnIds.push(String(r.id))
    }
    if (withdrawnIds.length > 0) {
      const clear = rawDb.prepare(
        `UPDATE brain_relationship SET target_symbol_id = NULL, is_cross_file = 0,
                ${withdrawMetadataSql("owner-without-provable-member")}
          WHERE id = ? AND target_symbol_id IS NOT NULL`,
      )
      for (const id of withdrawnIds) clear.run(id)
    }
  } catch {
    // A withdrawal that throws mid-way leaves the rows it already cleared unresolved, and the pass
    // below is exactly the recovery for that — it re-binds them from the receiver. It is NOT true
    // that a failure leaves everything as it was, and saying so would be the kind of comment that
    // stops the next reader from checking.
  }
  const out = resolveMemberTargetsByOwner(rawDb, projectId)
  return { ...out, withdrawn: withdrawnIds.length }
}

export function resolveMemberTargetsByOwner(rawDb: any, projectId: string, opts: { reconcile?: boolean } = {}): MemberOwnerResolutionResult {
  const out: MemberOwnerResolutionResult = {
    scanned: 0,
    ownerResolved: 0,
    sameKindDuplicateResolved: 0,
    inheritedResolved: 0,
    resolved: 0,
    ownerNotInPopulation: 0,
    ownerAmbiguous: 0,
    notDeclared: 0,
    ambiguousInChain: 0,
  }
  try {
    // A method/property spelling on an untyped receiver cannot identify a
    // declaration, even when the project has only one same-named candidate.
    // Retain the edge and spelling, but withdraw any generic name binding.
    const unknown = rawDb.prepare(`
      SELECT id, metadata FROM brain_relationship WHERE project_id = ?
        AND relationship_type IN ('calls','uses','instantiates','references')
        -- NO "target_symbol_id IS NOT NULL" HERE. That clause made this withdrawal a no-op on
        -- EXACTLY the rows whose cause it exists to record: a row that was never bound is born
        -- NULL, so it was never selected, and no policy was ever written for it. The marker was
        -- only ever reaching rows that HAD been bound by a name strategy and then withdrawn.
        --
        -- Measured by the typescript lane, and the partition is exact rather than argued: among
        -- unmarked unresolvedReceiver calls, 0 of 1,087 have their target name declared anywhere
        -- in the project, while 777 of 777 MARKED rows do. That is this predicate rendered as
        -- data — a resolvable name gets bound then withdrawn (marked); an unresolvable one is born
        -- NULL and skipped (unmarked). Both are genuinely unresolved; only the record differed.
        --
        -- Dropping the clause is safe because binding is untouched: the per-row guard below
        -- re-checks the language, and withdrawUnknown's SET target_symbol_id = NULL is
        -- idempotent. Verified on a store copy by stamping all born-NULL rows and running the REAL
        -- resolveMemberTargetsByOwner: bound 10,820 -> 10,820, delta 0.
        AND (metadata LIKE '%"phpMemberReference":true%' OR metadata LIKE '%"typescriptUnresolvedReceiver":true%'
             OR metadata LIKE '%"javascriptUnresolvedReceiver":true%')
    `).all(projectId) as Array<{ id: string; metadata: string }>
    let unknownWithdrawn = 0
    const withdrawUnknown = rawDb.prepare(`UPDATE brain_relationship
      SET target_symbol_id = NULL, is_cross_file = 0, is_cross_language = 0, bridge_mechanism = NULL,
          ${withdrawMetadataSql("unproven-receiver")}
      WHERE id = ?`)
    // ── SET-BASED, BECAUSE THE PER-ROW LOOP COST 483 s ON ONE PHASE-1 STALL ──────────────────
    //
    // The loop this replaces ran 545,228 individual UPDATEs, each inside its own implicit
    // transaction, on the typescript store. Measured by the typescript lane on an isolated
    // snapshot: withdrawUnknown 545,228 runs = 483.0 s, against a 54.5 s warm / 160.1 s cold read
    // for the SELECT above it. Phase 1 of that language spent 2 h 32 m in this pass.
    //
    // THE ROW SELECTION IS UNCHANGED. The predicate below is the JS test above, transliterated
    // into SQL one-for-one, so the same rows are withdrawn:
    //   unknownPhp = phpSpecific===true AND phpMemberReference===true AND NOT(ownerIdentity is a
    //                non-empty string)
    //   unknownJs  = javascriptUnresolvedReceiver===true
    //   withdraw when unknownPhp OR typescriptUnresolvedReceiver===true OR unknownJs
    //
    // json_extract returns the value TYPED (1 for true, 0 for false, NULL if absent), so `= 1` is
    // the exact analogue of `=== true` and is NOT satisfied by the string "true". The ownerIdentity
    // condition is spelled out because `NOT (typeof X === "string" && X.length > 0)` is true for
    // BOTH a missing key and a non-string one - json_type() covers both, and a JSON null must also
    // count as absent, so it is excluded explicitly.
    //
    // SQL THREE-VALUED LOGIC, AND WHY THE FIRST VERSION MISSED THE MOST COMMON ROW (2026-12-17):
    // `json_type(metadata, '$.ownerIdentity')` returns NULL when the key is ABSENT, so
    // `NOT (NULL = 'text' AND ...)` evaluates to NULL — and a WHERE predicate that is NULL does not
    // match. The absent-key row is the DOMINANT shape (a receiver-carrying php row with no proven
    // identity at all), so the first set-based version withdrew only rows that carried an EMPTY or
    // null `ownerIdentity` and silently kept every absent one — measured on the
    // `verify-php-trait-receivers` fixture: probeSelf/probeThis/probeScope/probeStatic/probeParent/
    // probeClosure stayed bound to First, where the JS loop withdrew them (NULL). The fix is the
    // NULL-SAFE spelling: COALESCE both operands to a value that cannot satisfy the match, so
    // "absent" becomes TRUE rather than NULL. `verify-withdraw-equivalence.ts` compares the two
    // predicates over every row of the store and catches this class; its absent-key case is what
    // failed here, which is why the prover now has a data-free self-test with that row in it.
    //
    // EXHAUSTIVE EQUIVALENCE, not an argument: script/m14/verify-withdraw-equivalence.ts runs this
    // predicate and the original JS predicate over EVERY row of the store and compares the two id
    // sets. Recorded below with the row counts it produced.
    const whereExact = `
        AND (
          (json_extract(metadata, '$.phpSpecific') = 1
             AND json_extract(metadata, '$.phpMemberReference') = 1
             AND NOT (COALESCE(json_type(metadata, '$.ownerIdentity'), '') = 'text'
                      AND COALESCE(length(json_extract(metadata, '$.ownerIdentity')), 0) > 0))
          OR json_extract(metadata, '$.typescriptUnresolvedReceiver') = 1
          OR json_extract(metadata, '$.javascriptUnresolvedReceiver') = 1
        )`
    const setBased = rawDb.prepare(
      `UPDATE brain_relationship
          SET target_symbol_id = NULL, is_cross_file = 0, is_cross_language = 0, bridge_mechanism = NULL,
              ${withdrawMetadataSql("unproven-receiver")}
        WHERE project_id = ? AND id IN (
          SELECT id FROM brain_relationship WHERE project_id = ? AND relationship_type IN ('calls','uses','instantiates','references')${whereExact}
        )`,
    )
    const changed = setBased.run(projectId, projectId)
    unknownWithdrawn = Number((changed as { changes?: number }).changes || 0)
    // The SELECT above is what the caller has always used to size this pass, and it is NOT the same
    // row count as the withdrawals: it selects on three metadata LIKE prefixes, while the predicate
    // withdraws only the rows that ALSO satisfy the typed JS test. Both numbers are kept separate
    // because conflating them is how a wrong count becomes a published one.
    out.unknownReceiverScanned = unknown.length
    out.unknownReceiverWithdrawn = unknownWithdrawn
    if (opts.reconcile) out.reconciledChanges = unknownWithdrawn
    // ---- the class-like symbols, by name, with their own heritage statement ------------------
    const byName = new Map<string, string[]>()
    const phpByIdentity = new Map<string, string[]>()
    const phpClassIds = new Set<string>()
    const canonicalHeritageIds = new Set<string>()
    const superTypesById = new Map<string, string[]>()
    const classLikeIds = new Set<string>()
    for (const row of rawDb
      .prepare(
        `SELECT id, name, qualified_name, super_types, annotations FROM brain_symbol
          WHERE project_id = ? AND symbol_type IN (${CLASS_LIKE.map(() => "?").join(", ")})`,
      )
      .all(projectId, ...CLASS_LIKE) as any[]) {
      const id = String(row?.id ?? "")
      const name = String(row?.name ?? "")
      if (!id || !name) continue
      classLikeIds.add(id)
      const list = byName.get(name) ?? (byName.set(name, []), byName.get(name)!)
      list.push(id)
      let heritage = row.super_types
      try {
        const metadata = JSON.parse(String(row.annotations ?? "{}"))
        if (metadata.phpSpecific === true) {
          phpClassIds.add(id)
          const identity = String(metadata.fqn ?? row.qualified_name ?? name).replace(/^\\/, "").toLowerCase()
          const declarations = phpByIdentity.get(identity) ?? []
          declarations.push(id)
          phpByIdentity.set(identity, declarations)
          if (Array.isArray(metadata.superTypeIdentities)) {
            canonicalHeritageIds.add(id)
            heritage = JSON.stringify(metadata.superTypeIdentities)
          }
        }
      } catch { /* Legacy symbols keep their stored hierarchy. */ }
      if (heritage) {
        try {
          const parsed = JSON.parse(heritage)
          if (Array.isArray(parsed)) {
            const names = parsed.filter((x): x is string => typeof x === "string" && x.length > 0)
            if (names.length) superTypesById.set(id, names)
          }
        } catch {
          // A malformed payload is not a hierarchy: the symbol simply has no ancestors to walk.
        }
      }
    }
    // The early return that used to sit here (`if (byName.size === 0) return out`) is DELAYED:
    // a project with no class-like symbols can still have function-typed owners (ES5
    // `Animal.prototype.m = …`) and the lookup map is enriched from the `contains` edges below.

    // ---- HERITAGE FALLBACK FROM THE RELATIONSHIP TABLE ---------------------------------------
    //
    // The loop above reads ancestry ONLY from `brain_symbol.super_types`, and that column is
    // empty for every language except TypeScript in production. Measured on aspnetcore (a real
    // C# corpus): 23,890 classes, 9,904 with a base list in source, and `super_types` populated
    // on 29 symbols — ALL of them Java files, zero C#. The C# analyzer does publish the key
    // (`real-csharp-analyzer.ts:1843`) and `pool-worker.ts:2150` does copy it, so the loss is
    // upstream of this file and is not fixable here.
    //
    // What IS fixable here: the same heritage is ALSO persisted as `extends`/`implements`
    // RELATIONSHIP rows, and those resolve well (aspnetcore csharp: 4,828 extends / 4,379 bound,
    // 4,098 implements / 2,938 bound). So when a class-like symbol has no stored `super_types`,
    // derive its parents from its own outgoing heritage edges. This makes ancestry available for
    // every language whose EDGES bind, instead of only the one language whose COLUMN fills.
    //
    // Consequence to measure after: `overrides` currently resolve 7,005 of 7,005 INSIDE their own
    // file (is_cross_file=0 on all of them) because `override-retarget.ts:75` returns early when
    // this map is empty. With ancestors available, cross-file override retargeting can run.
    //
    // Only fills gaps — a symbol that already declares `super_types` keeps its stored statement,
    // so this can never overwrite better data.
    try {
      // ONE id->name map for the whole project, not a SELECT per edge: a heritage edge count on a
      // real corpus is in the tens of thousands, and a per-row query would make this pass the
      // slowest thing in the resolver.
      const idToName = new Map<string, string>()
      for (const nrow of rawDb
        .prepare(`SELECT id, name FROM brain_symbol WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string; name: string }>) {
        if (nrow?.id && nrow?.name) idToName.set(String(nrow.id), String(nrow.name))
      }
      const heritageRows = rawDb
        .prepare(
          `SELECT source_symbol_id AS sid, target_symbol_id AS tid,
                  target_external AS tname, relationship_type AS rt
             FROM brain_relationship
            WHERE project_id = ?
              AND relationship_type IN ('extends','implements')
              AND source_symbol_id IS NOT NULL AND source_symbol_id != ''`,
        )
        .all(projectId) as Array<{ sid: string; tid: string | null; tname: string | null; rt: string }>
      let filled = 0
      for (const r of heritageRows) {
        const sid = String(r.sid ?? "")
        if (!sid || superTypesById.has(sid)) continue          // stored statement wins
        if (!classLikeIds.has(sid)) continue                    // only class-like owners carry a base list
        // Prefer the resolved target's own NAME (that is what the ancestry walk keys on); fall
        // back to the stored external name only when the edge did not bind, which is exactly the
        // "declared but not in this project" case the walk must still be able to see.
        let parentName = ""
        if (r.tid) parentName = String(idToName.get(String(r.tid)) ?? "")
        if (!parentName) parentName = String(r.tname ?? "")
        if (!parentName) continue
        const prev = superTypesById.get(sid)
        if (prev) { if (!prev.includes(parentName)) prev.push(parentName) }
        else { superTypesById.set(sid, [parentName]); filled++ }
      }
      out.heritageFilledFromEdges = filled
    } catch {
      // A missing relationship table (a pre-migration store) is not an error: the walk simply
      // falls back to whatever `super_types` already provided.
    }

    // ---- members, keyed by the declaration that owns them -------------------------------------
    const membersByOwner = new Map<string, Map<string, { id: string; kind: string; callable?: boolean }[]>>()
    for (const row of rawDb
      .prepare(
        `SELECT id, name, symbol_type, owner_symbol_id, return_type FROM brain_symbol
          WHERE project_id = ? AND owner_symbol_id IS NOT NULL AND owner_symbol_id != ''`,
      )
      .all(projectId) as any[]) {
      const id = String(row?.id ?? "")
      const name = String(row?.name ?? "")
      const owner = String(row?.owner_symbol_id ?? "")
      if (!id || !name || !owner) continue
      let byMember = membersByOwner.get(owner)
      if (!byMember) { byMember = new Map(); membersByOwner.set(owner, byMember) }
      const list = byMember.get(name) ?? (byMember.set(name, []), byMember.get(name)!)
      list.push({ id, kind: String(row?.symbol_type ?? ""), callable: isCallablePropertyType(row?.return_type) })
      // PHP methods are case insensitive; properties and constants retain case.
      if (phpClassIds.has(owner) && row.symbol_type === "method" && name !== name.toLowerCase()) {
        const folded = name.toLowerCase()
        const methods = byMember.get(folded) ?? []
        methods.push({ id, kind: "method" })
        byMember.set(folded, methods)
      }
    }

    // ---- ES5 / FUNCTION-TYPED OWNERS, FROM THE `contains` EDGE THE ANALYZER PUBLISHES --------
    //
    // JA-009 (measured 2026-12-26). `CLASS_LIKE` (line 71) is the php reason-census's kind list —
    // class|interface|trait|enum — and it excludes JavaScript's ES5 CONSTRUCTOR FUNCTION:
    // `function Animal(){}` is a `function` symbol, while every `Animal.prototype.m = function(){}`
    // member is published with `ownerName: "Animal"` and a `contains` edge from the function symbol
    // (`real-javascript-analyzer.ts:2140,3089`). In the stored index the member's OWN
    // `owner_symbol_id` is NULL (the column is only filled when the owner's span covers the member
    // and the owner name matched a storeable declaration; the prototype function's body does not
    // cover the later `Animal.prototype.m` line), so neither `membersByOwner` nor `byName` ever
    // heard of `Animal`. Measured end-to-end (`probe.js`): `const a = new Animal(); a.walk()` and
    // `a.speak()` carry `metadata.owner: "Animal"`, `ownerEvidence: "new"`, `bindReason:
    // "owner-member"` and were declined as `withdrawn-owner-without-provable-member`; `this.walk()`
    // inside an `Animal.prototype.speak` body has `source_symbol_id = speak` whose own
    // `owner_symbol_id` is NULL so the `this.` channel never saw it either.
    //
    // THE EVIDENCE IS STRUCTURAL, NOT A KIND: a symbol that is the SOURCE of a `contains` edge to
    // a member-shaped symbol that has NO owner of its own (the exact shape the analyzer publishes
    // for a prototype member — `symbol_type='method'`, `owner_symbol_id` NULL, `qualified_name`
    // `Owner.member`) IS that member's owner. The `contains` edge is the analyzer's own containment
    // claim (`addContainmentRelationships`), not a name guess: we add the owner to the SAME
    // `byName` / `membersByOwner` / `classLikeIds` maps the class-like owners use, so every
    // existing guard — unique-owner ambiguity, member kind filter, ancestor walk — applies
    // unchanged. Nested functions are already owned in the column (`outer.inner` carries
    // `owner_symbol_id = outer`), so the "no owner of its own" filter cannot turn a lexical
    // enclosure into an owner.
    const derivedOwnerByMember = new Map<string, string>()
    try {
      for (const e of rawDb
        .prepare(
          `SELECT r.source_symbol_id AS sid, r.target_symbol_id AS tid,
                  ss.name AS sname, ss.symbol_type AS stype, ss.annotations AS sann,
                  ts.name AS tname, ts.symbol_type AS ttype, ts.owner_symbol_id AS towner
             FROM brain_relationship r
             JOIN brain_symbol ss ON ss.id = r.source_symbol_id
             JOIN brain_symbol ts ON ts.id = r.target_symbol_id
            WHERE r.project_id = ?
              AND r.relationship_type = 'contains'
              AND r.source_symbol_id IS NOT NULL AND r.source_symbol_id != ''
              AND r.target_symbol_id IS NOT NULL AND r.target_symbol_id != ''
              AND ts.owner_symbol_id IS NULL
              AND ts.symbol_type IN ('method','property','constructor','getter','setter')
              AND ss.symbol_type NOT IN (${CLASS_LIKE.map(() => "?").join(", ")})`,
        )
        .all(projectId, ...CLASS_LIKE) as any[]) {
        const sid = String(e.sid ?? "")
        const tid = String(e.tid ?? "")
        const sname = String(e.sname ?? "")
        const tname = String(e.tname ?? "")
        if (!sid || !tid || !sname || !tname) continue
        if (derivedOwnerByMember.has(tid)) continue
        // The same `classLikeIds` gate the class-like owner population goes through: a second
        // declaration of the owner name must make the lookup AMBIGUOUS, not pick one.
        derivedOwnerByMember.set(tid, sid)
        classLikeIds.add(sid)
        const nameList = byName.get(sname) ?? (byName.set(sname, []), byName.get(sname)!)
        if (!nameList.includes(sid)) nameList.push(sid)
        let byMember = membersByOwner.get(sid)
        if (!byMember) { byMember = new Map(); membersByOwner.set(sid, byMember) }
        const list = byMember.get(tname) ?? (byMember.set(tname, []), byMember.get(tname)!)
        if (!list.some((m) => m.id === tid)) list.push({ id: tid, kind: String(e.ttype ?? ""), callable: false })
      }
    } catch {
      // A store without the `contains` edges simply has no function-typed owners to add.
    }
    // The identity-anchored `this.` channel (below) does not need any CLASS_LIKE symbol: a class
    // EXPRESSION's binding (`const K = class { init(){ this.render() } }`) is a `constant` whose
    // members carry owner_symbol_id = K, and the channel resolves by IDENTITY, not by name. So
    // the early-out only skips when there are no owned members at all. (JA-003 / JA-A02, 2026-12-26)
    if (membersByOwner.size === 0) return out

    // ---- MEMBER-OWNING OWNERS BY NAME (object literals, class expressions, ES5 constructors) ----
    //
    // `byName` above holds only CLASS_LIKE symbols, so a `metadata.owner` naming a non-class-like
    // owner that DOES declare the member (e.g. `export const api = { save(){} }` -> `api.save()`
    // carrying owner "api") was `ownerNotInPopulation`. The store already holds the exact owner on
    // the member rows (`owner_symbol_id = api`), so add any owner that owns members to the SAME
    // byName map, with the unique-name guard intact: an owner name carried by more than one
    // symbol still declines as ambiguous. Evidence from the member join, not a guess.
    // (JA-030, 2026-12-26)
    try {
      const ownerIdsWithMembers = [...membersByOwner.keys()]
      if (ownerIdsWithMembers.length > 0) {
        const ph = ownerIdsWithMembers.map(() => "?").join(", ")
        for (const row of rawDb
          .prepare(`SELECT id, name FROM brain_symbol WHERE project_id = ? AND id IN (${ph})`)
          .all(projectId, ...ownerIdsWithMembers) as any[]) {
          const id = String(row?.id ?? "")
          const name = String(row?.name ?? "")
          if (!id || !name || classLikeIds.has(id)) continue
          const list = byName.get(name) ?? (byName.set(name, []), byName.get(name)!)
          if (!list.includes(id)) list.push(id)
        }
      }
    } catch {
      // A store without member owner ids simply has no extra owners to add.
    }

    /**
     * A parent NAME from `super_types` resolved to a symbol id, or null. A qualified spelling is
     * tried whole first and then by its last segment, because an analyzer's heritage payload may
     * carry either; EITHER lookup must be unique, so an ambiguous parent ends its branch instead of
     * being guessed at. Canonical PHP identities use the complete name only;
     * a missing qualified class must never resolve to a different namespace's leaf.
     */
    const parentByName = (name: string, canonical = false): string | null => {
      if (canonical) {
        const ids = phpByIdentity.get(name.replace(/^\\/, "").toLowerCase())
        return ids?.length === 1 ? ids[0]! : null
      }
      const leaf = name.includes("\\") ? name.slice(name.lastIndexOf("\\") + 1) : name
      // ★ THE LOCAL-BINDING SEPARATOR IS A SEPARATOR TOO, AND IT WAS NOT STRIPPED (js, 2026-12-03).
      // `src/ast/types.ts` defines a published local-binding spelling as `<container>\u0000<name>`,
      // and a class declared inside a function publishes its heritage base that way. The backslash
      // branch above normalises PHP's spelling; this one normalises the binding spelling, and
      // without it the ancestor walk asked `byName` for a key no symbol carries.
      // MEASURED by `.jsaudit/heritage-arms-fixture.mts`, a four-arm fixture built from the SPEC:
      // raw separator DECLINES (noMember), stripped RESOLVES (inherited), negative control moves 0.
      // WHOLE POPULATION: 666 owner-carrying calls/uses rows, 12 repos, 1.40% (.jsaudit/heritage-population.json).
      const sepAt = name.includes(BINDING_SEP) ? name.lastIndexOf(BINDING_SEP) + BINDING_SEP.length : -1
      const afterSep = sepAt > 0 ? name.slice(sepAt) : ""
      // ORDER: full name, then the segment after the binding separator, then the PHP leaf. Every
      // candidate must still resolve to exactly ONE declaration, so an ambiguous stripped name
      // declines — the strip never guesses.
      const candidates = [...new Set([name, afterSep, leaf].filter((x) => x.length > 0))]
      for (const key of candidates) {
        const ids = byName.get(key)
        if (ids && ids.length === 1) return ids[0]!
      }
      return null
    }

    const ancestorCache = new Map<string, string[]>()
    const ancestorsOf = (id: string): string[] => {
      const hit = ancestorCache.get(id)
      if (hit) return hit
      const seen = new Set<string>()
      const outIds: string[] = []
      let frontier = (superTypesById.get(id) ?? []).map(name => parentByName(name, canonicalHeritageIds.has(id))).filter((x): x is string => !!x)
      let depth = 0
      while (frontier.length && depth < MAX_DEPTH) {
        const next: string[] = []
        for (const pid of frontier) {
          if (pid === id || seen.has(pid)) continue
          seen.add(pid)
          outIds.push(pid)
          for (const pname of superTypesById.get(pid) ?? []) {
            const gp = parentByName(pname, canonicalHeritageIds.has(pid))
            if (gp && gp !== id && !seen.has(gp)) next.push(gp)
          }
        }
        frontier = next
        depth++
      }
      ancestorCache.set(id, outIds)
      return outIds
    }

    // ---- the work -----------------------------------------------------------------------------
    const rows = rawDb
      .prepare(
        // The source's OWN owner is joined in, because it answers a question the owner NAME cannot:
        // when the receiver IS the enclosing declaration (`$this->m()`, `self::m()`, `static::m()`)
        // the store already knows that declaration by IDENTITY, and two classes called `Twin` in
        // different namespaces must not make the answer ambiguous. See the resolution below.
        `SELECT r.id, r.relationship_type, r.target_symbol_id, r.target_external, r.metadata,
                s.owner_symbol_id AS source_owner_id, so.name AS source_owner_name
           FROM brain_relationship r
           LEFT JOIN brain_symbol s ON s.id = r.source_symbol_id
           LEFT JOIN brain_symbol so ON so.id = s.owner_symbol_id
          WHERE r.project_id = ? ${opts.reconcile ? "" : "AND r.target_symbol_id IS NULL"}
            AND r.relationship_type IN ('calls','uses')
            AND r.metadata IS NOT NULL AND r.metadata LIKE '%"owner":%'
            AND r.target_external IS NOT NULL AND r.target_external != ''`,
      )
      .all(projectId) as any[]

    const update = rawDb.prepare(
      `UPDATE brain_relationship
          SET target_symbol_id = ?,
              -- IDX-017: the same NULL-source bug as the resolution arms. A FILE-LEVEL row
              -- has no source_symbol_id, so the right-hand subquery yields NULL and the
              -- inequality yields NULL -- which the CASE's ELSE turned into 0, claiming
              -- "same file" for a row whose target can be in another file entirely.
              -- Measured on a fresh apollo-server build: 164 of the 256 remaining wrong0
              -- rows were bound by THIS arm (bindingBasis = owner-member), which is what
              -- made the shared derivation alone insufficient.
              is_cross_file = ${crossFileSql({ sourceSymbolIdExpr: "brain_relationship.source_symbol_id", sourceExternalExpr: "brain_relationship.source_external", projectIdExpr: "brain_relationship.project_id", targetSymbolIdExpr: "?" })},

              metadata = json_set(${MARKER_CLEAR_ON_BIND}, '$.bindingBasis', 'owner-member')
        WHERE id = ? ${opts.reconcile ? "" : "AND target_symbol_id IS NULL"}`,
    )
    const consideredResolved = new Set<string>()
    const phpMember = createPhpMemberResolver(rawDb, projectId)
    const resolvedRows = new Set<string>()
    let reconciledChanges = unknownWithdrawn
    const bind = (row: any, target: string): void => {
      resolvedRows.add(String(row.id))
      if (opts.reconcile && row.target_symbol_id === target) return
      // FOUR PLACEHOLDERS, THREE ARGUMENTS — and the missing one was invisible for a reason.
      //
      // `crossFileSql` interpolates its `targetSymbolIdExpr` TWICE: once in
      // `tgt IS NULL` and once in `src <> tgt`. Passing "?" therefore emits TWO
      // placeholders, so the statement has four (target, tgt, tgt, id) and this
      // call supplied three. better-sqlite3 throws "Too few parameter values were
      // provided", and the throw was swallowed by this function's outer catch —
      // so EVERY binding made by this pass failed silently, the row stayed NULL,
      // and the counters read zero because the increments sit after the throw.
      //
      // That is the same shape as the unwired guards (S-7) and the stale build
      // (S-8): a failure that looks exactly like "nothing to do".
      update.run(target, target, target, row.id)
      reconciledChanges++
    }

    for (const row of rows) {
      const metadata = (() => {
        try {
          const parsed = JSON.parse(String(row?.metadata ?? "{}"))
          return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {}
        } catch {
          return {}
        }
      })()
      const owner = typeof metadata.owner === "string" ? metadata.owner : ""
      if (!owner) continue // no declared receiver: not this pass's input, by the analyzer's design
      // JAVA-W4-L-004 (2026-12-29): THE RECEIVER IS AN IMPORTED EXTERNAL BINDING.
      // `receiverImport = {specifier, binding}` states the receiver's type is a name this file
      // imports from an external specifier (`import org.eclipse.swt.widgets.Text; Text f; f.getText()`).
      // A same-named PROJECT class is NOT the receiver — a single-type import shadows a type of
      // the same simple name (JLS 6.4.1), so binding the row to `org.use.Text` is a wrong edge
      // (probe: `import org.eclipse.swt.widgets.Text` + project `org.use.Text` bound the call to
      // org.use.Text:getText). The owner channel cannot resolve an external type; decline so the
      // row keeps its receiverImport claim (bindOK) instead of being bound to the wrong class.
      if (metadata.receiverImport !== undefined) {
        out.ownerNotInPopulation++
        continue
      }
      if (opts.reconcile && row.target_symbol_id) consideredResolved.add(String(row.id))
      out.scanned++

      // Rule 0, and it is asked before any name lookup: when the receiver's name IS the name of the
      // declaration the source belongs to, the receiver is that declaration — an identity the store
      // holds, so a name collision elsewhere in the project is irrelevant. `metadata.owner` is the
      // RECEIVER's class, not the source's, so the two are only interchangeable when the analyzer
      // published the same spelling for both (`$this->`/`self::`/`static::` — for `parent::` and
      // `C::` it publishes the BASE or the OTHER class, and those fall through to the name lookup,
      // which is exactly where an ambiguous spelling has to decline).
      let ownerId: string | null = null
      const srcOwnerId = String(row.source_owner_id ?? "")
      const identity = typeof metadata.ownerIdentity === "string" ? metadata.ownerIdentity : ""
      if (metadata.phpSpecific === true && identity) {
        const ids = phpByIdentity.get(identity.replace(/^\\/, "").toLowerCase())
        if (!ids?.length) { out.ownerNotInPopulation++; continue }
        if (ids.length !== 1) { out.ownerAmbiguous++; continue }
        ownerId = ids[0]!
      } else if (srcOwnerId && srcOwnerId !== "" && classLikeIds.has(srcOwnerId) && String(row.source_owner_name ?? "") === owner) {
        ownerId = srcOwnerId
      } else {
        const ownerIds = byName.get(owner)
        if (!ownerIds || ownerIds.length === 0) { out.ownerNotInPopulation++; continue }
        // Rule 1: a name that identifies two classes makes the owner channel a guess.
        if (ownerIds.length > 1) { out.ownerAmbiguous++; continue }
        ownerId = ownerIds[0]!
      }

      // THE TARGET MAY BE OWNER-QUALIFIED (`Owner.member`), and the lookup below is keyed by the
      // member's BARE name. PHP member names cannot contain a dot — a method, property or class
      // constant is identifier-shaped (`$this->m()`, `self::CONST`, `C::$prop`) — so the leaf after
      // the LAST dot is the member name and nothing is lost by taking it. (That is a fact about PHP
      // and not about targets in general: a dotted target in another language may be a path, which
      // is why this derivation lives here and is not applied to every lane.)
      //
      // WITHOUT THIS THE PASS DECLINED EVERY QUALIFIED ROW, and that was measured rather than
      // reasoned: `qualifyProvenMemberTargets` (real-php-analyzer.ts) now emits `Owner.member` where
      // the file proves the member, `claimOwnerCarryingTargets` withdraws every owner-carrying row
      // from the insert-time rank, and a lookup for a member literally named `Owner.member` finds
      // nothing — so five pins in validation/m14/fixtures/php/owner-resolution-gate.mts went red with
      // the row left NULL, a resolution withdrawn and not replaced.
      //
      // A QUALIFIED TARGET MAY ONLY BIND IN THE OWNER IT NAMES. `Owner.member` asserts that THIS
      // owner declares the member, so the ancestor rule is NOT consulted for it: falling through
      // would bind a leaf some ancestor happens to share, trading a NULL for a WRONG edge that the
      // incoming gate cannot see (it does not model this pass at all). A qualified target whose owner
      // does not declare the member therefore stays NULL and is counted with the other not-declared
      // rows.
      const rawTarget = String(row.target_external)
      const dot = rawTarget.lastIndexOf(".")
      const qualified = dot > 0
      const target = qualified ? rawTarget.slice(dot + 1) : rawTarget
      const allowed = metadata.phpSpecific === true
        ? (row.relationship_type === "calls" || metadata.isTearOff === true ? PHP_MEMBER_KINDS.callable
          : metadata.isConstFetch === true ? PHP_MEMBER_KINDS.constant
          : metadata.isMemberRead === true ? PHP_MEMBER_KINDS.property
          : FILTER_KINDS[String(row.relationship_type)])
        : FILTER_KINDS[String(row.relationship_type)]
      if (metadata.phpSpecific === true && phpClassIds.has(ownerId)) {
        const kind = row.relationship_type === "calls" || metadata.isTearOff === true ? "method"
          : metadata.isConstFetch === true ? "constant" : metadata.isMemberRead === true ? "property" : undefined
        if (kind) {
          const result = phpMember(ownerId, target, kind)
          if (result.status === "found") {
            bind(row, result.member.id)
            if (result.member.owner === ownerId) out.ownerResolved++
            else out.inheritedResolved++
            out.resolved++
          } else if (result.status === "unknown") out.ambiguousInChain++
          else out.notDeclared++
          continue
        }
      }
      const membersOf = (id: string): { id: string; kind: string; callable?: boolean }[] => {
        const members = membersByOwner.get(id)
        const candidates = [...(members?.get(target) ?? [])]
        if (phpClassIds.has(id) && target !== target.toLowerCase()) {
          for (const method of members?.get(target.toLowerCase()) ?? []) {
            if (method.kind === "method" && !candidates.some(candidate => candidate.id === method.id)) candidates.push(method)
          }
        }
        // A CALLABLE PROPERTY IS A STATED SPELLING, NOT AN INFERENCE (TS-T1).
        //
        // `FILTER_KINDS.calls` admits {function, method, constructor}. TS/JS write callable members
        // as PROPERTIES constantly — `interface Options { comment?: (c: string) => void }` — and the
        // member is stored with symbol_type='property', so `membersOf` filtered out the only
        // candidate and the row was withdrawn as `owner-without-provable-member` even though the
        // receiver's type states the member and the member's type states it is callable.
        //
        // The guard is NOT "widen calls to include property": measured, that binds 298 rows
        // including package.json script keys (`build`, `test:unit`, `ts-check`) whose owner is NULL
        // and whose return_type is 'string'. A property is admitted ONLY when its stored
        // return_type DECLARES a callable type — `=>` present, or a `(`-prefixed signature, or the
        // bare `Function` type. Under that rule the TS lane measured 32/32 owner-carrying bindings
        // admitted and ALL correct, with all 27 script-key shapes excluded.
        return candidates.filter((m) => {
          if (!allowed || allowed.has(m.kind)) return true
          return m.kind === "property" && m.callable === true && allowed.has("function")
        })
      }

      const direct = membersOf(ownerId)
      if (direct.length === 1) {
        bind(row, direct[0]!.id)
        out.ownerResolved++
        out.resolved++
        continue
      }
      if (direct.length > 1) {
        // A Java class legally declares several methods with the SAME name
        // but DIFFERENT parameter signatures. Those methods are distinct
        // declarations; the generic same-kind duplicate rule below (needed
        // for Python overload stubs) cannot choose among Java overloads.
        // The Java call payload currently carries arity, not a compiler-
        // resolved signature, so abstain rather than invent a concrete target.
        if (row.relationship_type === "calls" &&
            typeof metadata.javaCallExpression === "string" &&
            direct.every(member => member.kind === "method")) {
          rawDb.prepare("UPDATE brain_relationship SET metadata = ? WHERE id = ?")
            .run(JSON.stringify({ ...metadata, javaOverloadAmbiguous: true }), row.id)
          out.ambiguousInChain++
          continue
        }
        // SAME-KIND candidates are ONE member, and the rule is a fact about the CANDIDATES rather
        // than about a language. A language can publish two symbols for a single member — python's
        // `x: T` (class-body annotation, PEP 526) beside `self.x = ...` (instance assignment) is
        // the measured shape, and a run of `@overload` stubs beside the implementation is the
        // other — and when every candidate shares the owner's identity, the member name AND the
        // kind, "which one" is not a choice between different declarations: they are the same
        // member. Binding to any of them lands the edge on that member, so the pass resolves
        // rather than declines, choosing the SMALLEST id as TEXT so the answer is stable across
        // runs and resumable indexing.
        //
        // A candidate set with MORE THAN ONE KIND still DECLINES: a `uses` against a name a class
        // carries as both a method and a property is a real ambiguity (two different members of
        // one name), and picking between KINDS is exactly the guess this pass exists to refuse.
        // php cannot reach the same-kind branch for a single class (it forbids two properties or
        // two methods of one name) and python's whole admitted corpus reaches it on ~1,700 rows,
        // which is why this is stated as a rule about the candidates and not as a language switch.
        // JAVA-W3-L-016 (2026-12-28): a `uses` row whose own metadata says it is a READ
        // (`isBareRead` / `isFieldAccess`) names a field/constant when the owner declares BOTH
        // a field and a method of that name (`isInterface` field + `isInterface()` method — the
        // clojure `Handle.java` shape). Narrow to the read-kind candidates before the
        // kind-ambiguity refusal; a `calls` row or a `uses` row without the read flag still
        // declines for a genuine method-vs-property ambiguity.
        let narrowed = direct
        if (row.relationship_type === "uses" &&
            (metadata.isBareRead === true || metadata.isFieldAccess === true) &&
            new Set(direct.map((m) => m.kind)).size > 1) {
          const READ_KINDS: ReadonlySet<string> = new Set(["property", "constant", "enum_member", "variable"])
          const readCands = direct.filter((m) => READ_KINDS.has(m.kind))
          if (readCands.length > 0) narrowed = readCands
        }
        const kinds = new Set(narrowed.map((m) => m.kind))
        if (kinds.size === 1) {
          let pick = narrowed[0]!
          for (const m of narrowed) if (m.id < pick.id) pick = m
          bind(row, pick.id)
          out.sameKindDuplicateResolved++
          out.ownerResolved++
          out.resolved++
          continue
        }
        out.ambiguousInChain++
        continue
      }
      if (qualified) { out.notDeclared++; continue }

      // Rule 2: nothing in the owner itself — the member is inherited or foreign. BARE targets only:
      // a qualified one has already been answered above, or declined.
      const chain = ancestorsOf(ownerId)
      if (chain.length === 0) { out.notDeclared++; continue }
      const inherited = new Map<string, { id: string; kind: string }>()
      for (const ancId of chain) for (const m of membersOf(ancId)) inherited.set(m.id, m)
      if (inherited.size === 1) {
        const only = [...inherited.values()][0]!
        bind(row, only.id)
        out.inheritedResolved++
        out.resolved++
      } else if (inherited.size === 0) {
        out.notDeclared++
      } else {
        // ── SAME-KIND DUPLICATES ACROSS THE ANCESTOR CHAIN ARE ONE MEMBER (R5, PY-R5-01) ──────
        //
        // The DIRECT path above collapses same-kind candidates (a class can publish two symbols
        // for one member: Python `@overload` stubs beside the implementation, or a body annotation
        // beside the instance assignment). This inherited path did NOT mirror that rule, so a
        // subclass calling an overloaded base method (or a base property declared twice) was
        // `ambiguousInChain` — a decline caused only by the base carrying the same member twice.
        //
        // The rule stays a fact about the CANDIDATES, not a language switch: every inherited
        // candidate must share the SAME kind and the SAME target name (membersOf already filtered
        // by the target name and the call/use kind filter), and the answer is the smallest id
        // as text so it is stable across runs. `uses` read narrowing mirrors the direct path: a
        // read (`isBareRead`/`isFieldAccess`) narrows on a method-vs-property mix, while a `calls`
        // row still declines on a mix. Measured on requests: `self._encode_params` (five overloads
        // on RequestEncodingMixin, inherited by PreparedRequest) and `self.username`/`self.password`
        // (two properties on HTTPBasicAuth, inherited by HTTPProxyAuth) are 4 rows that were
        // declined with `withdrawn-owner-without-provable-member` while the direct path's rule
        // binds the identical shape.
        let inheritedNarrowed = [...inherited.values()]
        if (
          row.relationship_type === "uses" &&
          (metadata.isBareRead === true || metadata.isFieldAccess === true) &&
          new Set(inheritedNarrowed.map((m) => m.kind)).size > 1
        ) {
          const READ_KINDS: ReadonlySet<string> = new Set(["property", "constant", "enum_member", "variable"])
          const readCands = inheritedNarrowed.filter((m) => READ_KINDS.has(m.kind))
          if (readCands.length > 0) inheritedNarrowed = readCands
        }
        const inheritedKinds = new Set(inheritedNarrowed.map((m) => m.kind))
        if (inheritedKinds.size === 1) {
          let pick = inheritedNarrowed[0]!
          for (const m of inheritedNarrowed) if (m.id < pick.id) pick = m
          bind(row, pick.id)
          out.inheritedResolved++
          out.sameKindDuplicateResolved++
          out.resolved++
        } else {
          out.ambiguousInChain++
        }
      }
    }
    // ---- THE `this.` RECEIVER CHANNEL (ledger L-1) --------------------------------------------
    //
    // The loop above can only answer rows that carry `metadata.owner`. That filter silently
    // excluded the single largest resolvable population in the store: a same-class method call
    // written `this.method()` carries NO owner key at all, so `if (!owner) continue` dropped it
    // before any rule could run.
    //
    // Measured on this repo at the time of the fix: 11,396 calls whose `calleeExpression` starts
    // `this.`, of which 10,484 are a single-segment `this.method` (the other 912 are property
    // chains like `this.rows.get`, whose owner is the FIELD's type, not the enclosing class — they
    // are deliberately left to the typed-resolution path and are NOT this channel's input).
    // Of the 10,484, **10,432 have a source symbol with an `owner_symbol_id`, and 10,429 resolve
    // to exactly one member of that owner.** Only 52 of the whole 11,396 were bound.
    //
    // The identity is already stored: the CALLER's own `owner_symbol_id` is its enclosing class.
    // No name matching, no inference, no guessing — a method named `save` on the caller's owner is
    // the target, and if the owner declares no such member or more than one, this channel declines
    // exactly as the name channel does.
    try {
      // `this.m()` AND `super.m()` — THE INHERITED CALLS. Before this, a method declared on an
      // ancestor (often in another file: `class Child extends Base` with `hello(){return
      // this.greet()}` where `greet` lives on `Base`) was declined because the owner's OWN member
      // map lacks the name; the review measured `this.m` across files 0 of 17 and `super.m` 0 of 12.
      // The ancestor chain is available from `superTypesById` (brain_symbol.super_types / heritage
      // edges), so both anchors resolve through it exactly as the owner-name channel already does.
      const thisCandidates = rawDb
        .prepare(
          `SELECT r.id, r.target_external, r.metadata,
                  s.id AS source_symbol_id, s.owner_symbol_id AS source_owner_id
             FROM brain_relationship r
             JOIN brain_symbol s ON s.id = r.source_symbol_id
            WHERE r.project_id = ?
              AND r.relationship_type = 'calls'
              AND r.target_symbol_id IS NULL
              AND r.target_external IS NOT NULL AND r.target_external != ''
              AND (s.owner_symbol_id IS NOT NULL AND s.owner_symbol_id != ''
                   OR s.id IN (SELECT target_symbol_id FROM brain_relationship
                                WHERE project_id = ? AND relationship_type = 'contains'
                                  AND target_symbol_id IS NOT NULL))
              AND r.metadata IS NOT NULL
              AND (r.metadata LIKE '%"calleeExpression":"this.%'
                   OR r.metadata LIKE '%"calleeExpression":"super.%')`,
        )
        .all(projectId, projectId) as Array<{
          id: string
          target_external: string
          source_owner_id: string | null
          source_symbol_id: string
          metadata: string
        }>
      let thisResolved = 0
      let thisDeclined = 0
      let superResolved = 0
      const inheritedOwnerOf = (ownerId: string, member: string): string | null => {
        const chain = ancestorsOf(ownerId)
        if (chain.length === 0) return null
        const inherited = new Map<string, { id: string; kind: string }>()
        for (const ancId of chain) {
          const byName2 = membersByOwner.get(ancId)
          for (const m of byName2?.get(member) ?? []) inherited.set(m.id, m)
        }
        if (inherited.size !== 1) return null
        return [...inherited.values()][0]!.id
      }
      for (const row of thisCandidates) {
        // A property CHAIN (`this.rows.get`) is not a same-class call: its receiver is a FIELD
        // whose type this channel cannot know, so binding it by the last segment would be a guess.
        //
        // THE TEST MUST USE `calleeExpression`, NOT `target_external`. The store keeps only the
        // LAST SEGMENT in `target_external` (`this.rows.get` -> "get"), so a `.includes(".")`
        // check on that column never fires and bound 17 field chains to arbitrary same-named
        // methods during the first run of this channel. Measured, then fixed here.
        let callee = ""
        try {
          const md = JSON.parse(String(row.metadata ?? "{}"))
          if (md && typeof md.calleeExpression === "string") callee = md.calleeExpression
        } catch { /* unparseable metadata: this channel declines rather than guessing */ }
        if (callee.startsWith("this.")) {
          const segments = callee.slice("this.".length).split(".")
          if (segments.length !== 1 || segments[0] !== String(row.target_external)) { thisDeclined++; continue }
          // The source's owner: the stored column when the analyzer could fill it (class methods),
          // else the owner derived from the `contains` edge (ES5 prototype members — JA-009).
          // `derivedOwnerByMember` maps the MEMBER's id to the symbol that contains it, which for
          // `Animal.prototype.speak = function(){ this.walk() }` is the `Animal` function symbol.
          const ownerId = String(row.source_owner_id ?? "") ||
            derivedOwnerByMember.get(String(row.source_symbol_id ?? "")) || ""
          // IDENTITY, NOT NAME: the owner here is the source symbol's OWN owner_symbol_id (or the
          // derived `contains` owner). A class-expression binding (a constant/variable symbol,
          // outside CLASS_LIKE) is still a real container when it owns members — and there is no
          // name lookup here, so no rival class can capture the call. (JA-003 / JA-A02, 2026-12-26)
          if (!ownerId || (!classLikeIds.has(ownerId) && !membersByOwner.has(ownerId))) { thisDeclined++; continue }
          // (1) the owner's OWN member map; (2) absent there, the ancestor chain (inherited).
          const owned = membersByOwner.get(ownerId)
          const decls = [...(owned?.get(String(row.target_external)) ?? [])]
          if (decls.length === 1) {
            bind({ id: row.id, target_symbol_id: null }, decls[0]!.id)
            thisResolved++
            continue
          }
          if (decls.length === 0) {
            const inherited = inheritedOwnerOf(ownerId, String(row.target_external))
            if (inherited) {
              bind({ id: row.id, target_symbol_id: null }, inherited)
              thisResolved++
              continue
            }
          }
          thisDeclined++
          continue
        }
        if (callee.startsWith("super.")) {
          // `super.m()` resolves against the PARENT of the enclosing class — the receiver is the
          // base class, not the class that writes the call. Parent from `superTypesById` (or the
          // heritage edges); then the parent's own members, then its ancestors.
          const segments = callee.slice("super.".length).split(".")
          if (segments.length !== 1 || segments[0] !== String(row.target_external)) { thisDeclined++; continue }
          const ownerId = String(row.source_owner_id ?? "") ||
            derivedOwnerByMember.get(String(row.source_symbol_id ?? "")) || ""
          if (!ownerId || !classLikeIds.has(ownerId)) { thisDeclined++; continue }
          let parentId: string | null = null
          for (const pname of superTypesById.get(ownerId) ?? []) {
            parentId = parentByName(pname)
            if (parentId) break
          }
          if (!parentId) { thisDeclined++; continue }
          const parentMembers = [...(membersByOwner.get(parentId)?.get(String(row.target_external)) ?? [])]
          if (parentMembers.length === 1) {
            bind({ id: row.id, target_symbol_id: null }, parentMembers[0]!.id)
            superResolved++
            continue
          }
          if (parentMembers.length === 0) {
            const inherited = inheritedOwnerOf(parentId, String(row.target_external))
            if (inherited) {
              bind({ id: row.id, target_symbol_id: null }, inherited)
              superResolved++
              continue
            }
          }
          thisDeclined++
          continue
        }
        thisDeclined++
      }
      out.thisReceiverResolved = thisResolved
      out.thisReceiverDeclined = thisDeclined
      out.superReceiverResolved = superResolved
      out.resolved += thisResolved + superResolved
    } catch {
      // A store without `owner_symbol_id` on calls simply yields nothing here; the name channel
      // above already did what it could.
    }

    if (opts.reconcile) {
      const clear = rawDb.prepare(
        `UPDATE brain_relationship SET target_symbol_id = NULL, is_cross_file = 0,
                ${withdrawMetadataSql("reconcile-owner-no-member")}
          WHERE id = ?`,
      )
      for (const id of consideredResolved) {
        if (resolvedRows.has(id)) continue
        clear.run(id)
        reconciledChanges++
      }
      out.reconciledChanges = reconciledChanges
    }
  } catch {
    // Keep successful decisions if a later lookup fails. Unprocessed rows keep
    // their prior binding; this best-effort pass does not roll earlier writes back.
  }
  return out
}
