/**
 * RUBY-SCOPED MODULE-OWNER RESOLUTION — the receiver-carrying rows whose owner is a MODULE.
 *
 * ## The defect this closes, measured
 *
 * `member-owner-resolution.ts` resolves a receiver-carrying row only against owners drawn from
 *
 *     const CLASS_LIKE = ["class", "interface", "trait", "enum"] as const
 *
 * **`module` is not in that list.** In PHP that is correct — a PHP class, interface, trait or enum
 * is what a receiver can be, and `member-owner-resolution`'s own docstring records that the kind
 * filter is MIRRORED from the php reason-census so the pass moves the number that lane priced.
 *
 * Ruby is not PHP. `Sinatra::Helpers`, `Sinatra::ContentFor`, `Sinatra::Delegator` and a test
 * harness's `RouteAddedTest` are all `symbol_type='module'`, and a module's `def self.x` is reached
 * by exactly the receiver the pass already understands. So every such row misses
 * `byName.get(owner)`, is counted `ownerNotInPopulation`, and keeps the withdrawal it was given:
 *
 *     test/route_added_hook_test.rb   module RouteAddedTest
 *       :5   def self.routes ; @routes ; end
 *       :15  RouteAddedTest.routes.clear      <- withdrawn, target IS :5
 *
 *     sinatra-contrib/lib/sinatra/content_for.rb   module ContentFor
 *       :135  content_blocks[key.to_sym] << ...   <- withdrawn
 *       :191  def content_blocks                  <- declared, same module, same file
 *
 * MEASURED on the ruby sinatra store (17,877 rows): 49 withdrawn rows have a target declared under
 * the same owner in the same file, and **45 of the 49 have a `module` owner** (the other 4 are a
 * different and smaller question — e.g. `lib/sinatra/base.rb:376` `Base.mime_type(type)`, which is
 * ambiguous against three project-wide `mime_type` declarations).
 *
 * ## WHY THIS IS A SEPARATE PASS AND NOT A WIDENED `CLASS_LIKE`
 *
 * Widening the shared constant would change `member-owner-resolution` for php, typescript,
 * javascript, java and python in the same commit, and the module's docstring states the filter is
 * the priced one. The honest shape is a pass whose SQL is scoped to ruby SOURCES, so no other
 * language can move: `sf.language = 'ruby'` is the only door in, and a store with no ruby rows is
 * one indexed query and nothing else.
 *
 * ## The rule — deliberately narrower than "a module declares it"
 *
 *   1. the row is `calls`, is ruby-sourced, and carries `metadata.owner`;
 *   2. exactly ONE `symbol_type='module'` symbol in the project carries that name — a module name
 *      shared by two declarations is a guess, and stays declined. MEASURED: of 287 unbound
 *      module-owned ruby rows, **181 are declined by this rule alone** (several modules share the
 *      owner spelling, e.g. `Helpers` is `Sinatra::Helpers` and `Sinatra::RespondWith::Helpers`).
 *      Quoting 287 as the size of this class would overstate it roughly six-fold;
 *   3. exactly ONE member of that module carries the leaf name, and its kind is callable
 *      (`method`/`function`/`constructor`). Two members decline: "which one" between two
 *      declarations is not something this pass may decide.
 *
 * Property targets are NOT bound here. A ruby `attr_accessor` member is stored as `property`, and
 * admitting a property into a `calls` resolution is a rule the ts lane already priced (TS-T1: only
 * when the stored `return_type` declares a callable type). Ruby publishes no `return_type` for an
 * `attr_accessor`, so the conservative answer is to leave those 5 rows declined and NAME them rather
 * than invent a rule — see the report's residual note.
 *
 * ## What it writes, and why the withdrawal policy must be cleared
 *
 * A bound row carrying `bindingPolicy='withdrawn-owner-without-provable-member'` is the exact
 * contradiction the fleet already paid for in typescript (294,494 bound rows still carrying a
 * `withdrawn-` policy). So this pass REMOVES `bindingPolicy` as it binds, and records its own proof
 * in `bindingBasis` where a binding's evidence belongs.
 *
 * This pass is a REBIND, not a relabel: the contract's `resolved` count RISES by exactly the number
 * it binds. That is asserted by the caller, not assumed.
 */
import type Database from "better-sqlite3"

export interface RubyModuleOwnerResult {
  /** Unbound ruby `calls` rows carrying an owner. */
  scanned: number
  /** Bound: a single module owns the name and declares exactly one callable member of it. */
  bound: number
  /** Declined: no module of that name in the project. */
  ownerNotAModule: number
  /** Declined: more than one module shares the owner spelling. */
  ownerAmbiguous: number
  /** Declined: the module declares no member of the leaf name. */
  noSuchMember: number
  /** Declined: the module declares more than one member of the leaf name. */
  memberAmbiguous: number
  /** Declined: the only member of that name is not a callable kind (an `attr_accessor` property). */
  notCallable: number
}

/** The kinds a `calls` target may have. Mirrors `FILTER_KINDS.calls` in member-owner-resolution.ts. */
const CALLABLE_KINDS = ["method", "function", "constructor"] as const

/** The binding basis this pass records, so a reader can tell which proof produced the edge. */
export const RUBY_MODULE_OWNER_BASIS = "ruby-module-owner"

export function resolveRubyModuleOwners(
  rawDb: Database.Database | any,
  projectId: string,
): RubyModuleOwnerResult {
  const out: RubyModuleOwnerResult = {
    scanned: 0, bound: 0, ownerNotAModule: 0,
    ownerAmbiguous: 0, noSuchMember: 0, memberAmbiguous: 0, notCallable: 0,
  }

  // Module symbols by their BARE name — the spelling `metadata.owner` carries.
  const modulesByName = new Map<string, string[]>()
  for (const r of rawDb
    .prepare(
      `SELECT id, name FROM brain_symbol
        WHERE project_id = ? AND symbol_type = 'module' AND name IS NOT NULL AND name <> ''`,
    )
    .all(projectId) as Array<{ id: string; name: string }>) {
    const list = modulesByName.get(r.name) ?? (modulesByName.set(r.name, []), modulesByName.get(r.name)!)
    list.push(String(r.id))
  }
  if (modulesByName.size === 0) return out

  const memberCount = rawDb.prepare(
    `SELECT COUNT(*) AS n FROM brain_symbol
      WHERE project_id = ? AND owner_symbol_id = ? AND name = ?
        AND symbol_type IN (${CALLABLE_KINDS.map(() => "?").join(", ")})`,
  )
  const memberOne = rawDb.prepare(
    `SELECT id FROM brain_symbol
      WHERE project_id = ? AND owner_symbol_id = ? AND name = ?
        AND symbol_type IN (${CALLABLE_KINDS.map(() => "?").join(", ")})
      LIMIT 1`,
  )
  const anyMemberCount = rawDb.prepare(
    `SELECT COUNT(*) AS n FROM brain_symbol
      WHERE project_id = ? AND owner_symbol_id = ? AND name = ?`,
  )

  // EVERY door into this pass is here: relationship_type, ruby source language, and no target.
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.metadata AS metadata, r.target_external AS leaf
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file sf ON sf.id = ss.file_id
        WHERE r.project_id = ?
          AND r.relationship_type = 'calls'
          AND r.target_symbol_id IS NULL
          AND r.target_external IS NOT NULL AND r.target_external <> ''
          AND r.metadata IS NOT NULL AND r.metadata LIKE '%"owner":%'
          AND lower(COALESCE(sf.language, '')) = 'ruby'`,
    )
    .all(projectId) as Array<{ id: string; metadata: string; leaf: string }>

  // A bound row must not keep a withdrawal policy — the contradiction the ts lane paid for.
  const bind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?,
            metadata = json_set(
              json_remove(COALESCE(metadata, '{}'), '$.bindingPolicy', '$.withdrawnReason'),
              '$.bindingBasis', '${RUBY_MODULE_OWNER_BASIS}')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  for (const row of rows) {
    out.scanned++
    let owner = ""
    try {
      const md = JSON.parse(String(row.metadata ?? "{}"))
      if (md && typeof md === "object" && typeof (md as any).owner === "string") owner = (md as any).owner
    } catch { /* unparseable metadata is not an owner */ }
    if (!owner) continue

    const moduleIds = modulesByName.get(owner)
    if (!moduleIds || moduleIds.length === 0) { out.ownerNotAModule++; continue }
    if (moduleIds.length > 1) { out.ownerAmbiguous++; continue }
    const ownerId = moduleIds[0]!

    const callable = Number(
      (memberCount.get(projectId, ownerId, row.leaf, ...CALLABLE_KINDS) as any)?.n ?? 0,
    )
    if (callable === 0) {
      // Distinguish "no member at all" from "a member that is not callable", so the report can
      // name the attr_accessor residual instead of hiding it inside one counter.
      const any = Number((anyMemberCount.get(projectId, ownerId, row.leaf) as any)?.n ?? 0)
      if (any > 0) out.notCallable++
      else out.noSuchMember++
      continue
    }
    if (callable > 1) { out.memberAmbiguous++; continue }

    const target = (memberOne.get(projectId, ownerId, row.leaf, ...CALLABLE_KINDS) as any)?.id
    if (!target) { out.noSuchMember++; continue }
    const res = bind.run(String(target), String(row.id), projectId)
    if (Number((res as any)?.changes ?? 0) > 0) out.bound++
  }

  return out
}
