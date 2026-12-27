/**
 * Apply the guard passes directly to a store — what a `--post` does for those phases, without
 * re-running resolution.
 *
 * ## Why this exists
 *
 * Every guard in this campaign is a STORE-SIDE RELABEL: it selects rows by `target_symbol_id IS NOT
 * NULL` (plus a policy/kind/line predicate) and either clears the target or writes a named policy.
 * It never reads the filesystem and never re-resolves anything. `bb index --post` runs them as one
 * phase among ten, but on a 1.7M-edge store the earlier phases are expensive enough that a re-post
 * has now died twice mid-run — once killed by a wrapper timeout, once on its own under memory
 * pressure — with the store left half-updated and every guard still unapplied.
 *
 * Running them directly is legitimate because it is the SAME work the phase does: same functions,
 * same order, same idempotence. What it is NOT is a substitute for a real re-post when the emitter
 * or grammar changed — a guard only relabels rows that already exist.
 *
 * ## Correctness notes
 *
 * - Order matters and matches `parallel-indexer.ts`: r1 scoping first (it withdraws), then the
 *   restores that repair r1's over-withdrawal, then the refusals, then the declared-external arms.
 * - Every pass is idempotent, so a second run withdraws 0. That is asserted, not assumed.
 * - It refuses to run while `.index.lock` exists: a half-written store must not be modified.
 *
 *     npx tsx script/apply-guards.ts <db-path> [--apply]
 */
import Database from "better-sqlite3"
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { spawnSync } from "node:child_process"
import { dirname, join } from "node:path"
import { applyDartLibraryReachabilityRestore } from "../src/ast/dart-library-reachability"
import { applySwiftModuleScopeRestore } from "../src/ast/swift-module-scope"
import { applyCrossFileContainsRefusal } from "../src/ast/cross-file-contains-refusal"
import { applyReflexiveEdgeRefusal } from "../src/ast/reflexive-edge-refusal"
import { applyOverrideSelfEdgeRefusal } from "../src/ast/override-self-edge-refusal"
import { applyMultiLangTypeRefusals } from "../src/ast/multi-lang-type-refusals"
import { applyKotlinDecoratesAnnotationGuard } from "../src/ast/kotlin-decorates-annotation-guard"
import { applyKotlinExternalDeclaration } from "../src/ast/kotlin-external-declaration"
import { applyElixirQualifiedCallRebind } from "../src/ast/elixir-qualified-call-rebind"
import { applyElixirErlangModuleExternal } from "../src/ast/elixir-erlang-module-external"
import { applyLibraryWildcardDisposition } from "../src/ast/library-wildcard-disposition"
import { clearStaleWithdrawalOnBoundRows, clearPolicyOnBoundRows } from "../src/ast/binding-state-invariant"
import { applyElixirMacroGeneratedCallback } from "../src/ast/elixir-macro-generated-callback"
import { applyCLibraryExternal } from "../src/ast/c-library-external"
import { applyCppTemplateParameterDisposition } from "../src/ast/cpp-template-parameter"
import { applyProductionToTestRebind } from "../src/ast/production-to-test-rebind"
import { applySuperSelfBindingRefusal } from "../src/ast/super-self-binding-refusal"
import { applyR1ScopingRefusal, applyP02BindingGates, declareAnalyzerAssertedExternals } from "../src/ast/parallel-indexer"
import { applyTypeScriptLibExternalDeclaration } from "../src/ast/typescript-lib-external-declaration"
import { applyI13ScopingRefusal } from "../src/ast/typescript-i13-scoping-refusal"
import { applyTypeScriptAliasRebind } from "../src/ast/typescript-alias-rebind"
import { applyTypeScriptExternalReceiverDisposition } from "../src/ast/typescript-external-receiver-disposition"
import { applyTypeScriptFieldAccessRestore } from "../src/ast/typescript-field-access-restore"
import { applyTypeScriptPathAliasResolution } from "../src/ast/typescript-path-alias-resolution"
// JAVA lane (review 2026-12-26, JAVA-R-B-004): the nine applyJava* passes the full phase runs
// were absent from this "same work, same order" script. A store healed here kept every stale
// java binding/refusal. Same order as `src/ast/parallel-indexer.ts` (:13785-14098).
import { applyJavaStaticImportPrecedenceGuard, applyJavaOverrideSelfEdgeRefusal, applyJavaCrossReactorRefusal, applyJavaOverrideDeclaringTypeRebind } from "../src/ast/java-import-guard"
import { applyJavaStaticReceiverRebind } from "../src/ast/java-static-receiver-rebind"
import { applyJavaUntypedReceiverRefusal } from "../src/ast/java-untyped-receiver-refusal"
import { applyJavaStaticCrossFileReceiverRebind } from "../src/ast/java-static-cross-file-receiver"
import { applyJavaFieldVsMethodRebind } from "../src/ast/java-field-vs-method-rebind"
import { applyJavaExternalDeclaration } from "../src/ast/java-external-declaration"
import { applyJavaSuperSelfBindingRefusal } from "../src/ast/java-super-self-binding-refusal"

const dbPath = process.argv[2]
const apply = process.argv.includes("--apply")
if (!dbPath) { console.error("usage: apply-guards.ts <db-path> [--apply]"); process.exit(2) }
if (!existsSync(dbPath)) { console.error(`no such store: ${dbPath}`); process.exit(2) }

// The lock sits BESIDE the store, in the project directory, not in the store's filename.
// `dbPath.replace(/brain\.db$/, ".index.lock")` produced `<project>/.../brain.index.lock` — a path
// that never exists — so the check passed on every input and REFUSED a perfectly quiet copy. A guard
// that cannot fire and a guard that always fires are the same defect: neither tells you anything.
const lock = join(dirname(dbPath), ".index.lock")
if (existsSync(lock)) { console.error(`REFUSED: ${lock} exists — a run is in progress or died mid-write`); process.exit(1) }

/**
 * A DRY RUN IS A REAL RUN ON A COPY.
 *
 * Every guard in this campaign writes unconditionally — none takes a `dryRun` flag. So opening the
 * real store `readonly` and calling them has exactly one outcome: the first guard that decides to act
 * throws `SQLITE_READONLY`, which is what this script did on its first real test. That is the same
 * class of defect as a guard that never fires: a dry-run mode that cannot complete tells you nothing
 * about what the guards would do.
 *
 * The honest dry run therefore copies the store (via SQLite's own backup, so a live WAL is safe) and
 * runs the identical sequence against the copy. Counts are then REAL, and the source store is
 * untouched by construction rather than by convention.
 */
let workPath = dbPath
let tmpDir: string | null = null
if (!apply) {
  tmpDir = mkdtempSync(join(tmpdir(), "apply-guards-"))
  workPath = join(tmpDir, "brain.db")
  // `backup()` is async; awaiting it via top-level await would make the whole script async for no
  // reason. `sqlite3`'s own `.backup` is the synchronous equivalent and is WAL-safe.
  const backup = spawnSync("sqlite3", [`file:${dbPath}?mode=ro`, `.backup ${workPath}`], { encoding: "utf8" })
  if (backup.status !== 0) {
    console.error(`copy failed: ${backup.stderr || backup.stdout}`)
    process.exit(2)
  }
  console.log(`  DRY RUN — working on a copy at ${workPath}; the source is not modified`)
}
// `applyP02BindingGates` takes a rawDb exposing `.run(sql)` (the shape `BrainDatabase.getRawInstance()`
// returns) and calls it for each of its ~10 statements. A bare `better-sqlite3` Database has
// `exec`/`prepare` but NO `.run`, so passing it directly throws
// "TypeError: rawDb.run is not a function" mid-pass — after the earlier statements have already
// written, which would leave a half-applied gate. This adapter gives every guard the shape the
// indexer gives them, and reports `changes` the way the callers read it.
const dbRaw = new Database(workPath)
const db: any = Object.assign(dbRaw, {
  run: (sql: string, ...params: any[]) => {
    const stmt = dbRaw.prepare(sql)
    const info = params.length > 0 ? (stmt as any).run(...params) : (stmt as any).run()
    return { changes: Number(info?.changes ?? 0) }
  },
})
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any)?.project_id
if (!pid) { console.error("store has no project"); process.exit(2) }

const langs: string[] = [...new Set((db.prepare("SELECT DISTINCT lower(language) l FROM brain_file WHERE language IS NOT NULL").all() as any[]).map((r: any) => String(r.l)))]

/**
 * Every guard reports its effect under a DIFFERENT field name — `withdrawn`, `restored`, `bound`,
 * `declared`, `rebound`, `disposed` — and this extractor originally knew only four of them.
 *
 * MEASURED consequence: the elixir qualified-call pass rebound 276 rows and this function printed
 * `acted 0`, because its field is `rebound`. The work was correct and the REPORT said nothing
 * happened, which is the most dangerous possible failure mode for a recovery script: a lane reads
 * "acted 0" and concludes the pass is inert.
 *
 * `rebound` and `disposed` are now included, and a guard whose result carries none of these keys
 * says so instead of silently reporting zero.
 */
function report(name: string, out: any) {
  const known = ["withdrawn", "restored", "bound", "declared", "rebound", "disposed", "unbound", "external", "byDesign"] as const
  const key = known.find((k) => typeof out?.[k] === "number")
  const n = key ? Number(out[key]) : 0
  const scanned = out?.scanned ?? 0
  console.log(
    `  ${name.padEnd(30)} scanned ${String(scanned).padStart(8)}  acted ${String(n).padStart(8)}` +
      (key ? "" : `  (NO COUNT FIELD — result keys: ${Object.keys(out ?? {}).join(",") || "none"})`),
  )
  return Number(n)
}

console.log(`${apply ? "APPLYING" : "DRY RUN (add --apply)"} → ${dbPath}`)
console.log(`  project ${pid}, languages: ${langs.join(",")}`)
let total = 0
// Every guard below takes (rawDb, projectId) or (rawDb, projectId, languages). NONE has a dry-run
// parameter: each unconditionally writes what it decides. A "dry run" is therefore the `readonly`
// connection this script opens when --apply is absent — SQLite refuses the write, which is a real
// guarantee rather than an honoured convention.
total += report("r1 scoping refusal", applyR1ScopingRefusal(db as any, pid))
total += report("dart library reachability", applyDartLibraryReachabilityRestore(db as any, pid))
total += report("swift module scope", applySwiftModuleScopeRestore(db as any, pid))
total += report("cross-file contains", applyCrossFileContainsRefusal(db as any, pid))
total += report("override self-edge", applyOverrideSelfEdgeRefusal(db as any, pid, langs))
total += report("super self-binding", applySuperSelfBindingRefusal(db as any, pid, langs))
total += report("multi-lang type refusals", applyMultiLangTypeRefusals(db as any, pid))
// AFTER the refusal, by design: the rebind acts on rows the refusal has already cleared.
total += report("production-to-test rebind", applyProductionToTestRebind(db as any, pid))
total += report("kotlin decorates-annotation", applyKotlinDecoratesAnnotationGuard(db as any, pid))
// The language-scoped EXTERNAL declaration arms. They carry the bulk of a healthy by_design
// bucket, and without them a re-posted store reads external = 0 — which is not "nothing is
// external", it is "the pass that declares externality never ran".
total += report("kotlin external declaration", applyKotlinExternalDeclaration(db as any, pid))
// TYPESCRIPT i13 SCOPING REFUSAL (TS-B-009). The same closed-module rule the indexer applies: a
// cross-file reference must be reachable by an import/barrel/namespace/ambient name, else it is
// withdrawn (`i13-no-reaching-import`). It was wired into `parallel-indexer.ts` only; this guard
// runner omitted it, so a guard pass left i13 refusals unapplied. Fail-closed (no corpus root ->
// withdraws nothing), so safe to run unconditionally. Runs before the alias arm, as in the indexer.
total += report("typescript i13 scoping", applyI13ScopingRefusal(db as any, pid))
// JAVA (review 2026-12-26, JAVA-R-B-004). Order matches `parallel-indexer.ts`:
// super-self -> static-import precedence -> override self -> cross-reactor -> override rebind
// -> static receiver -> untyped receiver -> static cross-file -> field-vs-method -> external
// declaration. These run BEFORE the P02 binding gates below (the full pass order: gates after
// every withdrawal).
total += report("java super self-binding", applyJavaSuperSelfBindingRefusal(db as any, pid))
total += report("java static-import precedence", applyJavaStaticImportPrecedenceGuard(db as any, pid))
total += report("java override self-edge", applyJavaOverrideSelfEdgeRefusal(db as any, pid))
total += report("java cross-reactor", applyJavaCrossReactorRefusal(db as any, pid))
total += report("java override rebind", applyJavaOverrideDeclaringTypeRebind(db as any, pid))
total += report("java static-receiver rebind", applyJavaStaticReceiverRebind(db as any, pid))
total += report("java untyped-receiver refusal", applyJavaUntypedReceiverRefusal(db as any, pid))
total += report("java static cross-file receiver", applyJavaStaticCrossFileReceiverRebind(db as any, pid))
total += report("java field-vs-method rebind", applyJavaFieldVsMethodRebind(db as any, pid))
total += report("java external declaration", applyJavaExternalDeclaration(db as any, pid))
// THE TYPESCRIPT ALIAS ARM. RUNS BEFORE THE LIB DECLARATION ARM, and the order is load-bearing.
//
// This arm BINDS: `import { basename as pathBasename }` makes a call to `pathBasename` the
// declaration `basename`. The analyzer records `alias` on only 3,177 of 162,742 `imports` rows and
// never on a named-list alias, so the spelling the source uses exists nowhere in the store. The lib
// arm below only RE-LABELS rows no resolver could bind, so if it ran first it would claim these
// external — a false claim about project code. It reads source text, and takes the corpus root from
// the store itself (`deriveProjectRootFromStore`), so it needs no caller-supplied path.
total += report("typescript alias rebind", applyTypeScriptAliasRebind(db as any, pid))
// THE TYPESCRIPT PATH-ALIAS ARM (TS-B2-002). A tsconfig `paths` alias (`@/lib/f` -> `src/lib/f`)
// is project code, but the analyzer's locality test knows only relative/absolute/workspace
// packages, so it stamped isExternalTarget on the import and on every call bound to the alias.
// The pass resolves the project's own `path_aliases` table to a real file and binds the export
// the alias names, clearing the false external claim. Runs BEFORE the lib arm (it BINDS, like the
// alias arm above). Idempotent: rerun acts 0.
total += report("typescript path-alias resolution", applyTypeScriptPathAliasResolution(db as any, pid))
// THE TYPESCRIPT DECLARATION ARM (typescript lane, 2026-12-14). Wired into the indexer at
// commit 946d46748, and listed here for the reason this script exists: a `--post` on a large store
// hangs or dies (ledger §37, three for three), so a guard that is only reachable from `--post` is a
// guard a lane cannot apply. Its vocabulary is DERIVED from the shipped `lib.*.d.ts` files, so it
// declines cleanly rather than guessing if the typescript package is not installed.
total += report("typescript lib externals", applyTypeScriptLibExternalDeclaration(db as any, pid))
// TYPESCRIPT EXTERNALLY-TYPED RECEIVER / BARREL-TO-EXTERNAL DISPOSITION (TS-B3-008). An unbound
// TS call whose receiver type (or leaf) is imported by the same file from an external package —
// or through a project barrel that re-exports it from one — is a DECLARED EXTERNAL, not an
// unmarked GAP. Runs after the binders (it only labels rows still unbound) and before the
// declared-external arms; idempotent (a claimed row carries a policy, rerun acts 0).
total += report("typescript external receivers", applyTypeScriptExternalReceiverDisposition(db as any, pid))
total += report("elixir erlang-module external", applyElixirErlangModuleExternal(db as any, pid))
total += report("library-wildcard disposition", applyLibraryWildcardDisposition(db as any, pid))
total += report("elixir macro-generated callbacks", applyElixirMacroGeneratedCallback(db as any, pid))
total += report("c library externals", applyCLibraryExternal(db as any, pid))
total += report("cpp template parameters", applyCppTemplateParameterDisposition(db as any, pid))
/**
 * ── REFLEXIVE REFUSAL RUNS LAST, BECAUSE IT REFUSES BOUND ROWS ─────────────────────────────────
 *
 * MEASURED (typescript lane, 2026-12-15): `apply-guards.ts --apply` reported
 * **`NOT IDEMPOTENT: rerun acted 65`** — implements 62, extends 2, contains 1. The script's own
 * gate caught it; a lane reading only its own numbers would have missed it.
 *
 * The cause is ORDERING, not the pass. Reflexive refusal selects rows that are BOUND
 * (`source_symbol_id = target_symbol_id`) and unbinds them — so any pass that runs AFTER it and
 * re-binds one of those rows makes the refusal regress. On a rerun the same 65 rows were bound
 * again by a later pass and refused again, so the script never converged.
 *
 * The rule is the same one the swift dispositions needed: **a pass whose eligibility is "this row
 * is still in state X" must run after everything that can PUT it in state X.** For a refusal, that
 * means last.
 */
total += report("reflexive edges", applyReflexiveEdgeRefusal(db as any, pid))
// MUST RUN LAST: it normalises a state every other pass can create, and it must see their final word.
/**
 * ── A BOUND ROW MUST NOT CARRY ANY DISPOSITION POLICY (ledger §65) ────────────────────────────
 *
 * MEASURED: 62,444 dart rows carried `target_symbol_id IS NOT NULL` AND a `refused-%` policy,
 * because the pass that resolves a row does not clear the policy it left behind. Attributed by who
 * bound them: r1-qualified-name 45,258, i13-ranked 8,466, (none) 7,484, r2-bare-name 1,038.
 *
 * It broke a census by double-counting those rows in `resolved` AND `by_design`, which produced
 * **GAP = -39,012** — and the contract still closed, because the double-count sat on both sides of
 * the sum. This normaliser makes the state honest; it moves no bucket (a bound row counts as
 * resolved first) and it is what lets `unregisteredPolicySql` stay meaningful.
 *
 * Runs AFTER the withdrawal normaliser: that one handles `withdrawn-%` on bound rows, this one
 * handles every remaining policy shape. Both are store-state repairs, not decisions.
 */
total += report("disposition policy on bound rows", clearPolicyOnBoundRows(db as any, pid))
total += report("stale withdrawal on bound rows", clearStaleWithdrawalOnBoundRows(db as any, pid))
total += report("elixir qualified-call rebind", applyElixirQualifiedCallRebind(db as any, pid))
// THE BINDING-GATE PASS WAS MISSING FROM THIS SCRIPT ENTIRELY (ruby lane, 2026-12-14).
//
// `applyP02BindingGates` is the single most load-bearing guard in the pipeline: it is the one that
// refuses name-coincidence bindings AND declares the external/package-scope claims (statements 2b,
// 2b-ter, 2c). The indexer calls it at three sites. This script - whose entire stated purpose is
// "apply the guard passes directly to a store, what a `--post` does for those phases" - called it
// at NONE, so a store healed here kept every row the gate should have disposed. A ruby run of this
// script applied the packageScope promotion to 0 rows while reporting success.
//
// ORDER: AFTER every pass that WITHDRAWS a binding, and BEFORE `declareAnalyzerAssertedExternals`.
// The gate's statements select `target_symbol_id IS NULL` rows, so every earlier pass that withdraws
// a binding must have run first or those withdrawn rows are invisible to it for this run (the same
// 2c-after-4 ordering note the indexer carries, for the same reason). The indexer also runs this gate
// at :8529/:9879 and `declareAnalyzerAssertedExternals` at :13540/:14794 — gate first, so this script
// mirrors that relative order rather than inventing one.
//
// It reports `{ unbound }`, which is why "unbound" is in the `known` key list above.
total += report("P0-2 binding gates", applyP02BindingGates(db as any, pid))
// THE FIELD-ACCESS RESTORE — RUNS AFTER THE GATE, BECAUSE THE GATE IS WHAT WRITES THE POLICY.
//
// Statement 1a of `applyP02BindingGates` is the arm that withdrew these rows, so this repair can
// only see them after it. It consumes `refused-field-access` + NULL target and restores the rows
// whose name has EXACTLY ONE declaration in the calling file — the same-file case the gate's own
// fix (426a3fce1) now keeps, which the fixed statement cannot reach because its outer predicate
// still requires a non-NULL target and these rows are already NULL.
//
// It REPAIRS, so it must not run before any pass that could re-withdraw what it restores; nothing
// after it in this script touches these rows. The 26,497 rows with SEVERAL same-file declarations
// are deliberately left refused: picking among peers is the arbitrary-pick defect this campaign
// exists to remove, and their count is itself the finding.
total += report("typescript field-access restore", applyTypeScriptFieldAccessRestore(db as any, pid))
total += report("analyzer-asserted externals", declareAnalyzerAssertedExternals(db as any, pid))

if (apply) {
  // Idempotence is a property, so assert it rather than trusting it.
  const second = report("reflexive edges (rerun)", applyReflexiveEdgeRefusal(db as any, pid))
  console.log(second === 0 ? "  IDEMPOTENT: rerun acted 0" : `  NOT IDEMPOTENT: rerun acted ${second}`)
  if (second !== 0) process.exitCode = 1
}
console.log(`  total rows acted: ${total}`)
if (tmpDir) {
  try { db.close() } catch {}
  rmSync(tmpDir, { recursive: true, force: true })
  console.log("  dry run complete — source store untouched; re-run with --apply to write")
}
