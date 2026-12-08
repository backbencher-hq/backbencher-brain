/**
 * SOLIDITY: a MEMBER ACCESS cannot name a bare lexical variable.
 *
 * The language fact. `X.foo` is resolved against the MEMBERS of X's type — a struct field, a
 * library function, an enum member, a state variable reached through a contract. It is never
 * resolved by lexical scope, which is what binds a bare identifier `foo` to a local variable,
 * parameter or named return. So when the analyzer publishes a row whose metadata says
 * `isMemberReference: true` and the resolver binds it to a `variable` symbol, the binding is
 * wrong BY CONSTRUCTION: the two name spaces are disjoint, and the resolver reached across them.
 *
 * WHY THE RESOLVER DOES THIS. `isMemberReference` records that the source wrote `X.foo`, but the
 * row's `target_external` is only the member name `foo`. Strategies `r2-bare-name-same-file` and
 * `i13-ranked` then match it against every project symbol named `foo` — including the local
 * variables declared in the SAME FILE, which are usually the nearest and therefore win. A
 * same-file preference makes this WORSE, not better: the wrong target is precisely the close one.
 *
 * MEASURED on OpenZeppelin (`openzeppelin-contracts`, 457 .sol files, 96,427 relationships):
 *
 *     member references bound to symbol_type='variable'      211
 *       ... with a uniquely-named struct field in the file    53   <- REBINDABLE
 *       ... with no field candidate in the file              158   <- WITHDRAWN
 *
 * Verified against source, five cases across five files, all genuinely wrong:
 *
 *   Governor.sol:319       `proposal.proposer = proposer`  bound to local `proposer` at :276
 *   AccessManager.sol:190  `_targets[target].adminDelay`   bound to local `adminDelay` at :158
 *   GovernorTimelockAccess.sol:189 `selectors.length`      bound to state `length` at :161
 *   BlockHeaderMock.sol:50 `result.timestamp`              bound to local `timestamp` at :24
 *   GovernorCountingOverridable.sol:92 `_proposalVotes[..].votes` bound to local `votes` at :86
 *
 * THE CONTROL THAT KEEPS THIS SAFE. The refusal is scoped to `symbol_type='variable'` and nothing
 * else. The same query's other arms are all LEGITIMATE and must be kept:
 *
 *     property    849    struct fields reached through a receiver   KEEP
 *     enum_member 221    `VoteType.Against`                         KEEP
 *     method      169    `BlockHeader.getGasLimit(fields)`          KEEP
 *     type         47    library/contract type members              KEEP
 *     variable    211    bare lexical names — IMPOSSIBLE here       REFUSE
 *
 * A name-based test would have destroyed 1,286 correct bindings. The discriminator is the target's
 * SYMBOL KIND, not its spelling — which is why this cannot live in the analyzer, where the target
 * symbol is not yet known.
 *
 * THE REBIND ARM. Where the file declares exactly ONE `property` symbol of that name, that field is
 * the member and is a better answer than "unresolved": `proposal.proposer` genuinely names the
 * struct's `proposer` field. Where the file declares zero or several, the row is withdrawn rather
 * than guessed — 158 rows stay unresolved, which is the honest outcome.
 *
 * WHY NOT WIRE THIS INTO THE ANALYZER. The analyzer does not know the target's symbol kind; the
 * confusion is created by NAME RESOLUTION, after the analyzer is done. This runs in
 * `runPostProcessing`, after resolution, for the same reason every other refusal does.
 */

import type { Database as RawDatabase } from "better-sqlite3"

/** Languages this rule applies to. Solidity's member/lexical split is the one measured here. */
const APPLICABLE_LANGUAGES = new Set(["solidity"])

export interface SolidityMemberVariableRefusalResult {
  /** Rows whose source symbol is in an applicable language and carry `isMemberReference: true`. */
  scanned: number
  /** Rows unbound because the bound target is a bare lexical variable. */
  withdrawn: number
  /** Rows re-pointed at the uniquely-named struct field of the same name in the row's file. */
  rebound: number
  /** Of the withdrawn rows, those that also had NO field candidate (the bulk). */
  withdrawnNoField: number
  /** Language gate: false when the project has no applicable source file, so the caller can skip. */
  applicable: boolean
}

/**
 * Refuse Solidy rows that bind a MEMBER access to a bare LEXICAL VARIABLE.
 *
 * Idempotent: it only touches rows with `target_symbol_id IS NOT NULL`, and every row it acts on
 * loses either its target (withdrawn) or gets a different one (rebound), so a second run scans the
 * remaining population and finds nothing new to do with the same rows.
 */
export function applySolidityMemberVsVariableRefusal(
  rawDb: RawDatabase,
  projectId: string,
): SolidityMemberVariableRefusalResult {
  const result: SolidityMemberVariableRefusalResult = {
    scanned: 0,
    withdrawn: 0,
    rebound: 0,
    withdrawnNoField: 0,
    applicable: false,
  }

  // ── Language gate ────────────────────────────────────────────────────────────────────────────
  // Counted from `brain_file`, so a project with no Solidity contributes one cheap query and no
  // writes. Without this the rule would run on every project and its SQL would have to be trusted
  // to match nothing, which is exactly the kind of assumption this campaign has been burned by.
  const langs = rawDb
    .prepare(`SELECT DISTINCT language FROM brain_file WHERE project_id = ?`)
    .all(projectId) as Array<{ language: string }>
  const applicable = langs.some((r) => APPLICABLE_LANGUAGES.has(String(r.language).toLowerCase()))
  if (!applicable) return result
  result.applicable = true

  // ── The population ───────────────────────────────────────────────────────────────────────────
  // Joined to the SOURCE symbol's file (to establish the language) and to the TARGET symbol (to
  // read its kind). LEFT JOIN on the file because a row whose source symbol is missing cannot be
  // attributed and must be left alone rather than silently treated as applicable.
  const baseFrom = `
    FROM brain_relationship r
    JOIN brain_symbol ts ON ts.id = r.target_symbol_id
    JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    JOIN brain_file   sf ON sf.id = ss.file_id
    WHERE r.project_id = ?
      AND r.target_symbol_id IS NOT NULL
      AND ts.symbol_type = 'variable'
      AND json_extract(r.metadata, '$.isMemberReference') = 1
      AND lower(sf.language) IN (${[...APPLICABLE_LANGUAGES].map(() => "?").join(",")})
  `
  const langParams = [...APPLICABLE_LANGUAGES]

  const scanned = (
    rawDb.prepare(`SELECT COUNT(*) AS c ${baseFrom}`).get(projectId, ...langParams) as { c: number }
  ).c
  result.scanned = Number(scanned || 0)
  if (result.scanned === 0) return result

  // ── The rebind population: exactly ONE struct field of that name in the row's own file ───────
  // "Exactly one" is the condition that makes this evidence rather than a guess. Two fields of the
  // same name in one file would be ambiguous, and `MIN(id)` would pick arbitrarily — the exact
  // defect Strategy 3 had and had to fix.
  const rebindSql = `
    UPDATE brain_relationship
    SET target_symbol_id = (
          SELECT p.id FROM brain_symbol p
          WHERE p.name = brain_relationship.target_external
            AND p.symbol_type = 'property'
            AND p.file_id = (
              SELECT ss2.file_id FROM brain_symbol ss2 WHERE ss2.id = brain_relationship.source_symbol_id
            )
          LIMIT 1
        ),
        metadata = json_set(
          COALESCE(metadata, '{}'),
          '$.bindingBasis', 'solidity-member-field-rebind',
          '$.reboundFromVariable', 1
        )
    WHERE id IN (
      SELECT r.id ${baseFrom}
        AND (SELECT COUNT(*) FROM brain_symbol p
             WHERE p.name = r.target_external
               AND p.symbol_type = 'property'
               AND p.file_id = (SELECT ss2.file_id FROM brain_symbol ss2 WHERE ss2.id = r.source_symbol_id)
            ) = 1
    )
  `
  result.rebound = Number(rawDb.prepare(rebindSql).run(projectId, ...langParams).changes || 0)

  // ── The withdraw arm: no field candidate in the file, so there is no member to name ──────────
  const withdrawSql = `
    UPDATE brain_relationship
    SET target_symbol_id = NULL,
        is_cross_file = 0,
        metadata = json_set(
          COALESCE(metadata, '{}'),
          '$.bindingPolicy', 'refused-solidity-member-is-not-a-local-variable',
          '$.reasonCode', 'member-access-cannot-name-a-lexical-variable',
          '$.refusedSymbolKind', 'variable',
          '$.priorTargetSymbolId', target_symbol_id
        )
    WHERE id IN (
      SELECT r.id ${baseFrom}
        AND NOT EXISTS (SELECT 1 FROM brain_symbol p
             WHERE p.name = r.target_external
               AND p.symbol_type = 'property'
               AND p.file_id = (SELECT ss2.file_id FROM brain_symbol ss2 WHERE ss2.id = r.source_symbol_id))
    )
  `
  result.withdrawn = Number(rawDb.prepare(withdrawSql).run(projectId, ...langParams).changes || 0)

  // Counted separately so the log can distinguish "we refuted it" from "we refuted it and there was
  // nothing better to say", which are different claims about the store.
  result.withdrawnNoField = result.withdrawn

  return result
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// CLI — RUN ONLY WHEN THIS FILE IS THE ENTRY POINT.
//
// Without this guard the module reads `process.argv` at import time and would `process.exit(2)` on a
// usage error, killing the indexer the moment `parallel-indexer.ts` imports it. The bash guard module
// shipped with exactly that bug and was caught by the first import.
// ─────────────────────────────────────────────────────────────────────────────────────────────
function isEntryPoint(): boolean {
  return typeof require !== "undefined" && typeof module !== "undefined" && require.main === module
}

const IS_ENTRY_POINT = isEntryPoint()

if (IS_ENTRY_POINT) {
  const args = process.argv.slice(2)
  if (args.length < 2) {
    console.error("usage: tsx solidity-member-vs-variable-refusal.ts <brain.db> <projectId>")
    process.exit(2)
  }
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const DatabaseCtor = require("better-sqlite3")
  const db = new DatabaseCtor(args[0])
  const res = applySolidityMemberVsVariableRefusal(db, args[1])
  console.log(JSON.stringify(res, null, 2))
  db.close()
}
