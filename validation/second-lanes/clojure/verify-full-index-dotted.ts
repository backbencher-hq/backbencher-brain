// FALSIFIER for the FULL-INDEX wiring of `resolveDottedTargets` — and therefore of the clojure
// qualified-binding arm it carries.
//
// ── THE DEFECT THIS PROVES ────────────────────────────────────────────────────────────────────────
//
// `applyClojureQualifiedExactBindings` (src/ast/clojure-qualified-binding.ts) is correct: its own
// falsifier (`verify-qualified-binding.ts`) passes 3/3 against the real store. But it is reached
// ONLY from `resolveDottedTargets`, and `resolveDottedTargets` has exactly ONE call site in the
// repository — `parallel-indexer.ts:14861`, on the BOUNDED INCREMENTAL path. The full
// `bb index --force` sequence (`resolveRelationships`, parallel-indexer.ts:8833) never calls it.
//
// A fix nobody reaches is not a fix. This script measures the reach.
//
// ── WHAT IT DOES ─────────────────────────────────────────────────────────────────────────────────
//
// Two INDEPENDENT replays, each on its OWN copy of the store, each running the real production
// deciders in the full pass's order and then the real deferred gates:
//
//   RUN A (CONTROL)  resolveNameTargets -> resolveImportTargets -> resolveRankedBareNameTargets
//                    -> claimOwnerCarryingTargets -> applyP02BindingGates
//                    i.e. the full sequence exactly as `resolveRelationships` runs it TODAY.
//   RUN B (PATCHED)  the same sequence WITH `resolveDottedTargets` inserted at the proposed
//                    position (after the ranked pass, before the owner-channel claim).
//
// The A/B form is deliberate: a single-store replay cannot tell "the dotted call bound these" from
// "the ranked pass bound these and the dotted call did nothing", and the ranked pass DOES bind part
// of this population (measured: 108 -> 842). The difference between two whole sequences is the only
// number that answers the question.
//
// ── ARMS ────────────────────────────────────────────────────────────────────────────────────────
//
//   ARM 1  control-reproduces-defect  RUN A leaves the qualified-call population where the store has
//                                     it: 108 bound. This is the defect, reproduced from the
//                                     production functions rather than quoted from a report.
//   ARM 2  dotted-moves-it            RUN B binds the population. This is what the patch buys.
//   ARM 3  survives-the-gate          RUN B's bindings survive the REAL deferred
//                                     `applyP02BindingGates`. The arm retires the `strict-absent`
//                                     marker it overrules; without that retirement the gate
//                                     re-withdraws every row it bound (the failure the arm's own
//                                     header records: 170/170 -> 0/170).
//   ARM 4  control-open               a qualified target the project does NOT declare stays UNBOUND
//                                     in RUN B. A bind here is a WRONG BINDING, which a coverage
//                                     metric cannot see — the L-1 class the gate exists to prevent.
//   ARM 5  position-is-inert-here     reports whether any of these rows carry the `owner` metadata
//                                     the owner-channel claim acts on, i.e. whether the proposed
//                                     position (before that claim) changes anything for THIS lane.
//                                     Reported, not asserted: the position is argued on principle,
//                                     and this arm says how much the principle costs here.
//
// RED/GREEN. This script does NOT depend on the patch: it reproduces the patched order by hand, so
// it can be run before the patch and still report what the patch would buy. It exits 0 when the
// arm sequence is the one the patch describes, 1 when an arm falsifies it.
//
// It never writes to the source store (`bb index` is never invoked; nothing under src/ is touched).
//
// usage: npx tsx validation/second-lanes/clojure/verify-full-index-dotted.ts <brain.db> [projectId]
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import Database from "better-sqlite3"
import {
  resolveDottedTargets,
  resolveImportTargets,
  resolveNameTargets,
  resolveRankedBareNameTargets,
} from "../../../src/ast/import-resolution"
import { claimOwnerCarryingTargets } from "../../../src/ast/member-owner-resolution"
import { applyP02BindingGates } from "../../../src/ast/parallel-indexer"
import { applyStrictAbsentContradictionRestore } from "../../../src/ast/strict-absent-contradiction-restore"

const srcDb = process.argv[2]
if (!srcDb || !fs.existsSync(srcDb)) {
  console.error(
    `usage: npx tsx validation/second-lanes/clojure/verify-full-index-dotted.ts <brain.db> [projectId]`,
  )
  process.exit(2)
}

// ── WORK ON COPIES. The passes are destructive and the store under test is evidence. ───────────
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "clj-full-dotted-"))
const copies: string[] = []

function openCopy(label: string): { real: Database.Database; db: any } {
  const dbPath = path.join(tmpRoot, `${label}.db`)
  fs.copyFileSync(srcDb, dbPath)
  for (const ext of ["-wal", "-shm"]) {
    if (fs.existsSync(srcDb + ext)) fs.copyFileSync(srcDb + ext, dbPath + ext)
  }
  copies.push(dbPath)
  const real = new Database(dbPath)
  // The shared resolvers call `db.run(sql)` for DDL, which better-sqlite3 exposes on a statement
  // rather than on the connection — the same shim the sibling falsifier uses. Every production
  // function here takes `MinimalDb`-shaped or `RawDatabase`-shaped handles and is satisfied by it.
  const db: any = {
    prepare: (sql: string) => real.prepare(sql),
    run: (sql: string, ...p: any[]) => real.prepare(sql).run(...p),
  }
  return { real, db }
}

const projectId =
  process.argv[3] ??
  (() => {
    const { real } = openCopy("probe")
    const p = (real.prepare(`SELECT project_id AS p FROM brain_file LIMIT 1`).get() as any)?.p
    real.close()
    return p
  })()

/** The population, defined by ROW SHAPE (not by the claim marker, which a pass may retire). */
function qualifiedCalls(real: Database.Database): { total: number; bound: number } {
  const r = real
    .prepare(
      `SELECT COUNT(*) AS total, SUM(CASE WHEN target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS bound
         FROM brain_relationship
        WHERE project_id = ? AND relationship_type = 'calls' AND instr(target_external, '/') > 0`,
    )
    .get(projectId) as any
  return { total: Number(r?.total ?? 0), bound: Number(r?.bound ?? 0) }
}

/** Rows the clojure arm's rule could decide: unbound, and the exact `qualified_name` declared once. */
function decidableUnbound(real: Database.Database): number {
  const r = real
    .prepare(
      `SELECT COUNT(*) AS c FROM brain_relationship r
        WHERE r.project_id = ? AND r.relationship_type = 'calls' AND instr(r.target_external, '/') > 0
          AND r.target_symbol_id IS NULL
          AND (SELECT COUNT(*) FROM brain_symbol s
                WHERE s.project_id = r.project_id AND s.qualified_name = r.target_external) = 1`,
    )
    .get(projectId) as any
  return Number(r?.c ?? 0)
}

/** Rows in the population carrying the `owner` metadata the owner-channel claim acts on. */
function ownerCarryingQualifiedCalls(real: Database.Database): number {
  const r = real
    .prepare(
      `SELECT COUNT(*) AS c FROM brain_relationship
        WHERE project_id = ? AND relationship_type = 'calls' AND instr(target_external, '/') > 0
          AND metadata IS NOT NULL AND metadata LIKE '%"owner":%'`,
    )
    .get(projectId) as any
  return Number(r?.c ?? 0)
}

/** The basis the clojure arm stamps. Only rows carrying it are the arm's own decision. */
const CLOJURE_BASIS = "clj-qualified-name-exact"

/**
 * The rows this arm bound, tracked BY BASIS so the gate arm can ask the only question that matters:
 * did the gate destroy the ARM'S OWN bindings, or did it refuse something else?
 *
 * This distinction is load-bearing and was measured: the dotted call binds 6,062 rows on this store,
 * of which 4,721 carry the clojure arm's basis and 384 are basis-less suffix/leaf guesses
 * (`cljs.core/*`, `cljs.core/+` — var spellings whose leaf is an operator). The gate legitimately
 * refuses those 384; it must not touch the 4,721. Reading the raw population total instead of the
 * arm's own basis conflates the two and reports a durability failure where there is none.
 */
function basisCensus(real: Database.Database): { clojure: number; total: number } {
  const rows = real
    .prepare(
      `SELECT COALESCE(json_extract(metadata, '$.bindingBasis'), '(none)') AS basis, COUNT(*) AS c
         FROM brain_relationship
        WHERE project_id = ? AND relationship_type = 'calls' AND instr(target_external, '/') > 0
          AND target_symbol_id IS NOT NULL
        GROUP BY basis`,
    )
    .all(projectId) as Array<{ basis: string; c: number }>
  const clojure = Number(rows.find((r) => r.basis === CLOJURE_BASIS)?.c ?? 0)
  const total = rows.reduce((a, r) => a + Number(r.c), 0)
  return { clojure, total }
}

type Replay = {
  label: string
  withDotted: boolean
  afterNames: { total: number; bound: number }
  afterDotted: { total: number; bound: number } | null
  dotted?: ReturnType<typeof resolveDottedTargets>
  afterOwner: { total: number; bound: number }
  afterOwnerBasis: { clojure: number; total: number }
  afterGate: { total: number; bound: number }
  afterGateBasis: { clojure: number; total: number }
  gateWithdrew: number
  restoreRestored: number
}

/**
 * Replay the full pass's decider sequence on a fresh copy.
 *
 * ORDER, and where the patch goes. Measured from the source:
 *   - `resolveRelationships` (:8833) runs strategies 1, 2, 3, 3b, 3c (the name arms), then
 *     `resolveImportTargets` (:8893, strategy 4, unscoped), then the `_i13_*` ranked plan, then
 *     `claimOwnerCarryingTargets` (:9892), then the gates.
 *   - the BOUNDED path (:14860) runs name -> dotted -> import -> ranked.
 * `resolveDottedTargets` is dotted + leaf + ranked-leaf, which the full pass already performs
 * INLINE at strategies 3/3b/3c. The verbatim copy of that block in the full pass is therefore the
 * historical cause of "two copies drift", and the minimal patch calls the shared function instead.
 * The one thing the inline block does NOT do is the clojure `ns/name` arm, which the shared
 * function runs at its end — so calling the shared function after the name arms is additive.
 *
 * Position chosen: AFTER the ranked plan, BEFORE the owner-channel claim. Reasons:
 *   (a) the dotted stages carry `target_symbol_id IS NULL`, so they can only ADD bindings — they
 *       never re-point a row an earlier name decider decided. Running them after the name arms is
 *       therefore equivalent to running them before, for the rows they own;
 *   (b) `claimOwnerCarryingTargets` RE-BINDS rows, and its own comment states the requirement: it
 *       must run "after every name-based strategy" so that the cross-language pass below sees the
 *       final target. Putting the dotted call before it satisfies that ordering for the new arm
 *       too, instead of introducing a second bypass;
 *   (c) the gates must run after BOTH, which they do — the arm retires the `strict-absent` marker
 *       precisely so the gate that follows cannot destroy its bindings.
 */
function replay(label: string, withDotted: boolean): Replay {
  const { real, db } = openCopy(label)
  const baseline = qualifiedCalls(real)

  const rName = resolveNameTargets(db, projectId)
  const rImport = resolveImportTargets(db, projectId)
  const rRanked = resolveRankedBareNameTargets(db, projectId)
  const afterNames = qualifiedCalls(real)
  console.log(
    `  [${label}] name arms: scanned ${rName.scanned} resolved ${rName.resolved} | ` +
      `import: scanned ${rImport.scanned} resolved ${rImport.resolved} | ` +
      `ranked i13: scanned ${rRanked.scanned} resolved ${rRanked.resolved} ` +
      `-> qualified calls ${baseline.bound} -> ${afterNames.bound} bound`,
  )

  let dotted: ReturnType<typeof resolveDottedTargets> | undefined
  let afterDotted: { total: number; bound: number } | null = null
  if (withDotted) {
    // UNSCOPED, exactly as the full pass calls its sibling deciders (`resolveImportTargets(rawDb,
    // projectId)` at :8893): the full pass reads the complete tables, so it has no `sourceFileIds`
    // to narrow by.
    dotted = resolveDottedTargets(db, projectId)
    afterDotted = qualifiedCalls(real)
    console.log(
      `  [${label}] dotted: scanned ${dotted.scanned} resolved ${dotted.resolved} ` +
        `(suffix ${dotted.byStage.suffix}, uniqueLeaf ${dotted.byStage.uniqueLeaf}, ` +
        `rankedLeaf ${dotted.byStage.rankedLeaf}) -> qualified calls ${afterDotted.bound} bound`,
    )
  }

  const owner = claimOwnerCarryingTargets(db, projectId)
  const afterOwner = qualifiedCalls(real)
  const afterOwnerBasis = basisCensus(real)
  console.log(
    `  [${label}] owner claim: scanned ${owner.scanned} withdrawn ${owner.withdrawn} ` +
      `resolved ${owner.resolved} -> qualified calls ${afterOwner.bound} bound ` +
      `(arm basis ${afterOwnerBasis.clojure})`,
  )

  const gate = applyP02BindingGates(db, projectId)
  const restore = applyStrictAbsentContradictionRestore(db as any, projectId)
  const afterGate = qualifiedCalls(real)
  const afterGateBasis = basisCensus(real)
  console.log(
    `  [${label}] gates: withdrew ${gate.unbound} | restore: scanned ${restore.scanned} ` +
      `restored ${restore.restored} -> qualified calls ${afterGate.bound} bound ` +
      `(arm basis ${afterGateBasis.clojure})`,
  )

  real.close()
  return {
    label,
    withDotted,
    afterNames,
    afterDotted,
    dotted,
    afterOwner,
    afterOwnerBasis,
    afterGate,
    afterGateBasis,
    gateWithdrew: gate.unbound,
    restoreRestored: restore.restored,
  }
}

const fails: string[] = []
const note = (s: string) => console.log(`  ${s}`)
const arm = (name: string, ok: boolean, detail: string | string[]) => {
  console.log(`\n[${ok ? "PASS" : "FAIL"}] ${name}`)
  for (const line of Array.isArray(detail) ? detail : String(detail).split("\n")) note(line)
  if (!ok) fails.push(name)
}

console.log(`store      : ${srcDb}`)
console.log(`projectId  : ${projectId}`)
console.log(`project    : copying to ${tmpRoot}\n`)

const A = replay("A-control", false)
const B = replay("B-patched", true)

// The store's own baseline, read directly so the report cannot be confused by any replay.
const storeBaseline = (() => {
  const { real } = openCopy("baseline")
  const b = qualifiedCalls(real)
  const d = decidableUnbound(real)
  const o = ownerCarryingQualifiedCalls(real)
  real.close()
  return { ...b, decidableUnbound: d, ownerCarrying: o }
})()

console.log("\n" + "─".repeat(96))

arm(
  "ARM 1 control-reproduces-defect: the full sequence as it runs TODAY leaves the population unbound",
  A.afterGate.bound === storeBaseline.bound,
  [
    `store baseline qualified calls : ${storeBaseline.bound} / ${storeBaseline.total} bound`,
    `RUN A after the name arms      : ${A.afterNames.bound} / ${A.afterNames.total} bound`,
    `RUN A after the gates          : ${A.afterGate.bound} / ${A.afterGate.total} bound`,
    `decidable-and-unbound before any replay: ${storeBaseline.decidableUnbound}`,
    A.afterGate.bound === storeBaseline.bound
      ? `the full sequence is NET ZERO for this population: the name arms lift it to ${A.afterNames.bound} and \`applyP02BindingGates\` puts every one of them back (${A.afterNames.bound} -> ${A.afterGate.bound}). The ${storeBaseline.decidableUnbound} rows that exact qualified_name equality decides are left unbound by the sequence that a \`--force\` run performs.`
      : `the full sequence moves ${A.afterGate.bound - storeBaseline.bound} row(s) of this population net; the defect is ${storeBaseline.bound} bound of ${storeBaseline.total}`,
  ],
)

const gained = B.afterGate.bound - A.afterGate.bound
arm(
  "ARM 2 dotted-moves-it: inserting the dotted call binds the population",
  gained > 0,
  [
    `RUN A (control, after gates) : ${A.afterGate.bound} / ${A.afterGate.total} bound`,
    `RUN B (patched, after gates) : ${B.afterGate.bound} / ${B.afterGate.total} bound`,
    `movement attributable to the dotted call: +${gained}`,
    `resolveDottedTargets reported: scanned ${B.dotted?.scanned ?? 0}, resolved ${B.dotted?.resolved ?? 0}`,
    `of which carry the arm's own basis (${CLOJURE_BASIS}): ${B.afterGateBasis.clojure}`,
    `rows whose exact qualified_name is declared exactly once (the arm's ceiling): ${storeBaseline.decidableUnbound}`,
    gained > 0
      ? `the pass binds ${gained} qualified-call row(s) no existing full-pass decider binds`
      : `NO MOVEMENT — the dotted call is redundant for this population, and the patch would buy nothing`,
  ],
)

const lostAfterGate = B.afterOwnerBasis.clojure - B.afterGateBasis.clojure
const populationLost = B.afterOwner.bound - B.afterGate.bound
const lostNotArm = populationLost - lostAfterGate
arm(
  "ARM 3 survives-the-gate: the ARM'S OWN bindings survive the REAL deferred binding gates",
  lostAfterGate === 0 && B.afterGateBasis.clojure > 0,
  [
    `RUN B arm-basis bindings before the gates: ${B.afterOwnerBasis.clojure}`,
    `RUN B arm-basis bindings after  the gates: ${B.afterGateBasis.clojure}`,
    `ARM BINDINGS LOST TO THE GATE      : ${lostAfterGate}`,
    `population bound before -> after    : ${B.afterOwner.bound} -> ${B.afterGate.bound} ` +
      `(${populationLost} row(s) lost, ${lostNotArm} of them NOT the arm's)`,
    `applyP02BindingGates withdrew ${B.gateWithdrew} row(s) project-wide; restore re-added ${B.restoreRestored}`,
    lostAfterGate === 0
      ? `the strict-absent marker retirement holds: every one of the arm's ${B.afterGateBasis.clojure} bindings is durable, and the ${lostNotArm} row(s) the gate did refuse carry NO arm basis (they are basis-less suffix/leaf guesses such as \`cljs.core/*\`, which is the gate working)`
      : `${lostAfterGate} ARM BINDING(S) WERE RE-REFUSED — the marker was not retired and the binding is not durable`,
  ],
)

// CONTROL: a target the project does not declare must stay unbound in RUN B.
const undeclared = (() => {
  const { real } = openCopy("control-open")
  // Re-run RUN B's deciders on this copy so the control is read from the same state.
  const db: any = {
    prepare: (sql: string) => real.prepare(sql),
    run: (sql: string, ...p: any[]) => real.prepare(sql).run(...p),
  }
  resolveNameTargets(db, projectId)
  resolveImportTargets(db, projectId)
  resolveRankedBareNameTargets(db, projectId)
  resolveDottedTargets(db, projectId)
  const rows = real
    .prepare(
      `SELECT r.target_external AS name,
              (SELECT COUNT(*) FROM brain_symbol s
                WHERE s.project_id = r.project_id AND s.qualified_name = r.target_external) AS decls,
              SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS bound,
              COUNT(*) AS total
         FROM brain_relationship r
        WHERE r.project_id = ? AND r.relationship_type = 'calls'
          AND instr(r.target_external, '/') > 0
        GROUP BY r.target_external
       HAVING decls = 0`,
    )
    .all(projectId) as Array<{ name: string; decls: number; bound: number; total: number }>
  real.close()
  return rows
})()
const wronglyBound = undeclared.filter((u) => Number(u.bound) > 0)
arm(
  "ARM 4 control-open: a qualified target the project does NOT declare stays unbound",
  wronglyBound.length === 0,
  [
    `undeclared qualified targets examined: ${undeclared.length}`,
    `rows under them: ${undeclared.reduce((a, u) => a + Number(u.total), 0)}`,
    `wrongly bound: ${wronglyBound.length}`,
    ...wronglyBound.slice(0, 8).map((u) => `WRONG BINDING: ${u.name} -> ${u.bound}/${u.total} row(s)`),
  ],
)

arm(
  "ARM 5 position-is-inert-here (reported, not asserted): does the owner claim touch these rows?",
  true,
  [
    `qualified-call rows carrying '"owner":' metadata: ${storeBaseline.ownerCarrying}`,
    `RUN B movement across the owner claim: ${B.afterOwner.bound - (B.afterDotted?.bound ?? B.afterNames.bound)}`,
    storeBaseline.ownerCarrying === 0
      ? `NONE of this lane's rows carry an owner claim, so placing the dotted call before or after it is INERT here. The position is chosen on principle (the claim must see final targets, by its own comment), and costs nothing measurable on this data.`
      : `${storeBaseline.ownerCarrying} row(s) carry an owner claim, so the position is LOAD-BEARING and must be before the claim.`,
  ],
)

// ── VERDICT ────────────────────────────────────────────────────────────────────────────────────
console.log("\n" + "─".repeat(96))
console.log(
  `qualified calls: ${storeBaseline.bound} / ${storeBaseline.total} bound in the store` +
    `  ->  A (today's full sequence) ${A.afterGate.bound}` +
    `  ->  B (with the dotted call) ${B.afterGate.bound}` +
    `  [arm basis ${B.afterGateBasis.clojure}]`,
)
const verdictOk = fails.length === 0
console.log(
  verdictOk
    ? "VERDICT: the dotted call belongs in the full path — every arm passed."
    : `VERDICT: ${fails.length} arm(s) failed — ${fails.join(", ")}`,
)

fs.rmSync(tmpRoot, { recursive: true, force: true })
process.exit(verdictOk ? 0 : 1)
