// Parallel Indexer v4 - Batch Processing to Avoid Event Loop Blocking
// Scales gracefully and avoids 500ms setup overhead per file

import { createRequire } from "node:module"
import { SYMBOL_NAME_UNIVERSAL_DENYLIST, SYMBOL_NAME_LANGUAGE_RESERVED, isDenylistedSymbolName } from "./symbol-name-rules"
import { sourceFileIdSql, crossFileSql } from "../brain/cross-file"
import { applyJavaOverrideSelfEdgeRefusal, applyJavaStaticImportPrecedenceGuard } from "./java-import-guard"
import { applyJavaCrossReactorRefusal, applyJavaOverrideDeclaringTypeRebind } from "./java-import-guard"
import { applyJavaStaticReceiverRebind } from "./java-static-receiver-rebind"
import { applyJavaUntypedReceiverRefusal } from "./java-untyped-receiver-refusal"
import { applyKotlinFieldVsMethodRebind } from "./kotlin-field-vs-method-rebind"
import { applyKotlinPropertyCallRefusal } from "./kotlin-calls-to-property-refusal"
import { applyKotlinAnonymousContainerRefusal } from "./kotlin-anonymous-container-refusal"
import { applyKotlinExternalDeclaration } from "./kotlin-external-declaration"
import { applySwiftStoreDispositions } from "./swift-store-dispositions"
import { applyFileLevelContainsBinding } from "./file-level-contains-binding"
import { applyFileLevelFieldAccessRestore } from "./file-level-field-access-restore"
import { applyTypeScriptLibExternalDeclaration } from "./typescript-lib-external-declaration"
import { applyTypeScriptAliasRebind } from "./typescript-alias-rebind"
import { resolveTypeScriptNamespaceOwners } from "./typescript-namespace-owner-resolution"
import { applyTypeScriptPathAliasResolution } from "./typescript-path-alias-resolution"
import { applyTypeScriptFieldAccessRestore } from "./typescript-field-access-restore"
import { applyTypeScriptExternalReceiverDisposition } from "./typescript-external-receiver-disposition"
import { applyGoStdlibPromotedMethods } from "./go-stdlib-promoted-method"
import { applyCLibraryExternal } from "./c-library-external"
import { applyCppTemplateParameterDisposition } from "./cpp-template-parameter"
import { clearPolicyOnBoundRows, clearStaleWithdrawalOnBoundRows } from "./binding-state-invariant"
import { applyElixirMacroGeneratedCallback } from "./elixir-macro-generated-callback"
import { applyKotlinDecoratesAnnotationGuard } from "./kotlin-decorates-annotation-guard"
import { applyCSharpExternalDeclaration } from "./csharp-external-declaration"
import { applyCSharpR1NamespaceReachability } from "./csharp-r1-namespace-reachability"
import { applyCSharpStaticQualifierRebind } from "./csharp-static-qualifier-rebind"
import { deriveProjectRoot } from "./bash-command-substitution-refusal"
import { applyCSharpOverloadArityRebind } from "./csharp-overload-arity-rebind"
import { applyCSharpBclStaticExternal } from "./csharp-bcl-static-external"
import { applyRustFieldVsMethodRebind } from "./rust-field-vs-method-rebind"
import { applyRustFieldCallRefusal } from "./rust-calls-to-field-refusal"
import { applyJavaFieldVsMethodRebind } from "./java-field-vs-method-rebind"
import { applyBashCommandSubstitutionRefusal } from "./bash-command-substitution-refusal"
import { applyPythonReceiverRootRefusal, applyPythonQualifiedBaseRefusal, describeRootFailure } from "./python-receiver-root-refusal"
import { applyI13ScopingRefusal } from "./typescript-i13-scoping-refusal"
import { applySolidityMemberVsVariableRefusal } from "./solidity-member-vs-variable-refusal"
import { applyStrictAbsentContradictionRestore } from "./strict-absent-contradiction-restore"
import { applyJavaSuperSelfBindingRefusal } from "./java-super-self-binding-refusal"
import { applySuperSelfBindingRefusal } from "./super-self-binding-refusal"
import { applyOverrideSelfEdgeRefusal } from "./override-self-edge-refusal"
import { applyMultiLangTypeRefusals } from "./multi-lang-type-refusals"
import { applyMemberCallNameOnlyRefusal } from "./member-call-name-only-refusal"
import { applyProductionToTestRebind, applyNonCodeTargetRebind } from "./production-to-test-rebind"
import { applyJsSameFilePreference } from "./js-same-file-preference"
import { applyJsImportProvableRebind } from "./js-import-provable-rebind"
import { applyJsFileLevelSameFileRebind } from "./js-file-level-same-file-rebind"
import { buildBindingIndex } from "./build-binding-index"
import { resolveImportBoundTargets } from "./binding-resolution"
import { applyDartLibraryReachabilityRestore } from "./dart-library-reachability"
import { applySwiftModuleScopeRestore } from "./swift-module-scope"
import { withdrawQualifiedExternalBindings, withdrawQualifiedWrongPackageBindings } from "./go-qualified-external-guard"
import { applyGoSamePackageRebind } from "./go-same-package-rebind"
import { applyGoExternalQualifierDisposition } from "./go-external-qualifier"
import { applyGoFieldTypeExternal } from "./go-field-type-external"
import {
  applyGoQualifierExternalDeclaration,
  applyGoImportExternalDeclaration,
  applyGoImportPackageDisposition,
} from "./go-qualifier-external-declaration"
import { resolveFileClaims } from "./file-claim-resolution"
import { applyJavaStaticCrossFileReceiverRebind } from "./java-static-cross-file-receiver"
import { applyJavaExternalDeclaration } from "./java-external-declaration"
import { applyCFamilyLinkageRefusal } from "./c-family-linkage-refusal"
import { applyCrossFileContainsRefusal } from "./cross-file-contains-refusal"
import { applyReflexiveEdgeRefusal } from "./reflexive-edge-refusal"
const require = createRequire(import.meta.url)

import * as os from "os"
import { cpus } from "os"
import * as path from "path"
import { fork, type ChildProcess } from "child_process"
import { readFileSync, realpathSync } from "fs"
import { bbWasmCandidates } from "../util/bb-data-dir"
import * as Log from "../tool/brain-log"
import {
  resolvePoolWorkerForkSafe,
  poolFailureLine,
  poolStartupTimeoutMs,
} from "./pool-diagnostics"
import type { ProjectID } from "../project/schema"
import { BrainDatabase } from "../brain/database"
import { resolveScopedProjectFile } from "./scoped-path"
import { inferGoReceiverEvidence } from "./go-receiver-types"
import { isIndexArtifactName, isIndexArtifactNameStrict, NON_CODE_LANGUAGES } from "./analysis-exclusions"
import { decideWatchdog, WATCHDOG_MIN_STALL_MS, WATCHDOG_TICK_MS } from "./watchdog-policy"
import { isTestFileCandidate } from "./test-classification"
import { createStoreDiagnostics } from "./store-diagnostics"
// M50.A2 (#764): dense-vector read accelerator (JSON stays the source of truth).
import { encodeVectorBlob, scanJsonVectorInto } from "../brain/semantic/vector-binary"
import { SemanticEngine } from "../brain/semantic/engine"
import { Bus } from "../bus"
import { BrainService } from "../brain/service"
import { readdir, stat, open } from "fs/promises"
import { computeAndStoreProjectHealth } from "./project-health"
// Cross-language EVIDENCE — the one writer of is_cross_language/bridge_mechanism,
// and the restricted replacement for the name-collision stamp this file used to
// carry. See the module header for the measured defect and the mechanism
// vocabulary.
//
// `CrossLanguageIntelligencePersister` used to be imported here and NEVER
// CALLED (ledger I5) — the dead half of the same story: the real engine existed,
// was wired to nothing, and its persister would have LABELLED name collisions
// cross-language had it ever run (its only predicate was
// `source.language !== target.language`, and its `bridge_mechanism` came from a
// free-text `metadata.communicationMechanism`). The import is gone.
//
// ── THE REASON ONCE RECORDED HERE IS NO LONGER THE REASON (ledger I4) ────────
//
// This block used to say the engine could not be wired because
// `CrossLanguageIntelligence.analyzePolyglotProjectFromDB` reconstructed every
// relation's language as the literal `"unknown"`, so persisting it would have
// been a no-op. THAT SPECIFIC BLOCKER IS GONE and the sentence was kept here past
// the date it stopped being true: I9 (`3fb878ad9`) made the mapper read the real
// `s.language`, and `71012c224` restricted the flag predicate to pairs where BOTH
// sides name a language and the two differ.
//
// XL-7: THE NUMBERS THAT USED TO BE HERE WERE A LABEL-BOUNDARY COUNT QUOTED AS A HAND-OFF
// COUNT. It quoted a candidate-edge total and then a smaller figure as the number of REAL
// hand-offs. That smaller figure was how many rows the LABEL predicate admitted — rows where
// both endpoints name a language — and it was presented as a hand-off count, which is a
// different claim entirely. A label boundary says two endpoints HAVE language tags; it says
// nothing about whether a mechanism connects them. The evidenced count is the number of rows
// carrying a `bridge_mechanism`, and that is the number a reader needs.
//
// Neither figure is restated here as a literal, because a frozen count in a comment is how
// the previous one went stale. The measured comparison lives in
// `script/xl/verify-xl7-boundary-vs-evidence.mts`, which recomputes both from the store and
// fails if a row advertises a cross-language fact without a mechanism behind it.
//
// `validation/m14/verify-cross-language-label.ts` holds the label predicate itself at 18/18.
//
// So the engine is not unwired because it cannot see languages. It is unwired
// because WIRING IT WOULD DESTROY THIS MODULE'S OUTPUT, measured on a copy:
//
//   * BOTH writers stamp the same two columns (`is_cross_language`,
//     `bridge_mechanism`), and `CrossLanguageIntelligencePersister` matches rows
//     on `(source_symbol_id, target_symbol_id, relationship_type)` — the SAME
//     identity this pass marks on. Handed the 18 evidenced pairs it UPDATEd all
//     18: `bridge_mechanism` stayed in-vocabulary, but `metadata.evidenceClass`
//     and `metadata.xlDerived` — the fields step 5 reads back and the backbone
//     gate asserts — were REPLACED with `{crossLanguageData:{...}}`, and
//     `confidence` was rewritten 0.9 -> 0.8 on every one.
//   * Its vocabulary is FREE TEXT, not this module's closed set. Its own
//     `metadata.communicationMechanism` arm emits `"HTTP"`, `"Kafka"`,
//     `"JNI"`, `"data_transfer"`, … — NONE of the six declared mechanisms — so
//     it cannot even express the mechanism this pass writes.
//   * It fails on 215,526 symbol rows (`definition.context.annotations is not
//     iterable`) and its data-flow phase reads `dataFlow.dataFlows` while the
//     reconstruction builds `flows`, so it does not complete either.
//
// Only and exactly ONE of the two may own the columns, and that is this pass:
// it is the declared contract, it is idempotent, and it is the one the gate
// reads. Wiring the persister is therefore not a pending task to be picked up —
// it is a change that would have to delete this writer first. The measurement
// that settles it lives in validation/m14/results/archive/cross-language-wiring.json.
import { applyCrossLanguageEvidence, writeCrossLanguagePhaseOutcome } from "./cross-language-evidence"
import { bridgeFactRefusal } from "./bridge-contract"
import { pairStoredBridgeFacts } from "./bridge-pairing"
import { applyMacroIncludeBinding } from "./macro-include-binding"
import { detectLanguageFromPath } from "./language-detection"
import { goImportExternality, goPackageDirForSpecifier, moduleInfoForProject } from "./go-module"
import { withdrawGoBareCalleeBindings } from "./go-bare-callee-guard"
import { loadProjectPathAliases } from "./path-aliases"
import { applyPathAliasCandidates } from "./path-aliases"
import { candidatePaths } from "./import-resolution"
import { writeLiveStatus } from "./index-status"
import { acquireIndexLock, type IndexLockHandle } from "./index-lock"
import { checkpointWal } from "./index-space"
import {
  relativeImporterFileIds,
  resolveDottedTargets,
  resolveImportLane,
  resolveImportTargets,
  resolveNameTargets,
  resolveRankedBareNameTargets,
} from "./import-resolution"
import { retargetCrossFileOverrides } from "./override-retarget"
import { retargetJuliaMethodTableBindings } from "./julia-binding-collapse"
import { claimOwnerCarryingTargets, resolveMemberTargetsByOwner } from "./member-owner-resolution"
import { resolveRubyModuleOwners } from "./ruby-module-owner-resolution"
import { resolveMarkdownStructuralReferents } from "./markdown-structural-referent"
import { reconcilePhpProjectOverrides } from "./php-project-overrides"
import { reconcilePhpTypeTargets } from "./php-type-resolution"
import { reconcilePhpFunctionTargets } from "./php-function-resolution"
import {
  deleteSecurityFlowsForFile,
  persistSecurityLeads,
  prepareSecurityFlowStatements,
  readSecurityFlows,
  securityLegacyEnabled,
} from "../intelligence/security/rebuild/store"
import { ASTEngine } from "./engine"

const log = Log.create({ service: "parallel-indexer" })

// ============================================================================
// PILLAR 3: LAYER-AWARE PAGERANK
// ============================================================================

export async function calculateGravityScores(
  projectId: ProjectID,
  // M40.A2: scoped mode — recompute gravity only for the given symbols.
  // Bounded incremental runs pass exactly the touched symbols (+ their direct
  // callers, whose in-degree PageRank boost changes). Each UPDATE below is
  // identical to the full pass except for the id-chunked scope, so scoped and
  // full runs can never diverge in formula.
  opts: { symbolIds?: string[] } = {},
) {
  const { BrainDatabase } = await import("../brain/database")
  const rawDb = await BrainDatabase.getRawInstance(projectId)
  const scopeIds = opts.symbolIds
  // M40.A2 guard: an EXPLICIT but empty scope is a no-op, never a full pass
  // (the bounded caller passes [] when nothing was touched).
  if (scopeIds != null && scopeIds.length === 0) return
  const CHUNK = 500
  const chunks: string[][] = scopeIds?.length
    ? Array.from({ length: Math.ceil(scopeIds.length / CHUNK) }, (_, i) => scopeIds.slice(i * CHUNK, (i + 1) * CHUNK))
    : []
  // In scoped mode each UPDATE runs per id-chunk with `AND id IN (...)`;
  // in full mode it runs once over the whole table (identical formula).
  const runScoped = (sql: string, params: any[] = []) => {
    if (!chunks.length) {
      rawDb.prepare(sql).run(...params)
      return
    }
    for (const chunk of chunks) {
      const placeholders = chunk.map(() => "?").join(",")
      rawDb.prepare(`${sql} AND brain_symbol.id IN (${placeholders})`).run(...params, ...chunk)
    }
  }

  // 1. Reset gravity scores to base complexity + visibility (fallback if needed)
  // (WHERE 1=1 gives scoped mode a valid anchor for its id filter)
  runScoped(`
     UPDATE brain_symbol
     SET gravity_score = (complexity * (CASE WHEN visibility = 'public' THEN 1.5 ELSE 1.0 END))
     WHERE 1=1
  `)

  // 2. PageRank increment (in-degree), SATURATED rather than linear.
  //
  // SC-13. This used to add `COUNT(*) * 5.0` — an unbounded linear in-degree term. It does not
  // measure importance, it measures reference COUNT, and it swamps the complexity term it is added
  // to: measured on the live index, a trivial accessor `check` (complexity 2) outranked `main`
  // (complexity 13) by 3.8x purely because more edges pointed at it, and **76% of the top-50 by
  // gravity had complexity <= 2**. A formula whose top-50 is three-quarters trivial is not a
  // ranking, and every ORDER BY gravity_score DESC inherited that.
  //
  // The fix keeps in-degree as signal but makes it SUBLINEAR and BOUNDED, so it can promote a
  // genuinely central helper without letting a constant's fan-in outrank real work:
  //
  //     boost = 5.0 * ln(1 + in_degree)     -- still 0 at 0 edges, still monotonic in degree,
  //                                             but 1,000 edges -> 5*6.9=34.5, not 5,000
  //
  // and the complexity term is now the DOMINANT scale rather than a rounding error beside it.
  // `ln` is available in SQLite only when maths extensions are compiled in, so this is written as
  // a bounded rational that needs no extension and is monotonic over the whole domain:
  //
  //     boost = 5.0 * in_degree / (1 + in_degree / 40.0)   -- saturates toward 200
  //
  // At in_degree=1 both forms differ slightly, but the ORDERING property is what matters and this
  // is exact, portable and cannot overflow. Scoped mode uses the identical expression.
  runScoped(`
     UPDATE brain_symbol
     SET gravity_score = gravity_score + (
        SELECT 5.0 * COUNT(*) / (1.0 + COUNT(*) / 40.0)
        FROM brain_relationship r
        WHERE r.target_symbol_id = brain_symbol.id
     )
     WHERE EXISTS (
        SELECT 1 FROM brain_relationship r WHERE r.target_symbol_id = brain_symbol.id
     )
  `)

  // 3. Architectural Weighting (Layers)
  runScoped(`
     UPDATE brain_symbol
     SET gravity_score = gravity_score * 2.0
     WHERE layer = 'core'
  `)

  // 3b. Service/db weighting (same formula, scoped id-chunk)
  runScoped(`
     UPDATE brain_symbol
     SET gravity_score = gravity_score * 1.5
     WHERE layer = 'service' OR layer = 'db'
  `)

  // 4. Test intelligence weighting (Tests themselves are lower gravity, but tested code is higher)
  runScoped(`
     UPDATE brain_symbol
     SET gravity_score = gravity_score * 0.5
     WHERE layer = 'test'
  `)
}

// ============================================================================
// CONFIGURATION
// ============================================================================

/**
 * How many `bb index` processes (this one included) are running on this host.
 *
 * Used ONLY to divide the default worker count, so concurrent corpora do not oversubscribe the CPU
 * and get each other's workers killed by the per-file watchdog. Returns 1 when the platform offers
 * no process listing, which reproduces the pre-existing behaviour exactly.
 *
 * Deliberately best-effort: a wrong answer costs some parallelism, never correctness. A failure to
 * enumerate is never an error.
 */
function activeIndexerCount(): number {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { execFileSync } = require("child_process")
    // `comm` AND `args`: matching the arguments alone counts the WRAPPER processes too. Measured
    // here, one real run produced three matches - two `bwrap` sandbox shells and the `bash -c`
    // launcher - each of which merely CONTAINS the string, so the divisor would have been 3x too
    // large and each indexer given a third of the workers it should have. Only a process whose
    // executable IS node and whose argument list is an actual `bb index` invocation counts.
    const out: string = execFileSync("ps", ["-eo", "comm=,args="], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 2000,
    })
    let n = 0
    for (const line of out.split("\n")) {
      const trimmed = line.trim()
      if (!trimmed) continue
      const sp = trimmed.indexOf(" ")
      const comm = sp === -1 ? trimmed : trimmed.slice(0, sp)
      const args = sp === -1 ? "" : trimmed.slice(sp + 1)
      if (comm !== "node" && comm !== "bun") continue
      // An invocation, not a mention: `node <path>/bb index <corpus>`.
      if (/\bnode\s+\S*bb\s+index\s+\S/.test(args) || /\bbun\s+\S*bb\s+index\s+\S/.test(args)) n++
    }
    return Math.max(1, n)
  } catch {
    return 1
  }
}

export const ParallelIndexerConfig = {
  // Concurrency tuning (leave some cores for the OS/DB).
  // BB_INDEX_CONCURRENCY (documented in docs/indexing/environment-variables.md) overrides the plateau;
  // the CLI's --concurrency flag sets the same number for one run. Bounded 1..64: below 1 cannot make
  // progress, and "more than 64" is not a tuning decision a laptop can honour.
  concurrency: (() => {
    const raw = Number(process.env.BB_INDEX_CONCURRENCY || 0)
    if (Number.isFinite(raw) && raw >= 1) return Math.max(1, Math.min(Math.floor(raw), 64))
    const plateau = Math.max(2, Math.min(cpus().length - 1, 12))
    // ── DIVIDE BY THE INDEXERS ALREADY RUNNING ON THIS HOST ──────────────────────────────────────
    //
    // The default used to be min(cpus-1, 12) regardless of what else was running. MEASURED on this
    // 8-core box: two concurrent `bb index` runs forked 7+7=14 workers onto 8 cores, load average
    // reached 19.5, and the per-file watchdog killed workers whose only fault was sharing the
    // machine. Each kill loses a FILE - u-kotlin and u-swift both ended
    // `missingAfterRecovery: 1` and were recorded `partial` for a file that never parsed.
    //
    // This is not operator error to be managed by hand: the campaign runs several corpora at once
    // by design, and the store lock is PER PROJECT, so it deliberately permits exactly this. Making
    // the default divide is the honest fix; an explicit BB_INDEX_CONCURRENCY or CLI --concurrency
    // still wins outright for a deliberate single run.
    return Math.max(2, Math.floor(plateau / activeIndexerCount()))
  })(),

  // Hard timeout per file in ms - worker gets KILLED if exceeded.
  // Env-configurable (BB_FILE_TIMEOUT_MS) so deterministic crash/timeout
  // fixtures can run without waiting 45s per file (M21.W1).
  fileTimeoutMs: Number(process.env.BB_FILE_TIMEOUT_MS || 45000),

  // Maximum file size to parse (larger files get basic extraction)
  maxFileSizeBytes: 1 * 1024 * 1024, // 1MB - skip huge YAML files that cause memory exhaustion

  // Max files per worker batch (lower = more responsive progress, higher = less IPC overhead)
  workerBatchSize: 10,

  // Max files to bulk insert into SQLite at once
  dbBatchSize: 100,

  // How often to emit progress events via the Bus (ms)
  progressUpdateMs: 100,

  // File extensions to index
  extensions: new Set([
    // === WEB TECHNOLOGIES ===
    ".ts",
    ".tsx",
    ".js",
    ".jsx",
    ".mjs",
    ".cjs",
    ".html",
    ".css",
    ".scss",
    ".sass",
    ".json",
    ".yaml",
    ".yml",
    ".svelte",
    ".vue",
    ".graphql",
    ".gql",
    // === SYSTEMS PROGRAMMING ===
    ".c",
    ".h",
    ".cpp",
    ".hpp",
    ".cc",
    ".cxx",
    ".rs",
    ".go",
    ".zig",
    // === ENTERPRISE & JVM ===
    ".java",
    ".kt",
    ".kts",
    ".scala",
    ".sc",
    ".groovy",
    // `.gsp` was listed here until the M60 #913 ruling (2026-09-24): an HTML template
    // is not Groovy source, and the registry no longer routes it. Note this Set is not
    // read anywhere — what admits a file is `hasValidExtension` → detectLanguageFromPath
    // below — so removing the entry is consistency, not control: a list nothing consults
    // cannot be the thing that admits a file, and it must not disagree with the registry
    // that does. script/m60/routing-outlier-census.ts gates the registry side.
    // === SCRIPTING & DYNAMIC ===
    ".py",
    ".pyw",
    ".rb",
    ".php",
    ".lua",
    ".pl",
    ".pm",
    ".t",
    ".perl",
    ".ex",
    ".exs",
    // === FUNCTIONAL PROGRAMMING ===
    ".hs",
    ".lhs",
    ".clj",
    ".cljs",
    ".cljc",
    ".edn",
    ".icl",
    ".dcl",
    // === MOBILE & MODERN ===
    ".swift",
    ".dart",
    // === MICROSOFT ECOSYSTEM ===
    ".cs",
    ".csx",
    ".fs",
    ".fsi",
    ".fsx",
    // === DATA SCIENCE & STATS ===
    ".r",
    ".R",
    ".sql",
    // === SHELL & SYSTEM ===
    ".sh",
    ".bash",
    ".zsh",
    ".ps1",
    ".psm1",
    ".psd1",
    // === INFRASTRUCTURE AS CODE ===
    ".tf",
    ".tfvars",
    ".tofu",
    ".hcl",
    // === ERLANG ===
    ".erl",
    ".hrl",
    // === OBJECTIVE-C ===
    ".m",
    ".mm",
    // === CONFIG, DOCS & ASSETS (engine-supported) ===
    ".toml",
    ".xml",
    ".xsd",
    ".dtd",
    ".md",
    ".markdown",
    ".svelte",
    ".nim",
    ".vb",
    ".vbs",
    ".bas",
    ".cls",
    ".frm",
    ".matlab",
    ".proto",
  ]),

  // Directories/files to skip entirely
  skipPatterns: [
    // === GENERATED & DEPENDENCY DIRECTORIES ===
    /\/node_modules\//,
    // NOT here either: /\/vendor\// . `vendor` is a build-output name in
    // Composer, where it holds third-party code — but it is a FIRST-PARTY
    // source name in Go (a vendored tree the project then edits) and in
    // TypeScript projects that keep curated first-party code under
    // src/vendor/. Measured on this corpus: src/vendor/format.ts is invisible
    // to the index, so the import that reaches it is reported as an unresolved
    // specifier and the file has no symbols, no complexity and no freshness —
    // for a file that is compiled into the product. node_modules is already
    // skipped by name, and that is where a dependency tree actually lives.
    /\/bower_components\//,
    /\/__pycache__\//,
    /\/\.venv\//,
    /\/venv\//,
    /\/env\//,
    /\/\.env/,
    /\/dist\//,
    /\/build\//,
    /\/out\//,
    /\/target\//,
    /\/\.next\//,
    /\/\.nuxt\//,
    /\/\.svelte-kit\//,
    /\/coverage\//,
    /\/\.nyc_output\//,
    /\/\.cache\//,
    /\/\.turbo\//,
    /\/\.git\//,
    /\/\.svn\//,
    /\/\.hg\//,
    /\/\.gradle\//,
    /\/\.idea\//,
    /\/\.vs\//,
    /\/Pods\//,
    /\/\.dart_tool\//,
    /\/\.pub-cache\//,
    /\/_build\//,
    /\/deps\//,
    /\/\.stack-work\//,
    /\/\.tox\//,
    /\/\.pytest_cache\//,
    /\/\.terraform\//,
    /\/bin\//,
    /\/obj\//,
    /\/storybook-static\//,
    /\/tree-sitter-clean\//,
    /\/\.bb_backups\//,
    // === MOBILE BUILD DIRECTORIES ===
    /\/android\/build\//,
    /\/ios\/build\//,
    /\/\.expo\//,
    /\/platforms\//,
    // === GENERATED FILES (case-insensitive — .NET uses PascalCase "Generated") ===
    /.*\.(generated|Generated|gen|Gen)\./i,
    /.*\.g\.(cs|ts|js|fs)$/i,
    /\/__generated__\//i,
    /\/generated\//i,
    /\/gen\//,
    // === MINIFIED & GENERATED FILES ===
    /.*\.min\./,
    /.*-min\./,
    /.*\.bundle\./,
    /.*\.chunk\./,
    /.*\.map$/,
    /.*\.d\.ts$/,
    // === LOCK FILES ===
    /package-lock\.json$/,
    /yarn\.lock$/,
    /pnpm-lock\.yaml$/,
    /bun\.lockb$/,
    // === LARGE AUTO-GENERATED SCHEMAS ===
    /openapi\.json$/,
    /swagger\.json$/,
    /schema\.json$/,
    // === AZURE & DATA LAKE ===
    /.*Az\..*\.json$/,
    /.*DataLake.*\.json$/,
    /.*PowerBI.*\.json$/,
    /.*Sftp.*\.json$/,
    /\/gen\/.*\.(ts|js)$/,
    // === PERFORMANCE & WEB ASSET DIRECTORIES ===
    // `/perf/` used to be here and in the compiled-mode list. Removed: it hid real
    // source in this repository (measured: 17 tracked files with a valid extension,
    // including the worker-pool gate), and a benchmark tree is a handful of small
    // files — hiding it is not worth hiding source by mistake. Projects that keep
    // generated benchmark data there can exclude it in .bbignore, which now also
    // works in reverse (`!path`) because the built-in rules became overridable.
    /\/Microbenchmarks\//,
    /\/wwwroot\//,
    /\/testassets\//,
    /\/benchmarkapps\//,
    // NOT here: /\/test\// . A directory named `test` is where Go, Python,
    // Node, Java and most JVM projects keep their test SUITE. Skipping it drops
    // those files before they are parsed, so is_test_file can never be set for
    // them, and testMapping/testGaps/testQuality then report every production
    // symbol untested with the "no-test-evidence-edges" note attached — which
    // reads as "we looked and found none" rather than "we never saw the tests".
    // Differential measurement on a corpus holding one file of each shape:
    //
    //   spec/format.spec.ts    indexed, is_test_file=1
    //   tests/engine.test.ts   indexed, is_test_file=1
    //   test/should-be-…       ABSENT from the index
    //
    // Same language, same naming infix, only the directory name differs. The
    // read paths need the files; deciding what counts as a test is
    // test-classification.ts's job and it already gates on file type.
  ],
}

// ============================================================================
// TYPES
// ============================================================================

export interface ParallelIndexingStats {
  totalFiles: number
  processedFiles: number
  successFiles: number
  timeoutFiles: number
  errorFiles: number
  skippedFiles: number
  /** Files that were ALREADY indexed and whose mtime+size did not change, so the
   *  incremental run did not re-parse them. NOT a deliberate skip: these files
   *  are in the index. Kept apart from `skippedFiles` because health printed one
   *  number for both and then reported "skippedFiles=1973" beside "1 file was
   *  skipped" — the same counter answering two different questions. */
  unchangedFiles: number
  /** K10: files whose rows were REMOVED during discovery because they no longer exist on
   *  disk. Distinct from `skippedFiles`/`unchangedFiles` because a deletion is a change to
   *  the resolution input — it shrinks the candidate set and NULLs inbound pointers — so it
   *  must be able to trigger a derived pass even though nothing was parsed. */
  purgedDeletedFiles?: number
  /** K10: inbound edges captured BEFORE a stale-file purge NULLed them, so the bounded pass
   *  can re-point them. Not serialized — it exists only to carry the capture from discovery
   *  to the derived phase. */
  purgedInEdgeSnapshot?: InEdgeSnapshotRow[]
  symbolsExtracted: number
  relationshipsFound: number
  importsFound: number
  startTime: number
  endTime?: number
  filesPerSecond?: number
  errors: Array<{ file: string; error: string }>
  /**
   * M21.I3: structured error records (phase/language/retry/fallback) derived
   * from this run, ready for durable persistence. Populated alongside errors.
   */
  structuredErrors?: BrainDatabase.IndexingErrorRecord[]
  /** M21.I1: phase-level timing/accounting telemetry for indexing runs. */
  phases?: IndexPhaseTimings
  /** M22.V1: live fields surfaced to the onProgress callback for the CLI. */
  currentFile?: string
  /** M22.V1: overall progress 0..98 during parsing (100 reached at completion). */
  progress?: number
  /** M22.V1: elapsed wall-clock in ms since the run started. */
  elapsedSeconds?: number
  /** M22.V1: execution mode of the parse phase (worker-pool | in-process). */
  phase?: string
  /**
   * M21.R3: true when the run ended because options.signal was aborted.
   */
  cancelled?: boolean
  /**
   * M40.A2: bounded-pass telemetry for incremental runs — what the scoped
   * derived-data pass actually did. Absent on full runs and deferred runs.
   */
  m40Bounded?: {
    repairedInEdges: number
    purgedDeletedFiles: number
    touchedSymbols: number
    /** Rows this run stored whose target the shared deciders resolved over the
     *  complete tables (name strategies + the `<module>:<item>` resolver),
     *  scoped to the files it re-stored. The M40.A2 phase that separates
     *  "settled" from "left for a full pass" for a `--changed` run's own rows. */
    resolvedStoredEdges?: number
    /** Captured in-edges the repair could not re-point (target symbol gone). */
    stillUnresolvedInEdges?: number
    /** Pre-M59 `line_number = 0` rows healed to NULL by this run (M59/#821). */
    healedZeroLines?: number
    /** In-edges re-pointed through the `<module>:<item>` resolver. */
    importResolvedInEdges?: number
  }
  /**
   * M22.V5: honest per-bucket run summary. Every input file lands in exactly
   * one bucket so a run that "succeeds" but silently loses files is visible.
   * symbolLoss = parsed successfully but yielded 0 symbols (e.g. ENGINE_EMPTY
   * bypass on SCSS) — the silent-loss class the probe exposed.
   */
  summary?: {
    totalCandidates: number
    newlyParsed: number
    unchanged: number
    skipped: number
    symbolLoss: number
    errors: number
    timeouts: number
    /** M21.R3: files dropped because the run was cancelled (not errors). */
    cancelled: number
    /**
     * M40.A2: what this run did about derived data (relationships/enrichment/
     * gravity/taints/health). "full" = complete pass; "bounded" = scoped pass
     * over touched symbols/edges; "deferred" = skipped by request or cancel;
     * "skipped-unchanged" = nothing was parsed, so no derived pass ran.
     * Absent on legacy persisted runs.
     *
     * `derivedPass` says WHICH pass ran. It never said whether the derived data
     * ended up CONSISTENT, and this comment used to claim it did — "untouched and
     * still consistent" — which is false in exactly the case a user meets it.
     * Measured: cancel a 60-file index mid-run, then `bb index --resume`. The
     * cancel leaves 16 relationships with `target_symbol_id IS NULL` (the
     * resolution phase was interrupted); the resume parses nothing, so its pass
     * is "skipped-unchanged"; the relationship COUNT recovers to the clean
     * index's 180, so every count-based check reads healthy — and those 16 edges
     * are still unattached. Only `bb index --post` resolves them (16 -> 0).
     * So `derivedPass` is not a consistency statement, and the count below is.
     */
    derivedPass?: "full" | "bounded" | "deferred" | "skipped-unchanged" | "partial"
    /**
     * Store batches that rolled back during this run, and the files they carried.
     *
     * A rollback means those files are NOT in the index. Before this field the only
     * trace was a stderr line, and a run that lost batches still reported success and
     * persisted `status: "complete"` — measured: injecting a single batch failure made
     * the CLI print `✓ indexed 12 files` with no indication that anything was missing.
     */
    storeFailures?: number
    storeFailureFiles?: number
    /**
     * Files this run discovered that are absent from `brain_file` AFTER the recovery
     * pass. This is the state of the index, not a guess about it: the pass above
     * re-processes what a rollback cost, and whatever it could not save is counted
     * here. Non-zero means the index is incomplete, and every consumer that reports
     * health, counts or "complete" has to be able to see that.
     */
    missingAfterRecovery?: number
    /** Relationships this project holds whose target could not be attached to a
     *  stored symbol: `target_symbol_id IS NULL AND target_external IS NOT NULL`.
     *  The row is present and counted, but it is not an edge — traversal reads it
     *  as absent, so it under-reports. Measured 0 after a clean full index, 16
     *  after a cancel, and 0 again after `runPostProcessing`. This is the
     *  measurement `derivedPass` is not, and it is what decides whether the
     *  remediation is `bb index --post`. */
    unresolvedRelationships?: number
    /** What happened to embeddings during this run.
     *
     *  Embeddings are produced AFTER parsing, in the background, by a drainer
     *  that can fail long after the parse phase reported success. Those outcomes
     *  were accumulated in `backgroundEmbedMetrics` and read NOWHERE — not by the
     *  summary, not by the CLI — so a run could lose every vector and still print
     *  "✓ indexed N files".
     *
     *  `embedded` counts vectors actually stored. `failed` includes vectors the
     *  provider returned but which were unusable (empty, non-array, or holding a
     *  non-finite component); those are a different fault from a short result and
     *  are worth separating when triaging. */
    embedOutcome?: {
      queued: number
      embedded: number
      failed: number
      skipped: number
      dropped: number
      /** Vectors that arrived malformed and were discarded at the write boundary. */
      invalid: number
      /** Items the provider refused by content-safety screening (HTTP 422) and the
       *  reconcile pass skipped so the rest of the run could proceed. Permanent
       *  per-item verdicts: retrying the same text is refused again. */
      rejected: number
    }
    /** Distinct embedding models present in the index after this run.
     *
     *  More than one means the index is MIXED: when the provider dies mid-run
     *  some chunks are written under the API model and the rest under the local
     *  one. That is measured, not hypothetical — 100 rows `mock-1536d`/1536
     *  alongside 160 rows `local-word-vectors-v3`/50 in a single index.
     *
     *  It matters because `bb_ask` reads the index under ONE model label, so the
     *  other model's vectors become invisible with nothing on screen saying so.
     *  Reported rather than prevented: each vector is valid for its own model,
     *  so per-vector validation cannot stop this. */
    embedModels?: Array<{ model: string; dimension: number; count: number }>
    /** Vector-integrity census for this project.
     *
     *  Exists because a corrupt vector is invisible in every other number:
     *  `vector_dimension` is written as `vec.length`, so a bad vector records a
     *  dimension that describes itself and the row looks internally consistent.
     *  Nothing re-derives the true length at read time, so the row surfaces much
     *  later as a silently missing search result.
     *
     *  `dimensions` are OBSERVED lengths rather than the declared
     *  `vector_dimension`, deliberately: reading back the declared value would
     *  report the corrupt row as healthy, which is the one thing this census
     *  exists to prevent. A model whose observed lengths disagree with each
     *  other is the signal.
     *
     *  Contract pinned by script/a3-relationship-enrichment/verify-embedding-integrity.ts. */
    embeddingIntegrity?: {
      /** Rows in brain_semantic_embedding for this project. */
      total: number
      /** One entry per DISTINCT embedding_model. */
      models: Array<{ model: string; rows: number; dimensions: number[] }>
      /** More than one model — `bb_ask` reads the index under a single label. */
      mixed: boolean
      /** Rows whose OBSERVED length disagrees with their declared vector_dimension. */
      dimensionMismatches: number
      /** Rows whose vector does not scan to finite numbers. */
      malformedVectors: number
      /** mismatches + malformed. Coverage must EXCLUDE these, not count them. */
      unusableEmbeddings: number
      /** Vectors actually inspected. Below `total` when the scan was bounded. */
      scanned?: number
      /** True when the bounded scan did not cover every row, so the counts
       *  above describe a SAMPLE. Reported rather than implied: a partial
       *  census presented as complete is the same dishonesty as an uncounted
       *  corrupt row. */
      truncated?: boolean
    }
    /** How the files were parsed: `worker-pool` or `in-process`.
     *
     *  When the pool's fork test fails the run degrades to in-process parsing and
     *  indexes everything correctly — measured by SIGKILLing workers mid-run: 81
     *  of 81 files indexed, no orphan symbols, no dangling relationship targets,
     *  and the run returns normally rather than throwing. That is the right
     *  behaviour and it is worth having.
     *
     *  But it is roughly an order of magnitude slower, and `phases.mode` already
     *  recorded it while nothing the caller reads carried it: the measured run
     *  took 72 s against a much faster pool-backed one, and its summary read
     *  `workerCount: 0, retries: 0, errors: 0, timeouts: 0` — every number
     *  pristine. A caller cannot tell a healthy parallel run from a serial one
     *  that lost its pool, which is the same shape as derivedPass/consistency:
     *  a real degradation with no declared measurement. */
    parseMode?: "worker-pool" | "in-process"
  }
}

/**
 * M21.I1 phase telemetry. Every duration is wall-clock milliseconds measured
 * inside the index run; boundaries are documented so a reported completion
 * duration can be reconciled with the phases it actually covers.
 *
 * Phase boundaries (all wall-clock, measured around the real code paths):
 *  - discoveryMs: discoverAndFilterFiles (walk + ignore rules + skip-unchanged)
 *  - workerStartupMs: the pool fork readiness probe (60s worst case)
 *  - parseMs: time inside processWithWorkerPool/processInProcess (per-file parse)
 *  - dbFlushMs: accumulated storeResults wall time (batches flushed inside the pool)
 *  - finalAccountingMs: outcome aggregation + getIndexingStats + status update
 *  - postProcessingMs: resolveRelationships/enrich/gravity/taint/health, only when
 *    a full (non-incremental, non-skipPostProcessing) run executes it
 *
 * The reported completion duration (endTime - startTime) covers discovery,
 * worker startup, parse, db flush, and final accounting. Post-processing is a
 * separate phase and is NOT included in the reported completion duration; it is
 * reported separately so the two never blur together.
 */
export interface IndexPhaseTimings {
  discoveryMs: number
  workerStartupMs: number
  parseMs: number
  dbFlushMs: number
  finalAccountingMs: number
  postProcessingMs?: number
  mode: "worker-pool" | "in-process"
  /** Number of pool workers actually spawned (0 for in-process mode). */
  workerCount: number
  /** Files handed to the parse phase (after discovery filtering). */
  parsedFiles: number
  /** Configured worker batch size used for pool dispatch. */
  workerBatchSize: number
  /** Configured DB batch size used for storeResults. */
  dbBatchSize: number
  /** Retries observed in the worker pool (0 for in-process mode). */
  retries: number
  /**
   * M21.W1: worker fork/startup failures — distinct from per-file parser
   * failures. A worker that never signals ready (broken runtime, hung engine
   * boot) increments this instead of being mislabeled as a parse error.
   */
  workerStartupFailures: number
  /**
   * M21.W1: poison pills — batches dropped because a worker died before
   * reporting file_start. Bounded by the per-file retry cap; visible in stats.
   */
  poisonFiles: number
  /** True when discovery found nothing to parse (no-op run, no parser work). */
  noop: boolean
  /**
   * M21.I2: true wall time from index start to the moment the function
   * returns, INCLUDING post-processing. This differs from the reported
   * completion duration (endTime - startTime), which is recorded before
   * post-processing and therefore excludes it — the two are never confused.
   */
  totalWallMs?: number
  /**
   * M21.I2: per-phase post-processing timings and outcomes. Present only when
   * a full (non-incremental, non-skipPostProcessing) run executes the heavy
   * post-processing block. A phase whose execution failed records outcome
   * "failed" and stays visible; a skipped phase records "skipped".
   */
  postProcessingPhases?: PostProcessingPhaseTiming[]
  /**
   * M21.W3: per-language outcome counts for the files that reached the parse
   * phase, keyed by detected language. "fallback" counts files whose parse
   * used regex/structural extraction instead of the full AST grammar
   * (FileResult.fallback === true) — never presented as full AST parsing.
   */
  byLanguage?: Record<string, { files: number; success: number; error: number; timeout: number; fallback: number }>
}

/** M21.I2: one measured post-processing phase with its outcome. */
export interface PostProcessingPhaseTiming {
  name: "relationships" | "crossLanguage" | "enrichment" | "gravity" | "taint" | "health" | "integrity" | "vectorBlobs" | "contentFts" | "importLane" | "analyze"
  ms: number
  outcome: "ok" | "failed" | "skipped"
}

export interface FileResult {
  filePath: string
  success: boolean
  fallback?: boolean
  timeout?: boolean
  error?: string
  symbols?: any[]
  relationships?: any[]
  imports?: any[]
  language?: string
  framework?: string
  fileHash?: string
  sizeBytes?: number
  lastModified?: number
}

// ============================================================================
// FILE DISCOVERY & INCREMENTAL FILTERING
// ============================================================================

function shouldSkip(filePath: string): boolean {
  return ParallelIndexerConfig.skipPatterns.some((p) => p.test(filePath))
}

const cliSkipPatterns: RegExp[] = [
  /\/node_modules\//, /\/dist\//, /\/build\//, /\/\.git\//,
  /\/storybook-static\//, /\/\.turbo\//, /\/\.next\//,
  /\/coverage\//, /\/__pycache__\//, /\/\.cache\//,
  /.*\.min\./, /.*-min\./, /.*\.bundle\./, /.*\.chunk\./,
  /snapshot\.json$/, /openapi\.json$/, /package-lock\.json$/,
  /yarn\.lock$/, /bun\.lockb$/,
]

/**
 * Is this path a NON-CODE ASSET — something the indexer would never extract symbols or relationships
 * from, whatever its extension allows?
 *
 * MEASURED REASON (`.corpus2/requests`, HEAD `640c4d273`): an 864 KB `ext/requests-logo.svg` times
 * out the XML parse worker. It is never stored, so the run's honesty check sees
 * `missingAfterRecovery = 1` and records the project `partial` at 73/74 files — on a store with all
 * 37 `.py` files indexed, 863 r1 markers and a complete Python graph. A reader sees `partial` and
 * concludes the code index is incomplete; the missing file is a logo.
 *
 * An asset contributes no graph facts, so its absence cannot make the graph partial. The error is
 * still surfaced in `indexing_errors` and the log — it is not hidden, only not escalated into a
 * status claim about code.
 */
const NON_CODE_ASSET_EXTENSIONS = new Set([
  ".svg", ".png", ".jpg", ".jpeg", ".gif", ".ico", ".webp", ".bmp", ".tif", ".tiff",
  ".woff", ".woff2", ".ttf", ".otf", ".eot",
  ".pdf", ".zip", ".tar", ".gz", ".bz2", ".xz", ".7z", ".rar",
  ".mp4", ".webm", ".mov", ".avi", ".mp3", ".wav", ".ogg",
])

export function isNonCodeAssetPath(filePath: string): boolean {
  const m = filePath.toLowerCase().match(/\.[a-z0-9]+$/)
  return m !== null && NON_CODE_ASSET_EXTENSIONS.has(m[0])
}

export function shouldSkipCli(filePath: string): boolean {
  return cliSkipPatterns.some((p) => p.test(filePath))
}

/**
 * The CLI skip list, exported so the fingerprint walk can DERIVE its own list from
 * the same patterns instead of keeping a hand-maintained copy.
 *
 * The copy drifted by 21 directory names, which made `computeCheckoutFingerprint`
 * and `computeDbFingerprint` disagree on an unchanged tree — every index then
 * looked permanently stale, and the "did anything change" signal meant nothing.
 * Two copies of a skip list cannot be kept in agreement by review; they have to
 * have only one source.
 *
 * Exported as a copy of the array reference so a caller cannot mutate ours.
 */
export function parallelIndexerCliSkipPatterns(): RegExp[] {
  return cliSkipPatterns.slice()
}

export function hasValidExtension(filePath: string): boolean {
  return detectLanguageFromPath(filePath) !== null
}

/**
 * M14 #277 — admit an EXTENSIONLESS file whose `#!` line names a shell.
 *
 * `hasValidExtension` above is deliberately PURE: it answers from the path
 * alone, so the change-detection paths that call it (an explicit file list, a
 * rename, a cached mtime) never touch the disk. This helper is the one place
 * that is allowed to, and it is called only from the directory walk.
 *
 * The read is bounded twice over — an extension check first, so only
 * extensionless candidates are opened at all, and 256 bytes, because a `#!`
 * line is short by definition. Measured cost on the five bash corpora used for
 * the routing census: 385 admitted out of 2,582 extensionless files examined,
 * i.e. 2,582 bounded reads of at most 256 bytes to gain 385 files at a 97.7%
 * clean-parse rate.
 *
 * A recognised extension short-circuits before any read, so this can only ever
 * ADD files the router previously returned null for. It cannot re-route a file
 * another lane already owns.
 */
export async function admitsShellShebang(filePath: string): Promise<boolean> {
  const base = filePath.replace(/\\/g, "/").slice(filePath.replace(/\\/g, "/").lastIndexOf("/") + 1)
  if (base.includes(".")) return false
  if (detectLanguageFromPath(filePath) !== null) return false
  let head: string
  try {
    const fh = await open(filePath, "r")
    try {
      const buf = Buffer.alloc(256)
      const { bytesRead } = await fh.read(buf, 0, 256, 0)
      head = buf.subarray(0, bytesRead).toString("utf8")
    } finally {
      await fh.close()
    }
  } catch {
    return false
  }
  return detectLanguageFromPath(filePath, head) !== null
}

/**
 * The symbol body as stored in `brain_symbol.source_text`, bounded.
 *
 * This column exists so content search can reach a word that appears only
 * inside a function — measured unreachable for 27% of body-only words on rake
 * and 38% on ripgrep, because `searchContent` selected only
 * name/qualified_name/docstring and the body was indexed solely as a
 * 50-dimensional hash that cannot be queried by word.
 *
 * Bounded for two measured reasons:
 *  - size. A 25 599-character body was measured on rake (a whole class body).
 *    `searchContentClassic` loads every symbol row for a project, so an
 *    unbounded body would make content search memory scale with total source
 *    rather than with the query.
 *  - diminishing returns past the cap. The median measured body is 28 tokens
 *    and p90 is 69, so a few hundred lines is generous: a word a developer
 *    remembers is overwhelmingly likely to be near the top of the symbol.
 *
 * Returns null when there is no body, so the column reads as "this symbol has
 * no body to search" rather than as an empty string that matches everything.
 */
const MAX_BODY_SOURCE_CHARS = 4000
const MAX_BODY_SOURCE_LINES = 200

function boundSourceText(snippet: string | undefined | null, startLine: number, endLine: number): string | null {
  if (!snippet) return null
  let text = String(snippet)
  // The analyzer's snippet is occasionally the whole file when line information
  // is missing. Trust the line range when we have one.
  if (endLine > startLine && startLine > 0) {
    const lines = text.split("\n")
    if (lines.length > endLine - startLine + 1) {
      text = lines.slice(0, endLine - startLine + 1).join("\n")
    }
  }
  const lines = text.split("\n")
  if (lines.length > MAX_BODY_SOURCE_LINES) text = lines.slice(0, MAX_BODY_SOURCE_LINES).join("\n")
  if (text.length > MAX_BODY_SOURCE_CHARS) {
    // IX-T4: a hard character slice cuts MID-TOKEN, and this column's only consumer
    // is full-text search over the symbol body. A body cut to "...getUnifiedHeal"
    // indexes "getUnifiedHeal" as if it were a token that appears in the source, so a
    // query for that fragment matches a symbol that never contained it — a false
    // positive produced by the truncation rather than by the search.
    //
    // Measured on the live store before this change: 2,386 bodies at exactly 4,000
    // chars, of which 1,562 (65.5%) ended mid-token and 536 ended at a real
    // delimiter. Only the first group is a defect, which is why the cut backs off to
    // a boundary instead of being removed: the cap itself is deliberate and measured
    // (see the doc block above — a 25,599-char body would make content search memory
    // scale with total source).
    //
    // The floor keeps a pathological body (one enormous token, e.g. a minified line)
    // from collapsing to nothing: below MAX_BODY_SOURCE_CHARS / 2 the partial token is
    // kept, because a body shorter than half the budget is a worse answer than a
    // fragment, and a fragment of one huge token cannot mislead a word query the way a
    // fragment of an identifier can.
    let cut = MAX_BODY_SOURCE_CHARS
    const floor = MAX_BODY_SOURCE_CHARS >> 1
    while (cut > floor && !/\s/.test(text.charAt(cut - 1))) cut--
    text = text.slice(0, cut)
  }
  return text.length > 0 ? text : null
}

/**
 * M64.C: the files this project WOULD index, under the indexer's own rules.
 *
 * Exported for bb_health, which needs to answer "is my new file in the index?"
 * and cannot answer it from the index alone: an absent file is indistinguishable
 * from an unindexed one without asking the indexer what it considers a file.
 *
 * Read-only by construction. It performs no database write, does not open the
 * project database at all, and the `eligible-only` mode suppresses the stale-file
 * cleanup that the indexing path performs — a health read must not delete index
 * rows to answer a question.
 *
 * The rules are the indexer's, not a copy: .gitignore, .bbignore, the skip
 * directories, the compiled-mode path filter, nested `.git` boundaries, the
 * depth cap, the extension and shell-shebang gates, and the >5MB size skip. A
 * second implementation would report gitignored files, `node_modules` and
 * binaries as unindexed, and would drift the first time a rule was added here.
 *
 * Cost is the same as one index run's discovery phase — a stat per eligible
 * file and no parsing — so callers should treat it as opt-in rather than part of
 * a default health call.
 */
export async function discoverIndexableFiles(
  projectPath: string,
  excludePatterns?: string[],
): Promise<string[]> {
  const throwaway = {
    totalFiles: 0, processedFiles: 0, skippedFiles: 0, unchangedFiles: 0, failedFiles: 0,
    totalSymbols: 0, totalRelationships: 0, workerBatchSize: 0, dbBatchSize: 0,
    retries: 0, noop: false,
  } as unknown as ParallelIndexingStats
  return discoverAndFilterFiles("" as ProjectID, projectPath, throwaway, undefined, excludePatterns, "eligible-only")
}

async function discoverAndFilterFiles(
  projectId: ProjectID,
  projectPath: string,
  stats: ParallelIndexingStats,
  filesOverride?: string[],
  excludePatterns?: string[],
  /**
   * M64.C: "eligible-only" answers a different question from "changed", using
   * the SAME rules.
   *
   * "index" (default, unchanged) returns the files that need re-parsing: the
   * eligible set minus whatever the mtime+size check calls untouched. That is
   * the right answer for an index run and the wrong one for a health question.
   *
   * "eligible-only" returns every file the indexer WOULD write, changed or not.
   * bb_health needs that set to answer "is my new file in the index?", and there
   * must be exactly ONE implementation of "what counts as an indexable file" —
   * this one, which knows .gitignore, .bbignore, the skip directories, the
   * compiled-mode path filter, nested .git boundaries, the depth cap, the
   * extension and shebang gates, and the size tiers. A second copy of those rules
   * inside the health provider would report gitignored files, node_modules and
   * .pngs as unindexed, and would begin lying the moment anyone added a rule
   * here.
   *
   * It is an early branch, not a move: not one line of the walk changes, so the
   * indexer's own path is unchanged by construction.
   */
  mode: "index" | "eligible-only" = "index",
): Promise<string[]> {
  const files: string[] = []
  const eligibleOnly = mode === "eligible-only"
  // ONE PATH CONTRACT FOR SCOPED RUNS. `files` may arrive from the CLI (`--file`), the MCP index tool,
  // or the edit path; each used to pass whatever spelling it had into `brain_file.path`. A relative
  // spelling is later judged by `purgeDeletedFiles` against the process cwd and deleted. Resolve every
  // override against the PROJECT directory here, once, and refuse the run when one cannot be resolved:
  // silently dropping an invalid override is how "reindex this file" became "nothing to index".
  const refusedScoped: string[] = []
  if (filesOverride && filesOverride.length > 0) {
    const normalized: string[] = []
    for (const input of filesOverride) {
      const resolved = resolveScopedProjectFile(projectPath, input)
      if (resolved.ok) normalized.push(resolved.absolute)
      else refusedScoped.push(`${String(input)} (${resolved.reason}: ${resolved.resolved})`)
    }
    if (refusedScoped.length > 0) {
      throw new Error(
        `scoped file path refused — the request must name a file inside ${projectPath}: ${refusedScoped.join("; ")}`,
      )
    }
    filesOverride = normalized
  }
  const startTime = Date.now()
  const { readFile, stat: statFile } = await import("fs/promises")
  const { createHash } = await import("crypto")
  const ignore = await import("ignore").then((m) => m.default)
  const { existsSync } = await import("fs")

  // =========================================================================
  // .bbignore SUPPORT — User-controlled indexing exclusions (like .gitignore)
  // =========================================================================
  const bbignorePath = path.join(projectPath, ".bbignore")
  let bbignoreRules: string[] = []
  if (existsSync(bbignorePath)) {
    try {
      const bbignoreContent = await readFile(bbignorePath, "utf8")
      bbignoreRules = bbignoreContent
        .split("\n")
        .map((line: string) => line.trim())
        .filter((line: string) => line && !line.startsWith("#"))
      log.info("loaded .bbignore rules", { ruleCount: bbignoreRules.length })
    } catch {
      // Ignore read errors
    }
  }

  // Fetch existing stats for incremental checking.
  // M64.C: an eligible-only run never consults them, so it does not open the
  // project database at all — a health read must not create or migrate one.
  const rawDb = eligibleOnly ? null : await BrainDatabase.getRawInstance(projectId)
  let existingRecords: { path: string; last_modified: number; size_bytes: number }[] = []

  if (!rawDb) {
    // M64.C: nothing below needs the index, and `rawDb` is deliberately null
    // here. The guard has to be a branch rather than a `rawDb &&` on each use:
    // the first version assigned null and then dereferenced it two lines later,
    // so the whole walk threw and bb_health reported UNKNOWN_SCAN_FAILED on
    // every call.
    //
    // ON `!rawDb` AND NOT ON `eligibleOnly`, which is what this used to test.
    // `rawDb` is null IFF `eligibleOnly`, so the two guards accept exactly the
    // same runs — but only one of them lets the type system know. Narrowing a
    // `const` union by a DIFFERENT variable is not something TypeScript tracks,
    // so every `rawDb.` below stayed "possibly null" and the seven uses that
    // follow needed suppression to compile. Testing the value that is actually
    // dereferenced is both correct and narrower: it holds if a future
    // `getRawInstance` can return null for any other reason.
  } else if (filesOverride && filesOverride.length > 0) {
    // Only fetch stats for the specific files being overridden
    const placeholders = filesOverride.map(() => "?").join(",")
    existingRecords = rawDb
      .prepare(
        `SELECT path, last_modified, size_bytes FROM brain_file WHERE project_id = ? AND path IN (${placeholders})`,
      )
      .all(projectId, ...filesOverride) as { path: string; last_modified: number; size_bytes: number }[]
  } else {
    // Fetch all for full project index
    existingRecords = rawDb
      .prepare(`SELECT path, last_modified, size_bytes FROM brain_file WHERE project_id = ?`)
      .all(projectId) as { path: string; last_modified: number; size_bytes: number }[]
  }

  const existingStats = new Map(existingRecords.map((f) => [f.path, { mtime: f.last_modified, size: f.size_bytes }]))
  const foundFiles = new Set<string>()

  // =========================================================================
  // SIZE-TIERED FILE HANDLING
  // 1MB = full AST indexing, 1-5MB = structural only, >5MB = skip entirely
  // =========================================================================
  const FULL_AST_LIMIT = 1 * 1024 * 1024 // 1 MB
  const STRUCTURAL_LIMIT = 5 * 1024 * 1024 // 5 MB
  const structuralExtensions = new Set([".json", ".yaml", ".yml", ".toml", ".xml", ".xsd", ".dtd", ".md", ".proto"])

  async function processFile(fullPath: string) {
    // The store keys a file by this path. `brain_file.path` is absolute for every discovery path; a
    // scoped override that bypassed discovery must not be the one relative row in the table.
    fullPath = path.resolve(projectPath, fullPath)
    try {
      const fileStat = await statFile(fullPath)
      foundFiles.add(fullPath)

      // SIZE TIER 3: Skip files over 5MB entirely
      if (fileStat.size > STRUCTURAL_LIMIT) {
        log.debug("skipping file over 5MB", { filePath: fullPath, sizeBytes: fileStat.size })
        stats.skippedFiles++
        return
      }

      // SIZE TIER 2: Structural-only for data files between 1-5MB
      if (fileStat.size > FULL_AST_LIMIT && structuralExtensions.has(path.extname(fullPath).toLowerCase())) {
        // These files are too large for full AST but we still index them structurally
        // The pool worker will handle this via fallback extraction
      }

      // SIZE TIER 2b: Large source files (.js, .ts) over 1MB also get structural extraction
      // Full AST parsing on files >1MB causes OOM crashes and timeouts
      const largeSourceExtensions = new Set([".js", ".ts", ".jsx", ".tsx", ".mjs", ".cjs"])
      if (fileStat.size > FULL_AST_LIMIT && largeSourceExtensions.has(path.extname(fullPath).toLowerCase())) {
        // Send to fallback extraction which handles large files gracefully
      }

      // Incremental check: skip unchanged files.
      // M64.C: in eligible-only mode the caller wants the whole eligible set —
      // "would the indexer write this file?" — and not "does it need
      // re-parsing?", so the mtime+size shortcut must not narrow the answer.
      if (eligibleOnly) {
        files.push(fullPath)
        return
      }
      const existing = existingStats.get(fullPath)
      const mtimeMs = Math.floor(fileStat.mtimeMs)

      if (existing && Math.floor(existing.mtime) === mtimeMs && existing.size === fileStat.size) {
        // Unchanged, still in the index. NOT a skip: the file is covered.
        stats.unchangedFiles++
      } else {
        files.push(fullPath)
      }
    } catch {
      // Skip on error
    }
  }

  if (filesOverride) {
    for (const f of filesOverride) {
      await processFile(f)
    }
  } else {
    const walk = async (dir: string, ig: ReturnType<typeof ignore>, depth = 0, forceInclude = false) => {
      if (depth > 50) return
      try {
        const entries = await readdir(dir, { withFileTypes: true })

        // Stop if we find a nested project boundary in a subdirectory.
        //
        // `.git` is a DIRECTORY in a normal checkout but a FILE in a submodule and in a
        // linked worktree. Testing only for the directory meant every submodule and every
        // worktree was walked as if it were first-party source; the file form is what git
        // actually writes in both cases.
        if (
          dir !== projectPath &&
          entries.some((e) => (e.isDirectory() || e.isFile()) && e.name === ".git")
        ) {
          return
        }

        // Parse local .gitignore if exists
        let localIg = ig
        const gitignoreEntry = entries.find((e) => e.isFile() && e.name === ".gitignore")
        if (gitignoreEntry) {
          try {
            const gitignoreContent = await readFile(path.join(dir, ".gitignore"), "utf8")
            localIg = ignore({ ignorecase: false }).add(ig).add(gitignoreContent)
          } catch {
            // Ignore read errors
          }
        }

        // Parse local .bbignore if exists (overrides .gitignore — higher priority)
        const bbignoreEntry = entries.find((e) => e.isFile() && e.name === ".bbignore")
        if (bbignoreEntry) {
          try {
            const bbignoreContent = await readFile(path.join(dir, ".bbignore"), "utf8")
            localIg = localIg.add(bbignoreContent)
          } catch {
            // Ignore read errors
          }
        }

        const promises = []

        for (const entry of entries) {
          // Useful hidden directories such as .github, .vscode, and
          // .devcontainer contain supported source/configuration files. Skip
          // only metadata and cache directories; normal skip/ignore rules
          // handle the rest.
          if (entry.isDirectory() && [".git", ".svn", ".hg", ".cache", ".nyc_output", ".venv", ".next", ".nuxt", ".svelte-kit", ".turbo"].includes(entry.name)) continue
          const fullPath = path.join(dir, entry.name)
          const relativePath = path.relative(projectPath, fullPath)
          const ignorePath = relativePath + (entry.isDirectory() ? "/" : "")

          // ── an explicit `!pattern` is consulted FIRST ──────────────────────
          // Every rule below this point is a DEFAULT, and a default a user cannot
          // override is a bug. Measured in this repository before this change: the
          // compiled-mode list hid 17 first-party files (`script/perf/**`, including
          // the gate that verifies the worker pool) and `/bin/` hid the shipped
          // `bin/bb` launcher, and NO ignore file could bring any of them back —
          // `shouldSkip` ran before `.bbignore`/`.gitignore` and supported no negation.
          //
          // So the ignore verdict is read first, and an explicit un-ignore (or being
          // inside a directory that was explicitly un-ignored) escapes the built-in
          // skips for that subtree. Normal ignoring is unchanged: a file the ignore
          // files ignore is still skipped below.
          const verdict = localIg.test(ignorePath)
          const forced = forceInclude || verdict.unignored

          // === COMPILED-MODE SAFE DIRECTORY FILTER (v2) ===
          // Kept as plain string checks so they survive minification, but no longer
          // unconditional: `forced` is the user's explicit override.
          //
          // `/perf/` was REMOVED here. It is a plausible default for someone else's
          // benchmark tree, but in this repository it silently excluded real source
          // (measured: 17 tracked files with a valid extension), and a benchmark
          // directory is not something bb should decide to hide on the user's behalf
          // when the cost of indexing it is a handful of small files.
          if (
            !forced &&
            (relativePath.includes("/Microbenchmarks/") ||
              relativePath.includes("/wwwroot/") ||
              relativePath.includes("/coverage/") ||
              relativePath.includes("/node_modules/") ||
              relativePath.includes("/dist/") ||
              relativePath.includes("/build/") ||
              relativePath.includes("/.git/") ||
              relativePath.includes("/obj/") ||
              relativePath.includes("/bin/") ||
              relativePath.includes("/testData/"))
          ) {
            continue
          }

          // Skip patterns are project-relative: a skip dir must be INSIDE the
          // project. Matching the absolute path would also skip any project
          // rooted under a skipped directory (e.g. ~/.vscode/tmp fixtures).
          if (!forced && shouldSkip("/" + relativePath)) continue

          if (verdict.ignored) continue

          if (entry.isDirectory()) {
            promises.push(walk(fullPath, localIg, depth + 1, forced))
          } else if (entry.isFile()) {
            // Two gates, cheapest first: the PURE path-only check admits every
            // recognised extension with no I/O, and only an extensionless file
            // pays for the bounded shebang read.
            if (hasValidExtension(fullPath)) {
              promises.push(processFile(fullPath))
            } else if (await admitsShellShebang(fullPath)) {
              promises.push(processFile(fullPath))
            }
          }
        }
        await Promise.all(promises)
      } catch {
        // Skip
      }
    }

    // CASE-SENSITIVE, because these are GITIGNORE patterns and git is case-sensitive.
    // The `ignore` package defaults to case-INsensitive, so `**/testData/**` was matching
    // lowercase `testdata/` — which git does NOT do with the same pattern and the same file.
    // MEASURED: 12,479 routed-extension files across 452 lowercase `testdata/` directories,
    // confirmed three ways (the graphql lane's own count of 156, a filesystem census that
    // counted exactly 156 `.graphql`, and the predicate itself returning IGNORED for a
    // lowercase path — while `ignorecase: false` and git both KEEP it).
    // Falsifier: the indexer's own admission count should rise by the files this was losing.
    const rootIg = ignore({ ignorecase: false })
    // Built-in ignore globs. These are DEFAULTS and are overridable: the user's
    // .bbignore is added BELOW, and last-match-wins means an explicit `!pattern`
    // there re-includes any of them. That ordering is the reason these can stay
    // while the walk's other two rule layers had to be changed (they ran before the
    // ignore files and supported no negation).
    //
    // `**/perf/**` was REMOVED from this list for the same measured reason it was
    // removed from the walk: it hid real source in this repository (17 tracked files
    // with a valid extension, the worker-pool gate among them) and a benchmark
    // directory costs a handful of small files to index. A project that keeps
    // generated benchmark data under perf/ can exclude it in .bbignore.
    rootIg.add([
      "**/Microbenchmarks/**",
      "**/wwwroot/**",
      "**/testassets/**",
      "**/benchmarkapps/**",
      "**/coverage/**",
      "**/testData/**",
    ])
    // Load root .bbignore (user-controlled indexing exclusions)
    if (bbignoreRules.length > 0) {
      rootIg.add(bbignoreRules)
    }
    // Load CLI --exclude patterns (comma-separated globs)
    if (excludePatterns && excludePatterns.length > 0) {
      rootIg.add(excludePatterns)
    }
    await walk(projectPath, rootIg)
  }

  // Cleanup stale files (files in DB but no longer on disk)
  // Only do this for a full run (when there are no filesOverride).
  // M64.C: NEVER on an eligible-only run. That caller is asking what is on disk,
  // and deleting index rows to "answer" a health question would make the
  // question destructive — a read-only tool that mutated the index.
  // `rawDb` rather than `!eligibleOnly` for the same reason as the guard above:
  // this block dereferences the handle seven times, and the null-ness is the
  // handle's own. `existingRecords` is empty on the null path, so `staleFiles`
  // is empty too — the `!rawDb` test changes nothing about what runs.
  if (rawDb && !eligibleOnly && (!filesOverride || filesOverride.length === 0)) {
    // `--exclude` is non-destructive: a file that exists on disk but was skipped by an exclusion pattern
    // is not a DELETED file. Without this guard, `bb index --exclude fixtures/**` would remove every
    // previously indexed fixture row from the index — the user asked for "don't scan these", and the
    // run would answer "deleted". A genuinely missing file is still purged (path does not exist).
    const excludeMatcher =
      excludePatterns && excludePatterns.length > 0 ? ignore({ ignorecase: false }).add(excludePatterns) : null
    const isExcludedFromRun = (p: string): boolean => {
      if (!excludeMatcher) return false
      const rel = path.relative(projectPath, p).split(path.sep).join("/")
      return excludeMatcher.ignores(rel)
    }
    const staleFiles = existingRecords.filter((record) => !foundFiles.has(record.path) && !isExcludedFromRun(record.path))
    if (staleFiles.length > 0) {
      log.debug("cleaning up stale files from database", { staleCount: staleFiles.length })
      // K10: CAPTURE THE INBOUND EDGES BEFORE THE DELETE NULLS THEM.
      //
      // `deleteFileRelationships` removes the rows the deleted file OWNS, but edges owned by
      // OTHER files that pointed INTO this one are not its rows — the FK `ON DELETE SET NULL`
      // quietly turns their `target_symbol_id` into NULL and nothing ever re-resolves them,
      // because nothing was parsed. That is the mechanism behind the measured two-state
      // divergence: after `rm b.ts`, `a.ts`'s `helper(41)` stays unresolved forever, while a
      // fresh index of the identical source binds it.
      //
      // The snapshot is taken here, while the pointers still exist, so the bounded pass can
      // restore them: `InEdgeSnapshotRow` carries `target_name` precisely for the case where
      // the captured target no longer exists, which is exactly this one.
      const staleInEdges = await snapshotInEdges(
        projectId,
        staleFiles.map((st) => `${projectId}:${path.relative(projectPath, st.path)}`),
      )
      const tx = rawDb.transaction(() => {
        const deleteFileSymbols = rawDb.prepare(`DELETE FROM brain_symbol WHERE file_id = ?`)
        const deleteFileImports = rawDb.prepare(`DELETE FROM brain_import WHERE file_id = ?`)
        const deleteFileRelationships = prepareOwnedRelationshipDelete(rawDb)
        const deleteFileTaints = rawDb.prepare(`
          DELETE FROM brain_taint_flow 
          WHERE source_symbol_id IN (SELECT id FROM brain_symbol WHERE file_id = ?)
             OR sink_symbol_id IN (SELECT id FROM brain_symbol WHERE file_id = ?)
        `)
        const deleteFile = rawDb.prepare(`DELETE FROM brain_file WHERE id = ?`)
        // AN EMBEDDING OUTLIVES ITS SYMBOL UNLESS SOMETHING DELETES IT (ledger R11).
        //
        // This purge removed taints, security flows, relationships, symbols, imports and the
        // file row — but not the vectors. `deleteFileEmbeddings` already exists for exactly
        // this question and the `--file` path uses it (parallel-indexer.ts:4365, applied at
        // 4676); the stale-file purge simply never adopted it, so every deleted file left its
        // symbols' vectors behind. Measured on a two-file fixture: delete one file, reindex →
        // symbols 2 → 1, embeddings stayed at 2, one of them addressing a symbol id that no
        // longer exists. Nothing reads those rows (every reader joins through brain_symbol),
        // so the damage is silent: coverage counts inflate, `bb_health`'s embedding metric
        // reports vectors no answer can ever use, and a re-embed pays to re-derive symbols the
        // index has already dropped. Must run BEFORE deleteFileSymbols — it selects the file's
        // symbol ids while they still exist.
        const deleteFileEmbeddingsStale = rawDb.prepare(`
          DELETE FROM brain_semantic_embedding
          WHERE entity_id IN (SELECT id FROM brain_symbol WHERE file_id = ?)
        `)

        for (const stale of staleFiles) {
          let relativePath = path.relative(projectPath, stale.path)
          const fileId = `${projectId}:${relativePath}`

          deleteFileEmbeddingsStale.run(fileId)
          deleteFileRelationships.run(projectId, fileId, relativePath)
          deleteFileTaints.run(fileId, fileId)
          // M72: the file is gone from disk, so every lead it owned must go
          // too (as a source AND as a sink endpoint).
          deleteSecurityFlowsForFile(rawDb, projectId, fileId)
          deleteFileSymbols.run(fileId)
          deleteFileImports.run(fileId)
          deleteFile.run(fileId)
        }
      })

      try {
        tx()
        // ── K10: A DELETION IS A CHANGE TO THE RESOLUTION INPUT ──────────────
        //
        // Deleting a file removes its symbols, and the FK `ON DELETE SET NULL` turns every
        // inbound edge that pointed at them into a NULL target. It also SHRINKS THE
        // CANDIDATE SET the resolver ranks against, so even edges that never named the
        // deleted file can resolve differently afterwards. Neither requires parsing a file,
        // so the derived-pass gate — keyed on "did anything get PARSED" — never fires.
        //
        // Measured on the reviewer's fixture: a full index binds `a.ts`'s `helper(41)` to
        // `util.ts:helper`; after `rm b.ts` + `--changed` the purge leaves it NULL forever;
        // a FRESH index of the identical remaining source binds it correctly. Two permanent
        // DB states for one source tree, which is the defect.
        //
        // This cleanup runs during DISCOVERY, before the parse loop, so it is the earliest
        // place that knows the graph's inputs changed. The count is recorded here and the
        // caller triggers the bounded derived pass from it.
        stats.purgedDeletedFiles = (stats.purgedDeletedFiles ?? 0) + staleFiles.length
        stats.purgedInEdgeSnapshot = staleInEdges
        log.info(`✅ Removed ${staleFiles.length} deleted files from brain index`)
      } catch (err) {
        log.error("failed to clean up stale files", { error: err })
      }
    }
  }

  log.debug("file discovery and incremental check complete", {
    filesToIndex: files.length,
    skippedFiles: stats.skippedFiles,
    unchangedFiles: stats.unchangedFiles,
    durationMs: Date.now() - startTime,
  })

  return files
}

// ============================================================================
// IN-PROCESS PARSER (for compiled binary where fork() doesn't work)
// ============================================================================

async function processInProcess(
  projectId: ProjectID,
  projectPath: string,
  files: string[],
  onProgress: (processed: number, total: number, currentFile: string) => void,
  telemetry?: { dbFlushMs: number; retries: number; workerCount: number },
  signal?: AbortSignal,
): Promise<FileResult[]> {
  // M21.R3: cooperative cancellation check for the in-process fallback path.
  const aborted = () => signal?.aborted ?? false
  const results: FileResult[] = []
  let processed = 0
  let consecutiveTimeouts = 0
  const MAX_CONSECUTIVE_TIMEOUTS = 50
  // A cancel observed here has to be REPORTED, and `stats` does not exist in
  // this function — this line read `stats.cancelled = true`, which is a
  // ReferenceError at runtime. It was invisible because the whole file carries
  // `@ts-nocheck`, which is exactly the class of defect that directive hides.
  //
  // `telemetry` is the channel this function already has for telling the caller
  // what happened (it carries workerStartFailures/poisonFiles and is threaded
  // from the caller), so `cancelled` belongs there rather than in a phantom
  // variable. The caller propagates it to `stats.cancelled`.
  let sawCancel = false
  const FILE_TIMEOUT_MS = 60000 // 60s per file in in-process mode

  // SAFETY LIMITS for compiled mode (where tree-sitter WASM can hang synchronously)
  // After FULL_AST_CUTOFF files, switch to regex-based fallback extraction only
  // After MAX_FILES_IN_PROCESS files, stop entirely
  const FULL_AST_CUTOFF = 13000
  const MAX_FILES_IN_PROCESS = 14000
  const effectiveFiles = files.slice(0, MAX_FILES_IN_PROCESS)
  if (files.length > MAX_FILES_IN_PROCESS) {
    log.warn(`clamping files from ${files.length} to ${MAX_FILES_IN_PROCESS} (compiled mode safety limit)`)
  }

  // Load pool-worker's parse function
  const poolWorker = await import("./pool-worker")
  const parseFile = (poolWorker as any).parseFile

  for (const file of effectiveFiles) {
    // M21.R3: cooperative cancellation — stop before starting the next file.
    if (aborted()) {
      sawCancel = true
      if (telemetry) (telemetry as { cancelled?: number }).cancelled = 1
      for (const f of effectiveFiles.slice(effectiveFiles.indexOf(file))) {
        results.push({ filePath: f, success: false, error: "cancelled by user" })
        processed++
      }
      break
    }
    // Check if we should abort due to consecutive hangs
    if (consecutiveTimeouts >= MAX_CONSECUTIVE_TIMEOUTS) {
      log.warn(`aborting in-process indexing after ${MAX_CONSECUTIVE_TIMEOUTS} consecutive timeouts at file ${processed}/${effectiveFiles.length}`)
      break
    }

    // After FULL_AST_CUTOFF, use fallback extraction only (regex-based, can't hang)
    const useFallbackOnly = processed >= FULL_AST_CUTOFF

    try {
      let result: any
      if (useFallbackOnly) {
        result = await extractFallbackResult(file, projectPath)
      } else {
        // Per-file timeout race — Bun may fire setTimeout even during CPU-bound WASM
        result = await Promise.race([
          parseFile
            // M60 yaml lane (2026-10-09): the IN-PROCESS path hands the analyzers the
            // project root too, so a file-scoped identity (a document, a module) is scoped
            // identically whether the file is parsed in a worker or in this process. The
            // worker path carries it at `pool-worker.ts`'s `contextFor`.
            ? parseFile(file, projectPath, { projectRoot: projectPath })
            : extractFallbackResult(file, projectPath),
          new Promise<any>((_, reject) =>
            setTimeout(() => reject(new Error("FILE_TIMEOUT")), FILE_TIMEOUT_MS)
          ),
        ])
      }

      consecutiveTimeouts = 0 // Reset on success
      if (result) {
        results.push({ filePath: file, ...result, success: true })
      }
    } catch (e: any) {
      const isTimeout = e?.message === "FILE_TIMEOUT"
      if (isTimeout) {
        consecutiveTimeouts++
        log.warn(`in-process parse timed out after ${FILE_TIMEOUT_MS}ms for ${file} (${consecutiveTimeouts}/${MAX_CONSECUTIVE_TIMEOUTS})`)
      } else {
        consecutiveTimeouts = 0
        log.warn(`in-process parse failed for ${file}: ${e?.message}`)
      }
      // Store error metadata for the file
      results.push({ filePath: file, success: false, error: e?.message || String(e) })
    }
    processed++
    onProgress(processed, files.length, file)

    // Store results in DB every 100 files (same as worker pool batch)
    if (results.length >= 100) {
      const batch = results.splice(0, results.length)
      const flushStart = Date.now()
      try {
        await storeResults(projectId as any, projectPath, batch, { skipResolution: true })
        if (telemetry) telemetry.dbFlushMs += Date.now() - flushStart
        log.info(`stored ${batch.length} file results in DB`)
      } catch (e: any) {
        if (telemetry) telemetry.dbFlushMs += Date.now() - flushStart
        log.error(`storeResults failed: ${e?.message || String(e)}`)
      }
      // Re-add for return value
      results.push(...batch)
    }
  }

  // Flush remaining results to DB. skipResolution=false so the cross-file
  // relationship resolution pass runs once at the end (parity with the
  // opencode brain's final pass — otherwise cross-file edges are missing).
  if (results.length > 0) {
    const flushStart = Date.now()
    try {
      await storeResults(projectId as any, projectPath, results, { skipResolution: false })
      if (telemetry) telemetry.dbFlushMs += Date.now() - flushStart
      log.info(`stored final ${results.length} file results in DB`)
    } catch (e: any) {
      if (telemetry) telemetry.dbFlushMs += Date.now() - flushStart
      log.error(`final storeResults failed: ${e?.message || String(e)}`)
    }
  }

  return results
}

async function extractFallbackResult(filePath: string, projectPath: string): Promise<any> {
  const { extractFallback } = await import("./pool-worker")
  const { readFile } = await import("fs/promises")
  const path = await import("path")
  const content = await readFile(filePath, "utf-8")
  const ext = path.extname(filePath).slice(1).toLowerCase()
  const stat = await import("fs").then((fs) => fs.statSync(filePath))
  let hash = ""
  try {
    if (typeof Bun !== "undefined") {
      hash = Bun.hash(content).toString(36)
    } else {
      // FNV-1a (32-bit) — deterministic cross-runtime fallback
      let h = 0x811c9dc5
      for (let i = 0; i < content.length; i++) {
        h ^= content.charCodeAt(i)
        h = Math.imul(h, 0x01000193)
      }
      hash = (h >>> 0).toString(36)
    }
  } catch {}
  const langMap: Record<string, string> = {
    ts: "typescript", tsx: "tsx", js: "javascript", jsx: "jsx",
    py: "python", rs: "rust", go: "go", rb: "ruby", java: "java",
    cs: "csharp", cpp: "cpp", c: "c", h: "c", swift: "swift",
    kt: "kotlin", scala: "scala", php: "php", lua: "lua", r: "r",
    pl: "perl", sh: "bash", bash: "bash", zsh: "bash",
  }
  return extractFallback(content, langMap[ext] || ext, hash, stat.size, stat.mtimeMs)
}

// ============================================================================
// WORKER POOL PARSER
// ============================================================================

function findOnPath(name: string): string | null {
  const paths = (process.env.PATH || "").split(path.delimiter)
  for (const dir of paths) {
    const candidate = path.join(dir, name)
    try {
      if (require("fs").existsSync(candidate)) return candidate
    } catch {}
  }
  return null
}

// Resolve the correct fork target for pool workers. fork() always loads its
// first arg as a script under process.execPath, so the target is always the
// worker module path — never the executable.
// - Compiled dist (plain Node): dist/pool-worker.js
// - Dev (Node + tsx): tsx binary (local .bin, then PATH) + src/ast/pool-worker.ts
// - Dev (Bun): bun binary + src/ast/pool-worker.ts (runs TypeScript natively)
function resolvePoolWorkerFork(): { workerPath: string | null; workerArgs: string[] } {
  const moduleDir = path.dirname(require("url").fileURLToPath(import.meta.url))
  const isCompiled =
    (moduleDir.endsWith(`${path.sep}dist`) || moduleDir.includes(`${path.sep}dist${path.sep}`)) &&
    !moduleDir.includes(`${path.sep}src${path.sep}`)
  if (isCompiled) {
    return {
      workerPath: path.join(moduleDir, "pool-worker.js"),
      workerArgs: [],
    }
  }
  const projectRoot = path.resolve(moduleDir, "../..")
  const workerEntry = path.join(projectRoot, "src", "ast", "pool-worker.ts")
  if (process.execPath.endsWith("node") || process.execPath.endsWith("node.exe")) {
    // Dev mode with tsx — local bin first, then PATH. If neither exists, the
    // fork test fails fast and indexing falls back to in-process.
    const localTsx = path.join(projectRoot, "node_modules", ".bin", "tsx")
    const tsxPath = require("fs").existsSync(localTsx) ? localTsx : findOnPath("tsx")
    if (!tsxPath) return { workerPath: null, workerArgs: [] }
    return { workerPath: tsxPath, workerArgs: [workerEntry] }
  }
  // Bun: runs TypeScript natively — fork the worker entry itself
  return { workerPath: workerEntry, workerArgs: [] }
}

/**
 * Why a worker pool could not be started, in terms a user can act on.
 *
 * `resolvePoolWorkerFork` returns `workerPath: null` when it cannot find a
 * TypeScript loader, but its two call sites used to pass that straight into
 * `fork()`. `fork(null)` throws a TypeError, and because the call sat inside a
 * broad try/catch the throw was swallowed and reported as a generic
 * "worker pool unavailable" — so a missing `tsx` looked identical to a genuine
 * crash, and the run silently degraded to serial in-process parsing.
 *
 * This narrows the diagnosis so the CLI can name the actual cause and the fix.
 *
 * M40.A9: no in-tree caller BY DESIGN. The structured resolver
 * (`resolvePoolWorkerFork`) is what product code consumes; this returns the human
 * sentence a CLI wrapper prints when that resolver finds no loader. Keep exported;
 * do not call from product paths.
 */
export function describePoolWorkerUnavailable(): string {
  // Retained for callers that only want prose. The resolver below is the
  // structured path and should be preferred.
  if (process.execPath.endsWith("node") || process.execPath.endsWith("node.exe")) {
    const moduleDir = path.dirname(require("url").fileURLToPath(import.meta.url))
    const projectRoot = path.resolve(moduleDir, "../..")
    const localTsx = path.join(projectRoot, "node_modules", ".bin", "tsx")
    if (!require("fs").existsSync(localTsx) && !findOnPath("tsx")) {
      return (
        "no TypeScript loader found: neither node_modules/.bin/tsx nor tsx on PATH. " +
        "Run `npm install` (or `npm i -D tsx`) to restore parallel indexing, or set " +
        "BB_POOL_WORKER=0 to accept serial in-process indexing."
      )
    }
  }
  return "the worker pool could not be forked; falling back to serial in-process indexing"
}

export async function processWithWorkerPool(
  projectId: ProjectID,
  projectPath: string,
  files: string[],
  onProgress: (processed: number, total: number, currentFile: string) => void,
  telemetry?: { dbFlushMs: number; retries: number; workerCount: number; workerStartupFailures: number; poisonFiles: number },
  signal?: AbortSignal,
  /**
   * DID THIS RUN WALK THE PROJECT'S WHOLE ADMITTED FILE SET? The one fact `ProjectIndex.complete` may
   * rest on, and only the CALLER has it: `files` here is the run's list, and under a cap, a stride or
   * an incremental reindex that list is a FRAGMENT of the project.
   *
   * OPTIONAL AND FAIL-CLOSED: an absent scope means `complete: false`, and an index marked incomplete
   * cannot support a "the project declares no such name" claim — the only use a project-scope index
   * has. A caller that does not say leaves it false, exactly as `ProjectIndex.complete` reads an
   * absent field.
   */
  indexScope?: { complete: boolean },
): Promise<FileResult[]> {
  const concurrency = ParallelIndexerConfig.concurrency
  const batchSize = ParallelIndexerConfig.workerBatchSize
  const numWorkers = Math.min(concurrency, Math.ceil(files.length / batchSize) || 1)
  const timeoutMs = ParallelIndexerConfig.fileTimeoutMs
  // M21.W1: a forked worker must signal `ready` within this window or it is
  // presumed hung (engine boot crash, broken runtime). Env-configurable so the
  // startup watchdog is deterministically exercisable in fixtures.
  const workerStartupTimeoutMs = Number(process.env.BB_WORKER_STARTUP_TIMEOUT_MS || 30000)

  // ── Event-loop stall detector: the watchdog must not blame the worker for the
  // parent's block ─────────────────────────────────────────────────────────────
  // `handleWorkerTimeout` is a WALL-CLOCK timer in the parent, and the parent is
  // the only process that touches SQLite — synchronously. One long `flushDbBatch`
  // therefore expires the timers of every in-flight batch at once, and the pool
  // is killed as a unit: measured 99 kills in one run, in bursts of exactly 7
  // (the whole pool), every 3-5 minutes, while the machine sat at load 4.1 and the
  // same files parsed in 82-520 ms. A worker was never the slow part.
  //
  // The tick below measures how long the loop was ACTUALLY blocked, and
  // `decideWatchdog` refuses to kill a worker for a window the parent spent
  // blocked. See src/ast/watchdog-policy.ts for the measurements and the rule.
  let lastStallMs = 0
  let lastStallEndedAt = 0
  let stalledTotalMs = 0
  let watchdogDeferrals = 0
  let workerKills = 0
  let poolCompletionLogged = false
  let stallTickAt = Date.now()
  const stallTimer = setInterval(() => {
    const tickNow = Date.now()
    const lateness = tickNow - stallTickAt - WATCHDOG_TICK_MS
    stallTickAt = tickNow
    if (lateness >= WATCHDOG_MIN_STALL_MS) {
      lastStallMs = lateness
      lastStallEndedAt = tickNow
      stalledTotalMs += lateness
      log.warn("parent event loop was blocked", { ms: lateness, stalledTotalMs })
    }
  }, WATCHDOG_TICK_MS)
  // Never hold the process open for a diagnostic.
  stallTimer.unref?.()

  log.debug("starting worker pool", { numWorkers, files: files.length, batchSize })

  // Streaming DB batch
  let pendingDbBatch: FileResult[] = []
  const dbPromises: Array<
    Promise<{
      symbols: number
      relationships: number
      imports: number
      failed?: boolean
      rolledBackBatches?: number
      rolledBackFiles?: number
    }>
  > = []

  // Stall-bounded flush (opt-in, measured — the DEFAULT is deliberately the cheap
  // end, because correctness no longer depends on shortening the block; the
  // deferral policy in watchdog-policy.ts already survives it).
  //
  // A `storeResults` call is ONE synchronous pass through better-sqlite3: it holds
  // the parent's event loop for its whole duration. Measured, same graph both ways
  // (relHash `2d44228f89e5bb77` at n800, `8b164c3b570db152` at n200):
  //
  //   tier  chunk  files  wallMs  parseMs  dbFlushMs  blocks>=1s  blockedMs
  //   n200      4    196   30,790   24,048     20,165           0          0
  //   n200     10    196   30,510   24,055     14,619           1      1,535
  //   n200     20    196   30,214   24,060     13,555           8     10,782
  //   n800      4    796   55,200   42,786    127,066           1      1,024
  //   n800     20    796   52,782   41,058     32,406           7     10,294
  //
  // Chunking 20 files into 5 transactions costs 4x the store CPU at n800 and is
  // 2.4 s SLOWER end to end, so it buys responsiveness, not speed. It is kept as a
  // lever (`BB_DB_FLUSH_CHUNK=4`) for a deployment whose blocks would outlast the
  // per-file timeout on a much larger database — there, the 4x store cost is
  // cheaper than waiting out the deferrals.
  const FLUSH_CHUNK_FILES = Number(process.env.BB_DB_FLUSH_CHUNK || 20)
  const flushDbBatch = async (
    batchToStore: FileResult[],
  ): Promise<{
    symbols: number
    relationships: number
    imports: number
    failed?: boolean
    rolledBackBatches?: number
    rolledBackFiles?: number
  }> => {
    if (batchToStore.length === 0) return { symbols: 0, relationships: 0, imports: 0 }
    const flushStart = Date.now()
    let symbols = 0
    let relationships = 0
    let imports = 0
    let rolledBackBatches = 0
    let rolledBackFiles = 0
    try {
      for (let i = 0; i < batchToStore.length; i += FLUSH_CHUNK_FILES) {
        const chunk = batchToStore.slice(i, i + FLUSH_CHUNK_FILES)
        const stats = await storeResults(projectId, projectPath, chunk, { skipResolution: true })
        symbols += stats.symbols
        relationships += stats.relationships
        imports += stats.imports
        rolledBackBatches += stats.rolledBackBatches ?? 0
        rolledBackFiles += stats.rolledBackFiles ?? 0
        // Yield between chunks: this is the line that keeps the loop responsive.
        if (i + FLUSH_CHUNK_FILES < batchToStore.length) {
          await new Promise((r) => setImmediate(r))
        }
      }
      if (telemetry) telemetry.dbFlushMs += Date.now() - flushStart
      return { symbols, relationships, imports, rolledBackBatches, rolledBackFiles }
    } catch (e: any) {
      if (telemetry) telemetry.dbFlushMs += Date.now() - flushStart
      // Same contract as before chunking: a failed batch is reported as failed and
      // the caller skips it. Chunks already committed before the failure are not
      // subtracted back out — the counts here are the batch's, not a running total,
      // and under-reporting a failed batch is the honest direction to err.
      log.error("storeResults failed", { error: e?.message, batchSize: batchToStore.length, chunkFiles: FLUSH_CHUNK_FILES })
      return {
        symbols: -1,
        relationships: -1,
        imports: -1,
        failed: true,
        rolledBackBatches: 1,
        rolledBackFiles: batchToStore.length,
      }
    }
  }

  // async: the project-index build below awaits a dynamic import, and an `await` in a
  // non-async Promise executor is a parse error rather than a runtime one.
  return new Promise(async (resolve) => {
    const results: FileResult[] = []

    let processed = 0

    // ── SOL-21: the project index, built ONCE per run and shipped with every batch.
    //
    // WHY IT IS BUILT HERE AND NOT IN THE WORKER. A worker sees only its BATCH, so an
    // index built there would resolve against whatever else happened to be in that batch
    // — the same file would get a different answer depending on the run. Building it
    // once here, from the whole run's file list, and shipping it makes every file in a
    // run see the SAME project view.
    //
    // AND WHY THAT IS STILL RUN-DEPENDENT, STATED RATHER THAN GLOSSED. The index is
    // built from `files`, which for an INCREMENTAL run is a subset of the project, so an
    // incremental run produces LESS enrichment than a full one. That is why the analyzer
    // stamps `projectIndexSupplied` on every row: a per-file answer and a settled answer
    // are then distinguishable in the store, and enrichment is MONOTONIC — a full re-index
    // can only add resolution, never contradict a settled one, because a settled one is
    // written only when the index knew. Resolving against the whole project on an
    // incremental run would need a second discovery pass that honours .bbignore and
    // .git boundaries, and duplicating that logic is a worse risk than an under-enriched
    // incremental run.
    //
    // Opt-in per EXTENSION, and the only entries are ones this repository has measured the
    // benefit of. A language with no entry pays nothing and behaves exactly as before.
    //
    // `.fs` and NOT `.fsi`: an F# signature/definition pair states the same entity twice, and
    // indexing the `.fsi` too would let a `.fs` file resolve a target to a surface declared only
    // there — a real population (3,689 edges on the lane's corpus census), but one whose identity
    // rule (which of the two a target means) is undecided, and an index is the wrong place to
    // decide it by accident.
    //
    // FS-P16. APPLIED TWICE: this block was silently reverted once by a stale write from another
    // session editing this file, and the symptom was invisible — the run simply produced the
    // pre-index classes (0 `in-project-*` rows in the store) with no warning anywhere, because a
    // missing index is a SUPPORTED state. The store-side check that catches it is written down in
    // `docs/analyzers/fsharp.md` pass 16: index a small F# project and count
    // `in-project-*` in `brain_relationship.metadata`; 0 means the registration is gone.
    // `.proto` ADDED 2026-10-11 (protobuf lane). The entry is INERT WITHOUT A SPEC: measured over the
    // whole corpus (847 .proto files), the Solidity default yields 0 names and 0 types — an entry that
    // indexes the right SHAPE and holds nothing, which is the dart situation one layer down.
    //
    // DART ADDED 2026-10-18 — the INVERSE of the protobuf note above: the spec existed
    // (`DART_DECLARATION_SPEC` in project-index.ts, exercised by the m14 gate's own `INDEX_SPECS`
    // arm) and the ANALYZER already consumed it (`dartCompanionFor` / `extractOverrideRelationships` /
    // `extractExpressionRelationships` in src/ast/real-dart-analyzer.ts take `context.projectIndex`),
    // but the extension was in NO production table — so in the store every one of those reads was
    // DEAD and the dart lane's cross-file override/extends/implements resolution ran per-file only.
    // A spec plus an analyzer plus a gate arm is not a wire; the entry below is.
    // JAVASCRIPT (2026-10-18): `.js/.jsx/.mjs/.cjs` were absent, so no project index was ever built for
    // the lane and its fail-closed module claims could never verify. Added together with the spec below
    // and the gate's INDEX_SPECS entry — all three halves in one change, because a half-wire reads as
    // covered and measures nothing (see the `.scss`/`.groovy` notes).
    // CPP (task-22): `.cpp/.cc/.cxx/.c++` are translation units, `.hpp/.hxx/.ipp/.inl` are headers-by-
    // extension (already admitted by the analyzer's population), `.cu` is a CUDA translation unit the
    // cpp grammar reads. `.h` is DELIBERATELY ABSENT: that boundary is shared with the C lane
    // (production path-only .h->c vs the engine's content sniff) and is priced in
    // CPP-INDEX-PROPOSAL.md §1b; adding it here would silently answer a crossover question one lane
    // cannot settle alone.
    const PROJECT_INDEX_EXTENSIONS: Record<string, string> = { ".sol": "solidity", ".fs": "fsharp", ".proto": "protobuf", ".scss": "scss", ".java": "java", ".dart": "dart", ".py": "python", ".ts": "typescript", ".tsx": "typescript", ".js": "javascript", ".jsx": "javascript", ".mjs": "javascript", ".cjs": "javascript", ".cpp": "cpp", ".cc": "cpp", ".cxx": "cpp", ".c++": "cpp", ".hpp": "cpp", ".hxx": "cpp", ".ipp": "cpp", ".inl": "cpp", ".cu": "cpp", ".rb": "ruby",
      // CLOJURE - the .clj/.cljs/.cljc files only. THE `.edn` FILES ARE RULED OUT: an .edn file is a DATA
      // FILE (a manifest) with no `(ns ...)` form, so its index is EMPTY BY CONSTRUCTION, and an index that
      // cannot hold a declaration is not a small index - it is a MISLEADING one. The .edn content is read by
      // the MANIFEST READER (validation/m14/fixtures/clojure/clojure-manifest-facts.ts), which is where the
      // clojure claim's evidence comes from - not by an indexer.
      ".clj": "clojure", ".cljs": "clojure", ".cljc": "clojure",
    }
    // THE THREE NEW EXTENSIONS BUILD ONLY ON A COMPLETE WALK (see `indexScope`). The five pre-existing
    // lanes consume the index for RESOLUTION and tolerate an incomplete one — behaviour that must not
    // change — while python/typescript have no consumer yet and their index exists only to support a
    // project-scope CLAIM, which an incomplete index can never support. Building it anyway would pay a
    // SECOND FULL PARSE of every project on every capped/incremental run (measured 8.6-24.5 ms/file,
    // ~16 s on ansible's 1,858 .py files) for an artefact no one may read. Fail-closed, and cheap.
    // JS joins the claim-only set for the same reason as python/ts: its import/global claims are
    // fail-closed on `complete===true`, so an INCOMPLETE walk must not pay a second full parse for an
    // index nobody may read.
    const CLAIM_ONLY_INDEX_EXTENSIONS = new Set([".py", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"])
    // `.groovy` IS DELIBERATELY ABSENT, and it was added and then removed in the same change: this
    // table is only half the contract, and the other half is `specByLang` below. With `.groovy` here
    // and no groovy spec there, the lookup fell through to `?? SOLIDITY_DECLARATION_SPEC` and
    // indexed GROOVY declarations with the SOLIDITY spec — which is EXACTLY the defect this file's
    // `.scss` comment records from this morning (`.scss` reached the table without its spec being
    // reachable). A lane is wired when BOTH halves exist, not when its extension is listed.
    let projectIndexes: Record<string, unknown> | undefined
    try {
      const wanted = new Set<string>()
      for (const f of files) {
        const base = f.slice(f.lastIndexOf("/") + 1)
        const dot = base.lastIndexOf(".")
        if (dot <= 0) continue
        const ext = base.slice(dot).toLowerCase()
        if (PROJECT_INDEX_EXTENSIONS[ext] !== undefined) wanted.add(ext)
      }
      if (wanted.size > 0) {
        const mod: any = await import("./project-index")
        // ── THE WASM PATH WAS WRONG IN THE PRODUCTION BINARY, AND IT DISABLED THIS WHOLE BLOCK ──
        //
        // This used to compute `repoRoot = dirname(import.meta.url) + "../.."`. From `src/ast`
        // that is the repo root and every path works. But `bin/bb` runs `dist/`, and from `dist/`
        // the same expression resolves to the directory ABOVE the checkout — measured:
        // `dirname = <corpus-root>/mcp/backbencher-brain/dist` -> `../..` = `<corpus-root>/mcp`,
        // where `wasm/tree-sitter-python.wasm` does not exist. So in the only path users run,
        // `resolvePoolWorkerFork`-adjacent wasm lookups all missed, the project index was never
        // built, and EVERY index-based claim silently degraded to its fallback:
        // `projectIndexResolution`, `projectLocalModule`, `importedName`, `ownerMemberAbsent` all
        // counted 0 and `brain_import.resolved_symbol_id` was 0/1,238. A fleet-wide silence, not a
        // python-lane problem — found by the python lane, which noticed its own fix moved 0 rows.
        //
        // The fix is not a new path arithmetic, it is to use the resolver this repo already has:
        // `bbWasmCandidates()` knows BOTH layouts (`src/ast` two levels down, `dist/` one level
        // down) plus the data-dir cache and the cwd, and falls back safely. Reimplementing that
        // here is what produced the defect.
        const wasmCandidates = (file: string): string => {
          const dir = path.dirname(require("url").fileURLToPath(import.meta.url))
          const cands = bbWasmCandidates(dir, file)
          // FIRST THAT EXISTS, not `[0]`. Candidate 0 is the SOURCE layout (`<moduleDir>/../../wasm`),
          // which is correct from `src/ast` and WRONG from `dist/` — taking `[0]` blindly would have
          // reproduced the very defect this replaced, one level lower. Verified from the bundle:
          // candidates for tree-sitter-python.wasm are [miss, HIT, HIT, HIT].
          const { existsSync: wasmExistsNow } = require("fs")
          for (const c of cands) if (wasmExistsNow(c)) return c
          return cands[0]
        }
        const wasmByLang: Record<string, string> = {
          // RUBY (task-22): the same wasm the ruby analyzer loads (wasm/tree-sitter-ruby.wasm).
          ruby: wasmCandidates("tree-sitter-ruby.wasm"),
          // CLOJURE - the same asset the clojure analyzer loads (wasm/tree-sitter-clojure.wasm,
          // sha256 90f8866b74d04e16...), so the indexer and the analyzer parse with ONE grammar.
          clojure: wasmCandidates("tree-sitter-clojure.wasm"),
          solidity: wasmCandidates("tree-sitter-solidity.wasm"),
          fsharp: wasmCandidates("tree-sitter-fsharp.wasm"),
          protobuf: wasmCandidates("tree-sitter-protobuf.wasm"),
          scss: wasmCandidates("tree-sitter-scss.wasm"),
          // The wasm each ANALYZER loads, not the nearest filename: `wasm/typescript.wasm` also
          // exists, and the analyzer's head comment pins `tree-sitter-typescript.wasm`.
          python: wasmCandidates("tree-sitter-python.wasm"),
          // The cpp grammar the engine loads (engine.ts case "cpp": tree-sitter-cpp/tree-sitter-cpp.wasm).
          cpp: wasmCandidates("tree-sitter-cpp.wasm"),
          typescript: wasmCandidates("tree-sitter-typescript.wasm"),
          // Same rule for dart: `wasm/dart.wasm` also exists (same bytes today), but the dart
          // analyzer's head comment pins `tree-sitter-dart.wasm` (grammar line 20).
          dart: wasmCandidates("tree-sitter-dart.wasm"),
          // JAVA AND JAVASCRIPT HAD A SPEC AND AN EXTENSION BUT NO GRAMMAR ENTRY, so their project
          // index was NEVER BUILT and the spec was dead code. Found by the data-languages lane with a
          // three-table audit. This is the MIRROR of the `.scss`/`.groovy` defect this file warns
          // about twice: those were extension-without-spec (declarations indexed with the WRONG
          // rules); these are extension-and-spec-without-wasm (NO index at all). The file's rule was
          // "a lane is wired when BOTH halves exist" — it needs THREE: extension, spec AND grammar,
          // because a spec with no grammar is equally inert.
          //
          // JAVA IS THE REAL DEFECT: real-java-analyzer.ts reads `projectIndex` 61 times, every one
          // of them `context?.projectIndex`, so all 61 have always been undefined. JAVASCRIPT is
          // mostly latent (2 reads, and `.js` is claim-only), but wiring it costs one line and
          // removes the asymmetry. Both wasm files already ship in `wasm/`.
          java: wasmCandidates("tree-sitter-java.wasm"),
          javascript: wasmCandidates("tree-sitter-javascript.wasm"),
        }
        // The SPEC is per language for the reason project-index.ts gives: the generic extractor
        // reads `childForFieldName("name")`, which is true of Solidity and false of F# three ways
        // (a clause's name is an UNNAMED `type_name` child, a member is named after the instance
        // dot, an abstract member's name is its signature's first identifier). A language absent
        // here keeps Solidity's spec, which is what every pre-existing entry did and is why this
        // map is additive rather than a rewrite.
        const specByLang: Record<string, unknown> = {
          // RUBY (task-22), wired WITH its extension entry and wasm in the same change — all three
          // halves, for the `.scss`/`.groovy` reason recorded above: a spec without its entry indexes
          // nothing, and an extension without its spec indexes ruby declarations with the wrong rules.
          ruby: mod.RUBY_DECLARATION_SPEC,
          // CLOJURE - all three halves wired in the same change (the .scss/.groovy reason recorded
          // above): an extension without its spec indexes clojure declarations with the WRONG rules, and
          // a spec without its entry indexes nothing. The spec lives in the SHARED INDEX, not in the
          // analyzer, so it is read from ./project-index - the java/dart/solidity precedent.
          clojure: mod.CLOJURE_DECLARATION_SPEC,
          solidity: mod.SOLIDITY_DECLARATION_SPEC,
          fsharp: mod.FSHARP_DECLARATION_SPEC,
          // `.scss` was added to PROJECT_INDEX_EXTENSIONS without an entry here, so the lookup below
          // fell through to `?? SOLIDITY_DECLARATION_SPEC` and indexed SCSS declarations with the
          // SOLIDITY spec. The spec is now exported (see project-index.ts) and mapped by name.
          scss: mod.SCSS_DECLARATION_SPEC,
          // JAVA. `qualifyTypeWithFile` gives the index the fully-qualified type names a LOCALITY
          // question needs (`java.util.List` vs `org.grails.Foo` are the same shape otherwise), which
          // is the same reasoning `.scss` needed its spec for.
          java: mod.JAVA_DECLARATION_SPEC,
          // DYNAMIC, like `mod` above: the indexer does not otherwise import an analyzer, and a static
          // import would pull the whole engine into its startup for a spec used once. The spec lives in
          // the language's own analyzer because the grammar's declarations are named by a CHILD node
          // (`message_name`, not a `name` field) and the `package` is a SIBLING of the declaration.
          protobuf: (await import("./real-protobuf-analyzer")).PROTOBUF_DECLARATION_SPEC,
          // BOTH HALVES, named together — the `.scss`/`.groovy` notes above record what a half-wire
          // costs: the lookup falls through to `?? SOLIDITY_DECLARATION_SPEC` and indexes a lane's
          // declarations with the wrong grammar's rules. These specs live in project-index.ts and are
          // reached through the dynamic `mod` import already in scope.
          python: mod.PYTHON_DECLARATION_SPEC,
          typescript: mod.TYPESCRIPT_DECLARATION_SPEC,
          // JAVASCRIPT: the spec's member/nameOnly/base rules are what make `class A extends B`,
          // `export { item } from` and a bare `import { item }` provable across project files.
          javascript: mod.JAVASCRIPT_DECLARATION_SPEC,
          // CPP, wired with its extension entries and wasm in the same change — all three halves, for
          // the `.scss`/`.groovy` reason: a spec without its entry indexes nothing and measures less.
          cpp: mod.CPP_DECLARATION_SPEC,
          // DART, wired with its entry and wasm in the same change (see the block comment above
          // PROJECT_INDEX_EXTENSIONS). The spec is the whole point here: `baseResolver` and
          // `memberNodes` are what make `class A extends B` / `with M` / `implements I` resolvable
          // across files, and `typeNodes` names the grammar's declaration nodes (`class_definition`,
          // `mixin_declaration`, ...) which the generic Solidity spec does not.
          dart: mod.DART_DECLARATION_SPEC,
        }
        const { existsSync: wasmExists } = await import("fs")
        // ── ONE INDEX PER LANGUAGE, KEYED BY EVERY EXTENSION THAT LANGUAGE OWNS ─────────────────
        //
        // This used to build ONE INDEX PER EXTENSION, and `pool-worker.ts` selects by the file's
        // own extension (`indexCache.get(extnameOf(filePath))`). So a `.cpp` file was handed an
        // index built from `.cpp` files ALONE — never its header's declarations. Measured by the
        // c-family lane on `.corpus/sampleapp/windows/runner`:
        //
        //   .cpp index typeKinds = [WindowClassRegistrar]           (no Win32Window/FlutterWindow)
        //   .hpp index typeKinds = [FlutterWindow, Win32Window, Size, Point]
        //
        // The consequence is not a missing claim, it is a WRONG BINDING at confidence 1.0:
        // `Win32Window::OnCreate` was bound to `FlutterWindow::OnCreate` (the ENCLOSING class) via
        // `r2-bare-name-same-file`, because with the `.cpp`-only index the analyzer published no
        // `owner` for the row at all, so the owner channel never saw it and the bare-name pass was
        // free to bind across scopes. The true target is `win32_window.cpp:266`.
        //
        // The index is a PROJECT-scope artefact; splitting it by file extension was never a
        // meaningful boundary, only an accident of this loop. Building once per language over the
        // union of that language's files, then publishing the SAME serialized index under each of
        // its extensions, makes a `.cpp` file see the declarations its `.hpp` header publishes.
        //
        // `.h` is also absent from PROJECT_INDEX_EXTENSIONS, so ordinary C++ header/impl layouts hit
        // this on almost every project; the union fixes that too, for every language with multiple
        // extensions (cpp 9, typescript 2, javascript 4, ruby, clojure 3, ...).
        const byExt: Record<string, unknown> = {}
        const extsByLang = new Map<string, string[]>()
        for (const ext of wanted) {
          const lang = PROJECT_INDEX_EXTENSIONS[ext]
          if (lang === undefined) continue
          const list = extsByLang.get(lang) ?? (extsByLang.set(lang, []), extsByLang.get(lang)!)
          list.push(ext)
        }
        for (const [lang, exts] of extsByLang) {
          const wasm = wasmByLang[lang]
          if (wasm === undefined || !wasmExists(wasm)) continue
          // A claim-only language still needs a COMPLETE walk; if any of its extensions is
          // claim-only the language-level index keeps that contract.
          const claimOnly = exts.some((e) => CLAIM_ONLY_INDEX_EXTENSIONS.has(e))
          if (claimOnly && indexScope?.complete !== true) continue
          const subset = files.filter((f) => {
            const base = f.slice(f.lastIndexOf("/") + 1)
            const dot = base.lastIndexOf(".")
            if (dot <= 0) return false
            return exts.includes(base.slice(dot).toLowerCase())
          })
          if (subset.length === 0) continue
          const built = await mod.buildProjectIndexFromDisk(wasm, subset, specByLang[lang] ?? mod.SOLIDITY_DECLARATION_SPEC)
          // THE COMPLETENESS CONTRACT, applied where the fact lives. No builder can set this itself —
          // only the run's caller knows whether its file list was the project — so the scope is the
          // only honest source, and false stays false: an incomplete index must never claim.
          if (indexScope?.complete === true) built.complete = true
          const serialized = mod.serializeProjectIndex(built)
          for (const ext of exts) byExt[ext] = serialized
          log.info("project index built", { lang, exts: exts.join(","), files: subset.length, types: built.typeKinds.size })
        }
        if (Object.keys(byExt).length > 0) projectIndexes = byExt
      }
    } catch (e: any) {
      // A failure here must not fail the run: no index is exactly the pre-SOL-21
      // behaviour, and enrichment is additive by construction.
      log.warn("project index unavailable, indexing per-file", { error: e?.message ?? String(e) })
      projectIndexes = undefined
    }

    const fileQueue = [...files]
    const fileRetries = new Map<string, number>() // Track retries per file; skip after 3 attempts
    const MAX_FILE_RETRIES = 3
    const pendingBatches = new Map<
      number,
      {
        files: string[]
        worker: ChildProcess
        timeout: ReturnType<typeof setTimeout>
        currentFile?: string
        attempts?: number
        /** Watchdog deferrals granted to this batch (see watchdog-policy.ts). */
        deferrals?: number
      }
    >()
    let batchCounter = 0
    // M21.R3: cooperative cancellation. Once aborted, stop dispatching new
    // batches; in-flight batches drain and the pool resolves normally so the
    // DB keeps only fully-stored files (the durable checkpoint).
    const aborted = () => signal?.aborted ?? false

    const workers = new Set<ChildProcess>()
    const idleWorkers: ChildProcess[] = []
    /**
     * Workers that have exited. Membership is what makes "is this worker still
     * usable?" answerable, which the pool previously never asked.
     *
     * THE RACE THIS EXISTS TO CLOSE. A worker can exit before its `exit` event
     * is delivered AND before a queued message from it is delivered. The two
     * orderings are not guaranteed relative to each other, so:
     *
     *   1. the process exits        -> `exit` handler runs, `idleWorkers`
     *                                  does not contain the worker yet, so its
     *                                  splice is a no-op
     *   2. a queued `engine_fail`   -> the handler runs LATER and does
     *      message is delivered        `idleWorkers.push(worker)` unconditionally
     *
     * The dead worker is now in the idle pool. `scheduleNext` shifts it and calls
     * `worker.send(...)` on a closed IPC channel, which raises EPIPE. On a
     * ChildProcess that surfaces as an 'error' event, and nothing is listening,
     * so Node terminates the whole index process and the in-flight batch is lost.
     *
     * Measured on this repository: the index reached 1,361 of 7,354 files and
     * died; on `--resume` it reached 1,777, then 1,839, then 2,108. The trigger
     * was always a large JSON file, and always after the pool had been running
     * long enough for an engine-failure/exit race.
     *
     * Two independent guards, because either alone leaves a window: membership
     * here stops a dead worker entering the pool, and the `send` try/catch below
     * stops a dead worker that is already in it from taking the process down.
     */
    const deadWorkers = new Set<ChildProcess>()

    function handleWorkerTimeout(worker: ChildProcess, batchId: number) {
      try {
        const batch = pendingBatches.get(batchId)
        if (!batch) return

        // An expired timer is only evidence about the worker when the PARENT was
        // able to observe it. If the event loop spent a large part of this
        // batch's window blocked in a synchronous store, the worker is innocent:
        // re-arm and let it finish. Measured failure this prevents: 99 kills in
        // one run, in bursts of exactly 7 — the whole pool — every 3-5 minutes.
        const decision = decideWatchdog({
          now: Date.now(),
          lastStallMs,
          lastStallEndedAt,
          timeoutMs,
          deferrals: batch.deferrals ?? 0,
          // HOST OVERSUBSCRIPTION. The fraction test above only excuses a worker when the PARENT
          // was blocked; it cannot excuse one starved by another process, because a responsive
          // parent produces no stall evidence at all. MEASURED on this 8-core box with two
          // `bb index` runs in flight: each forks min(cpus-1,12)=7 workers, so 14 competed for 8
          // cores at load 19.5; react-clean lost 18 workers, u-kotlin 15, u-swift 12, and each kill
          // costs a file (u-kotlin and u-swift both ended missingAfterRecovery:1, recorded partial).
          // The store lock does not prevent it - it is PER PROJECT, so two corpora never contend.
          loadAverage1m: (() => {
            try {
              return os.loadavg()[0]
            } catch {
              return null
            }
          })(),
          cpuCount: cpus().length,
        })
        if (decision.action === "defer") {
          batch.deferrals = (batch.deferrals ?? 0) + 1
          watchdogDeferrals++
          clearTimeout(batch.timeout)
          batch.timeout = setTimeout(() => handleWorkerTimeout(worker, batchId), timeoutMs)
          log.warn(
            decision.reason === "host-oversubscribed"
              ? "watchdog deferred — the host is oversubscribed by other indexers, the worker was not slow"
              : "watchdog deferred — the parent's event loop was blocked, the worker was not",
            {
              batchId,
              currentFile: batch.currentFile,
              stallMs: lastStallMs,
              deferrals: batch.deferrals,
              ...(decision.reason === "host-oversubscribed"
                ? { loadAverage1m: os.loadavg()[0], cpuCount: cpus().length }
                : {}),
            },
          )
          return
        }

        clearTimeout(batch.timeout)
        pendingBatches.delete(batchId)

        workerKills++
        log.warn("Worker timed out or crashed, killing process", { batchId, currentFile: batch.currentFile, reason: decision.reason })

        try {
          worker.kill("SIGKILL")
        } catch (e: any) {}

        const currentFile = batch.currentFile

        if (currentFile) {
          results.push({ filePath: currentFile, success: false, timeout: true, error: "Worker crash/timeout" })
          pendingDbBatch.push({ filePath: currentFile, success: false, timeout: true, error: "Worker crash/timeout" })
          processed++
          try {
            onProgress(processed, files.length, currentFile)
          } catch (e: any) {}

          const idx = batch.files.indexOf(currentFile)
          if (idx !== -1 && idx < batch.files.length - 1) {
            const remaining = batch.files.slice(idx + 1)
            // Filter out files that have been retried too many times
            for (const f of remaining) {
              const retries = (fileRetries.get(f) || 0) + 1
              if (retries > MAX_FILE_RETRIES) {
                log.warn("Skipping file after max retries", { file: f, retries })
                results.push({ filePath: f, success: false, error: "Max retries exceeded" })
                processed++
                onProgress(processed, files.length, f)
              } else {
                fileRetries.set(f, retries)
                if (telemetry) telemetry.retries++
                fileQueue.unshift(f)
              }
            }
          }
        } else {
          // Worker died BEFORE reporting file_start. This is a Poison Pill batch.
          log.warn("Worker crashed before file_start. Dropping suspected poison pill.", { droppedFile: batch.files[0] })
          if (telemetry) telemetry.poisonFiles++
          results.push({ filePath: batch.files[0], success: false, error: "Worker crashed before file_start" })
          pendingDbBatch.push({ filePath: batch.files[0], success: false, error: "Worker crashed before file_start" })
          processed++
          try {
            onProgress(processed, files.length, batch.files[0])
          } catch (e: any) {}

          if (batch.files.length > 1) {
            const remaining = batch.files.slice(1)
            for (const f of remaining) {
              const retries = (fileRetries.get(f) || 0) + 1
              if (retries > MAX_FILE_RETRIES) {
                log.warn("Skipping poison-pill file after max retries", { file: f, retries })
                results.push({ filePath: f, success: false, error: "Max retries exceeded (poison pill)" })
                processed++
                onProgress(processed, files.length, f)
              } else {
                fileRetries.set(f, retries)
                if (telemetry) telemetry.retries++
                fileQueue.unshift(f)
              }
            }
          }
        }
      } catch (err) {
        log.error("Error in handleWorkerTimeout", { error: err })
      }
      // Dispatch queued files to any remaining idle workers
      scheduleNext()
    }

    // M21.W1: a worker that never reaches the ready state (fork failure, tsx
    // missing, engine boot crash) is a STARTUP failure — distinct from a
    // per-file parser failure. Track it so the pool can fail visibly instead
    // of silently stalling with zero usable workers.
    let startupFailures = 0
    // Allow at most one full pool of startup attempts before giving up. This
    // bounds the restart loop: a broken worker runtime must not cause an
    // infinite spawn-kill-spawn cycle with zero progress.
    const MAX_STARTUP_FAILURES = Math.max(numWorkers, 2)

    // Fail every file still queued with a visible startup-failure outcome so
    // the pool terminates instead of hanging with zero usable workers.
    const failRemainingAsStartup = () => {
      if (fileQueue.length === 0 && pendingBatches.size === 0) return
      const stuck = fileQueue.splice(0)
      for (const f of stuck) {
        results.push({ filePath: f, success: false, error: "worker pool unavailable (startup failure)" })
        processed++
        try { onProgress(processed, files.length, f) } catch {}
      }
      // The queue is now empty; without this the pool never resolves and the
      // whole index run hangs (the resolve only happens inside scheduleNext).
      scheduleNext()
    }

    const onStartupFailure = () => {
      startupFailures++
      if (telemetry) telemetry.workerStartupFailures = startupFailures
      // Bootstrap case: the very first createWorker calls all failed with no
      // worker ever forked (e.g. tsx missing). Nothing else will fire, so fail
      // visibly right here instead of hanging.
      if (workers.size === 0 && idleWorkers.length === 0 && fileQueue.length > 0 && startupFailures >= numWorkers) {
        failRemainingAsStartup()
      }
    }

    // Which workers have signalled `ready`. A worker that dies BEFORE that is a
    // startup failure, not a batch loss, and counting it is what makes the
    // restart cap below a cap.
    //
    // The bug this closes: `clearStartupTimer(worker)` is the first statement of
    // the `exit` handler, so a worker that died quickly could never trip the
    // startup watchdog, and nothing on the exit path incremented
    // `startupFailures`. A runtime that crashes before `ready` therefore forked a
    // replacement forever — zero files parsed, no error reported, the run simply
    // hung. Counted once per worker through countStartupFailure so the several
    // paths that can observe the same death cannot double-count it.
    const readyWorkers = new Set<ChildProcess>()
    const countStartupFailure = (w: ChildProcess) => {
      if ((w as any)._bbStartupCounted) return
      ;(w as any)._bbStartupCounted = true
      onStartupFailure()
    }

    function createWorker(workerId: number) {
      // Worker pool: fork a child process that enters pool-worker IPC mode.
      const { workerPath, workerArgs } = resolvePoolWorkerFork()
      if (!workerPath) {
        log.error("worker pool unavailable — no tsx binary found (dev mode)")
        onStartupFailure()
        return
      }
      if (telemetry) telemetry.workerCount++

      const worker = fork(workerPath, workerArgs, {
        env: { ...process.env, BB_POOL_WORKER: "1" },
        stdio: ["ignore", "pipe", "pipe", "ipc"],
      })
      workers.add(worker)

      // M21.W1 startup watchdog: if this worker never signals `ready` within
      // workerStartupTimeoutMs, kill it and count a startup failure. The exit
      // handler decides whether to spawn a replacement (within the restart
      // cap) or fail the remaining queue visibly.
      const startupTimer = setTimeout(() => {
        if (!workers.has(worker)) return
        log.warn("Worker did not become ready within startup timeout — killing", {
          workerId,
          timeoutMs: workerStartupTimeoutMs,
        })
        countStartupFailure(worker)
        try { worker.kill("SIGKILL") } catch (e: any) {}
      }, workerStartupTimeoutMs)
      ;(worker as any)._bbStartupTimer = startupTimer

      const clearStartupTimer = (w: ChildProcess) => {
        const t = (w as any)._bbStartupTimer
        if (t) {
          clearTimeout(t)
          ;(w as any)._bbStartupTimer = undefined
        }
      }

      // Worker stdout/stderr is piped (never inherited), so something has to drain it
      // or a chatty child fills the pipe buffer and deadlocks. But echoing every
      // line verbatim turned routine INFO logging from N workers into a wall of
      // `[WORKER-ERR] [INFO] [ast-engine] tree-sitter core initialized` noise
      // that buried the progress line users actually read.
      //
      // So: drain always (required), echo only when explicitly asked, and treat
      // the child's stderr as diagnostics rather than errors — a worker writing
      // to stderr is normal, not a failure.
      const echoWorkerOutput = process.env.BB_WORKER_ECHO === "1"
      const relayWorker = (tag: string) => (data: Buffer) => {
        if (!echoWorkerOutput) return
        // Buffer partial lines: a single chunk can split mid-line and produce
        // ragged, doubled output.
        const text = data.toString()
        for (const line of text.split("\n")) {
          if (line.trim().length > 0) process.stderr.write(`[${tag}] ${line}\n`)
        }
      }
      worker.stderr?.on("data", relayWorker("worker"))
      worker.stdout?.on("data", relayWorker("worker-out"))

      // A worker's IPC channel can fail ASYNCHRONOUSLY, and an unhandled 'error'
      // event on a ChildProcess kills the PARENT — taking the whole index run with
      // it, which is the failure class the dispatch guard's comment claims to have
      // fixed. The try/catch around `worker.send()` cannot see this: it only
      // catches a synchronous throw. Reproduced on Node v22.22.1 — a dispatch into
      // a worker that died while the parent was blocked in a synchronous store
      // returned `true`, and the write then failed with EPIPE as an unhandled
      // 'error' (process exit 7); after the `exit` event the same send returns
      // false AND emits ERR_IPC_CHANNEL_CLOSED (exit 1).
      //
      // So every worker carries an error handler for its whole life. The batch it
      // held is requeued by the `exit` handler, which follows; this handler's job
      // is to make the failure a worker loss instead of a run loss, and to retire
      // the worker deterministically so that requeue actually happens.
      worker.on("error", (err: Error) => {
        log.warn("worker IPC error — retiring the worker so its batch is requeued", {
          workerId,
          error: String((err as any)?.message ?? err),
        })
        deadWorkers.add(worker)
        clearStartupTimer(worker)
        const deadIdx = idleWorkers.indexOf(worker)
        if (deadIdx !== -1) idleWorkers.splice(deadIdx, 1)
        if (!readyWorkers.has(worker)) countStartupFailure(worker)
        try { worker.kill("SIGKILL") } catch {}
        scheduleNext()
      })

      worker.on("message", (msg: any) => {
        try {
          if (msg.type === "ready") {
            clearStartupTimer(worker)
            readyWorkers.add(worker)
            idleWorkers.push(worker)
            scheduleNext()
          } else if (msg.type === "engine_fail") {
            process.stderr.write(`[brain] worker ${msg.workerId} engine load FAILED: ${msg.error}\n`)
            clearStartupTimer(worker)
            // Only pool this worker if it is still alive. This branch is exactly
            // where a dead worker used to enter the pool: the message can be
            // delivered after the `exit` event that already ran the splice
            // below, and there the splice found nothing to remove. See
            // deadWorkers for the full ordering.
            if (deadWorkers.has(worker) || worker.exitCode !== null || worker.killed) {
              log.warn("engine_fail arrived from a worker that had already exited; not pooling it", { workerId: msg.workerId })
            } else {
              // Still add to idle — regex fallback can handle files without engine
              idleWorkers.push(worker)
            }
            scheduleNext()
          } else if (msg.type === "file_start") {
            const batch = pendingBatches.get(msg.batchId)
            if (batch) {
              batch.currentFile = msg.filePath
              clearTimeout(batch.timeout)
              batch.timeout = setTimeout(() => handleWorkerTimeout(worker, msg.batchId), timeoutMs)
            }
          } else if (msg.type === "file_done") {
            // Keep the DB batch shape AND the accounting shape in sync: the
            // full parse result (symbols/imports/relationships/…) flows to
            // both. A historical stub here — `{ filePath, success: true }`
            // with no symbols — made the M22.V5 summary bucket every parsed
            // file as symbol-loss on real (worker-pool) runs (3,000+
            // "symbol-loss" printed next to 168k stored symbols) while
            // small-fixture gates could not see the inflation.
            const fileResult = { filePath: msg.filePath, ...msg.result }
            results.push({ ...fileResult, success: true, timeout: false, error: undefined })
            pendingDbBatch.push(fileResult)

            if (pendingDbBatch.length >= 20) { // Flush smaller batches to avoid blocking event loop
              const batchToStore = pendingDbBatch
              pendingDbBatch = []
              dbPromises.push(flushDbBatch(batchToStore))
            }

            processed++
            onProgress(processed, files.length, msg.filePath)
          } else if (msg.type === "file_error") {
            process.stderr.write(`[BB-WORKER-ERR] ${msg.filePath}: ${msg.error?.substring(0, 200)}\n`)
            results.push({ filePath: msg.filePath, success: false, error: msg.error })
            pendingDbBatch.push({ filePath: msg.filePath, success: false, error: msg.error })
            processed++
            onProgress(processed, files.length, msg.filePath)
          } else if (msg.type === "batch_done") {
            const batch = pendingBatches.get(msg.batchId)
            if (batch) {
              clearTimeout(batch.timeout)
              pendingBatches.delete(msg.batchId)
            }
            // Same guard as engine_fail, same race: a worker that finished a
            // batch and died before the message was delivered must not be
            // pooled.
            if (!deadWorkers.has(worker) && worker.exitCode === null && !worker.killed) idleWorkers.push(worker)
            scheduleNext()
          }
        } catch (err) {
          log.error("Error handling worker message", { error: err, msg })
        }
      })

      worker.on("exit", (code, signal) => {
        try {
          clearStartupTimer(worker)
          // Record the exit FIRST. Every path that puts a worker back into the
          // idle pool checks this, so a message delivered after the exit is
          // ignored rather than resurrecting a corpse.
          deadWorkers.add(worker)
          workers.delete(worker)
          const idx = idleWorkers.indexOf(worker)
          if (idx !== -1) idleWorkers.splice(idx, 1)

          // A worker that dies before it ever signalled `ready` is a STARTUP
          // failure. Without this the restart cap could never be reached (see
          // readyWorkers): the counter only advanced from the startup watchdog,
          // which clearStartupTimer above has just disarmed for exactly this
          // worker, and from the warmup send. A runtime that crashes on boot
          // therefore forked replacements forever with nothing parsed and nothing
          // reported. Counted before the replacement decision below, so that
          // decision sees the failure it is deciding about.
          if (!readyWorkers.has(worker)) countStartupFailure(worker)
          readyWorkers.delete(worker)

          pendingBatches.forEach((batch, batchId) => {
            if (batch.worker === worker) {
              log.warn("Worker died unexpectedly during batch", { batchId, code, signal })
              handleWorkerTimeout(worker, batchId)
            }
          })

          if (workers.size < numWorkers && (fileQueue.length > 0 || pendingBatches.size > 0)) {
            // M21.W1 restart cap: if startup has failed more than a full pool's
            // worth of attempts, the worker runtime is broken — stop spawning
            // replacements and fail the remaining queue visibly instead of
            // looping forever with zero progress.
            if (startupFailures > MAX_STARTUP_FAILURES) {
              log.error("worker pool startup repeatedly failed — failing remaining files", {
                startupFailures,
                queued: fileQueue.length,
              })
              failRemainingAsStartup()
            } else {
              // Spawn replacement immediately — do NOT use setTimeout.
              // If the event loop is blocked by a DB transaction (flushDbBatch),
              // the timer never fires and the pool permanently stalls.
              createWorker(Date.now())
              scheduleNext()
            }
          } else {
            scheduleNext()
          }
        } catch (err) {
          log.error("Error in worker exit handler", { error: err })
          scheduleNext()
        }
      })

      // Same class of hazard as the dispatch path: this send can also hit a
      // channel that closed during startup. It is wrapped for the same reason —
      // an unhandled 'error' event here kills the process rather than the worker.
      try {
        worker.send({ type: "warmup", workerId })
      } catch (err: any) {
        log.warn("warmup send failed; treating the worker as dead", { workerId, error: String(err?.message ?? err) })
        deadWorkers.add(worker)
        countStartupFailure(worker)
        try { worker.kill("SIGKILL") } catch {}
        if (fileQueue.length > 0) scheduleNext()
      }
    }

    function scheduleNext() {
      if (fileQueue.length === 0 && pendingBatches.size === 0) {
        clearInterval(stallTimer)
        // The pool's own accounting, so a run can be read for what the watchdog
        // did rather than only for how long it took: kills are work lost, and
        // deferrals are kills that the stall detector prevented. Logged ONCE —
        // scheduleNext reaches this branch on every pass.
        if (!poolCompletionLogged) {
          poolCompletionLogged = true
          log.info("worker pool complete", {
            files: files.length,
            workers: numWorkers,
            workerKills,
            watchdogDeferrals,
            parentStalledMs: stalledTotalMs,
          })
        }
        workers.forEach((w) => w.kill())
        if (pendingDbBatch.length > 0) {
          dbPromises.push(flushDbBatch(pendingDbBatch))
          pendingDbBatch = []
        }
        Promise.all(dbPromises).then((storedStats) => {
          const finalStored: {
            symbols: number
            relationships: number
            imports: number
            failed?: boolean
            storeFailures?: number
            storeFailureFiles?: number
          } = {
            symbols: 0,
            relationships: 0,
            imports: 0,
            storeFailures: 0,
            storeFailureFiles: 0,
          }
          for (const s of storedStats) {
            // FIX: Handle failed batches - don't add negative values
            if (s.failed) {
              log.error("a batch failed to store, some files may be missing from DB", {
                symbols: s.symbols,
                relationships: s.relationships,
              })
              finalStored.storeFailures! += s.rolledBackBatches ?? 1
              finalStored.storeFailureFiles! += s.rolledBackFiles ?? 0
              continue
            }
            // Rolled-back batches inside an otherwise successful call: counted, not
            // swallowed. These files are absent from the index, and the run has to be
            // able to say so instead of reporting a clean "complete".
            finalStored.storeFailures! += s.rolledBackBatches ?? 0
            finalStored.storeFailureFiles! += s.rolledBackFiles ?? 0
            finalStored.symbols += s.symbols
            finalStored.relationships += s.relationships
            finalStored.imports += s.imports
          }
          ;(results as any)._dbStats = finalStored
          resolve(results)
        })
        return
      }

      while (idleWorkers.length > 0 && fileQueue.length > 0) {
        // M21.R3: stop dispatching new batches once aborted; queued files are
        // dropped (they were never parsed or stored, so resume re-discovers
        // them via the normal incremental path).
        if (aborted()) {
          for (const f of fileQueue.splice(0)) {
            results.push({ filePath: f, success: false, error: "cancelled by user" })
          }
          // M21.R3: if no batch is in flight either, no future worker message
          // will re-enter scheduleNext — the completion branch (which kills the
          // workers, flushes the DB, and resolves) would never run and the pool
          // would hang forever. Trigger it now.
          if (pendingBatches.size === 0) scheduleNext()
          break
        }
        const worker = idleWorkers.shift()!
        // A worker can die between being pooled and being dispatched. The splice
        // in the `exit` handler cannot help here: the worker is already out of
        // `idleWorkers`, so there is nothing left to remove and the send below
        // would raise EPIPE on a closed IPC channel — which, on a ChildProcess
        // with no 'error' listener, terminates the process.
        if (deadWorkers.has(worker) || worker.exitCode !== null || worker.killed) {
          log.warn("skipping a dead worker during dispatch", { batchId: ++batchCounter })
          deadWorkers.delete(worker)
          scheduleNext()
          return
        }
        const batchFiles = fileQueue.splice(0, batchSize)
        const batchId = ++batchCounter

        pendingBatches.set(batchId, {
          files: batchFiles,
          worker,
          timeout: setTimeout(() => handleWorkerTimeout(worker, batchId), timeoutMs),
          attempts: 1,
          deferrals: 0,
        })

        // RESOLVED 2026-10-02 (branch consolidation): a UNION.
        //   local  -- adds `projectIndexes` to the parse_batch payload, omitted
        //            entirely when no project index was built so every other
        //            language keeps a byte-identical message shape.
        //   remote -- wraps the send in try/catch and treats a late channel
        //            close as the worker death it is, requeueing the batch
        //            instead of throwing out of the scheduler.
        // Both are kept: the hardened send, carrying the new payload field.
        try {
          worker.send({
            type: "parse_batch",
            batchId,
            files: batchFiles,
            projectPath,
            ...(projectIndexes !== undefined ? { projectIndexes } : {}),
          })
        } catch (err: any) {
          // The send can still fail after the liveness checks -- the channel can
          // close between them. Treat it as the worker death it is: drop the
          // batch, requeue its files, and carry on.
          log.warn("send to worker failed; treating the worker as dead", { batchId, error: String(err?.message ?? err) })
          deadWorkers.add(worker)
          const batch = pendingBatches.get(batchId)
          pendingBatches.delete(batchId)
          if (batch) clearTimeout(batch.timeout)
          for (const f of batchFiles) {
            const retries = (fileRetries.get(f) || 0) + 1
            if (retries > MAX_FILE_RETRIES) {
              results.push({ filePath: f, success: false, error: "Max retries exceeded (send failed)" })
              processed++
            } else {
              fileRetries.set(f, retries)
              fileQueue.unshift(f)
            }
          }
          try { worker.kill("SIGKILL") } catch {}
          if (workers.size < numWorkers && fileQueue.length > 0) createWorker(Date.now())
          scheduleNext()
        }
      }
    }

    for (let i: any = 0; i < numWorkers; i++) {
      createWorker(i)
    }
  })
}

/**
 * Files the index actually covers right now (rows present in `brain_file`).
 *
 * `brain_index_status.indexed_files` used to be written with THIS RUN's parse count (0 on a no-op
 * --changed run), while `total_files` held the discovered corpus. The health completeness check
 * compares the two, so a no-op incremental run on a complete 218-file index recorded 0/218 and the
 * index verdict became `broken` ("218 discovered files were never written") — measured on
 * apollo-server, 2026-11-01, one second after a clean full index. Coverage is a property of the
 * INDEX, not of the run that happened to touch it; read it from the index.
 */
/**
 * DB-T10: THE STORE'S OWN COUNT, for the status row.
 *
 * `brain_index_status.total_symbols` / `total_relationships` were written from
 * `stats.symbolsExtracted` / `stats.relationshipsFound` — THIS RUN'S PARSE TALLY. A tally
 * answers "what did I extract", not "what does the store hold", and the two diverge
 * whenever a later phase deletes rows: `purgeDeletedFiles` (step 7 of
 * `runBoundedPostProcessing`) removes files that vanished or became ignored, and it
 * re-tallies nothing. The status row is then written by the final repersist from the
 * parse tally, so it certifies counts the store does not have.
 *
 * Measured on the live project: the status row is NEWER than the data it describes
 * (status 01:45:09, MAX(symbol.time_updated) 01:30:34) and still overstates it by
 * +15 files / +324 symbols / +10,193 relationships. Nine controlled fixtures — full,
 * `--changed`, `--post`, delete-then-reindex, ignore-then-reindex, repeated no-ops —
 * did NOT reproduce it, which is why this is fixed at the source of the divergence
 * rather than by chasing the one ordering that triggered it: counting the store cannot
 * drift from the store.
 */
async function countStoreTotals(
  projectId: ProjectID,
): Promise<{ files: number; symbols: number; relationships: number }> {
  const raw = await BrainDatabase.getRawInstance(projectId)
  const one = (sql: string) => Number((raw.prepare(sql).get(projectId) as any)?.c ?? 0)
  return {
    files: one("SELECT COUNT(*) c FROM brain_file WHERE project_id = ?"),
    symbols: one("SELECT COUNT(*) c FROM brain_symbol WHERE project_id = ?"),
    relationships: one("SELECT COUNT(*) c FROM brain_relationship WHERE project_id = ?"),
  }
}

async function countCoveredFiles(projectId: ProjectID): Promise<number> {
  const raw = await BrainDatabase.getRawInstance(projectId)
  return Number((raw.prepare("SELECT COUNT(*) c FROM brain_file WHERE project_id = ?").get(projectId) as any)?.c ?? 0)
}

// ============================================================================
// DATABASE STORAGE
// ============================================================================

const fileRelCounters = new Map<string, number>()

// ============================================================================
// BACKGROUND SEMANTIC EMBEDDING QUEUE (module-level, serialized)
// Embeddings must never block indexing, and they must never accumulate
// unbounded memory on huge corpora. All storeResults calls share one queue
// drained by a single background loop with a total-item cap; overflow batches
// are dropped with a warning (they can be re-embedded later via `bb index --force`).
// ============================================================================
interface BackgroundEmbedJob {
  projectId: ProjectID
  projectPath: string
  items: any[]
  /** false: provider-only pass; a failed batch keeps old rows instead of writing local fallback. */
  allowFallback?: boolean
  /** true: report a failed batch once at the pass level, not with two warns per batch. */
  quiet?: boolean
  /** Provider request timeout for this job; a repair batch of long documents can exceed the 30s default. */
  timeoutMs?: number
}
const backgroundEmbedJobs: BackgroundEmbedJob[] = []
let backgroundEmbedActive = false
/** Last provider failure seen by a provider-only (reconcile) batch; surfaced by the CLI. */
let lastBackgroundEmbedError: string | null = null
let backgroundEmbedQueuedItems = 0
let embeddingFlushWaiters: Array<() => void> = []

/**
 * How much background embedding work is still queued.
 *
 * The drainer keeps the event loop alive until its queue empties, so a command
 * that has already printed its index summary can sit silent for as long as the
 * provider takes — measured 2026-10-08: a 427 s index followed by ~10 minutes of
 * no output at all, which reads exactly like a hang (and bb's own closing line
 * invites reporting a perceived hang). Exported so a CLI can say what it is
 * waiting for instead of leaving the user to guess.
 */
export function pendingEmbeddingCount(): number {
  return backgroundEmbedQueuedItems
}

/**
 * Is ANY embedding work in flight — an active job, queued jobs, or queued items?
 *
 * `pendingEmbeddingCount()` counts ITEMS waiting in the module-level queue. While a job is being drained
 * it has been REMOVED from that queue and `backgroundEmbedActive` is true, so the count can be 0 while the
 * provider call and its DB writes are still running. Measured 2026-11-01: a fresh demo index printed
 * "0 embeddings" and "Embedding Coverage … no vectors" and then wrote 14 vectors — the CLI had asked
 * only the item counter. Callers that need DURABILITY (the CLI report, the in-run health verdict) must
 * ask this instead, and then await `flushBackgroundEmbeddings`.
 */
export function embeddingDrainPending(): boolean {
  return backgroundEmbedActive || backgroundEmbedJobs.length > 0 || backgroundEmbedQueuedItems > 0
}

export interface EmbeddingDrainProgress {
  /** Items accepted into this process's queue so far. */
  queued: number
  /** Items whose outcome is known (embedded, fallback, failed, invalid, dropped, skipped). */
  completed: number
  /** queued - completed, floored at 0. An active job can still have items in flight. */
  pending: number
  active: boolean
  embedded: number
  fallback: number
  failed: number
  invalid: number
  dropped: number
  rateLimited: boolean
  retryInMs: number
  retryAttempt: number
  retryDelayMs: number
}

/**
 * A live snapshot of the embedding drain for the CLI's wait line. The counters are
 * the queue's own; the retry window and attempt come from the engine's 429 state,
 * so a rate-limited provider is reported as retrying rather than as a slow indexer.
 */
export function embeddingDrainProgress(): EmbeddingDrainProgress {
  const metrics = backgroundEmbedMetrics
  const completed = metrics.embedded + metrics.fallback + metrics.failed + metrics.invalid + metrics.dropped + metrics.skipped
  const api = SemanticEngine.embeddingApiStatus()
  return {
    queued: metrics.queued,
    completed,
    pending: Math.max(0, metrics.queued - completed),
    active: backgroundEmbedActive,
    embedded: metrics.embedded,
    fallback: metrics.fallback,
    failed: metrics.failed,
    invalid: metrics.invalid,
    dropped: metrics.dropped,
    rateLimited: api.rateLimited,
    retryInMs: api.retryInMs,
    retryAttempt: api.attempt,
    retryDelayMs: api.delayMs,
  }
}
const EMBED_QUEUE_ITEM_CAP = Number(process.env.BB_EMBEDDING_QUEUE_LIMIT || 25000)

// M21.E2: production counters for the embedding queue lifecycle. These are
// exported so run summaries, `bb status`, and verifiers can report what the
// queue actually did (embedded vs dropped vs failed vs fallback) instead of
// claiming success for work that never happened.
// M21.E2 deep-audit: a provider call that never resolves (network hang,
// wedged server) must not permanently wedge the background drainer — the
// bounded flush only protects the CALLER's wait, not the drainer itself.
// Each chunk's embedMany call is raced against this bound; a timeout is a
// provider failure (routes to the TF-IDF fallback with honest accounting).
const EMBED_CALL_TIMEOUT_MS = Number(process.env.BB_EMBEDDING_CALL_TIMEOUT_MS || 60_000)
function withTimeout<T>(p: Promise<T> | T, ms: number, msg: string): Promise<T> {
  // Promise.resolve mirrors `await` semantics: a provider that returns a plain
  // value instead of a promise is treated as an immediately-resolved result.
  const q = Promise.resolve(p)
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(msg)), ms)
    q.then(
      (v) => { clearTimeout(t); resolve(v) },
      (e) => { clearTimeout(t); reject(e) },
    )
  })
}

/**
 * Which embedding models does this index actually hold?
 *
 * A mixed-model index is producible in a single run: when the provider dies
 * partway, earlier chunks were written under the API model and later ones under
 * the local fallback. Measured: 100 rows `mock-1536d`/1536 alongside 160 rows
 * `local-word-vectors-v3`/50 in one index.
 *
 * This is not prevented, because each vector is individually valid for its own
 * model — a per-vector check cannot detect a cross-vector inconsistency. It is
 * MEASURED and reported instead, because `bb_ask` reads the index under a single
 * model label: the other model's vectors stop being found, and without this
 * number nothing on screen says why results got worse.
 */
export async function surveyEmbeddingModels(
  projectId: ProjectID,
): Promise<Array<{ model: string; dimension: number; count: number }>> {
  try {
    const raw = await BrainDatabase.getRawInstance(projectId)
    return raw
      .prepare(
        `SELECT embedding_model AS model, vector_dimension AS dimension, COUNT(*) AS count
         FROM brain_semantic_embedding
         WHERE project_id = ?
         GROUP BY embedding_model, vector_dimension
         ORDER BY count DESC`,
      )
      .all(projectId) as Array<{ model: string; dimension: number; count: number }>
  } catch (e: any) {
    log.warn("could not survey embedding models", { error: e?.message })
    return []
  }
}

/**
 * Census the actual vectors, not the numbers that describe them.
 *
 * `brain_semantic_embedding.vector_dimension` is written as `vec.length`, so it
 * is self-describing and cannot detect a corrupt row. This walks the stored
 * vectors instead:
 *
 *   - observed length vs declared `vector_dimension` -> dimension mismatch
 *   - a vector that does not scan to finite numbers   -> malformed
 *
 * The malformed check is not theoretical: a non-finite component makes every
 * downstream cosine NaN, and the read path filters NaN — so such a row is
 * counted in `total` and in coverage while being unreachable by search.
 *
 * Bounded on purpose. A project with 500k vectors cannot afford to decode every
 * vector on every run, so above `MAX_INTEGRITY_SCAN_VECTORS` this reports what it
 * measured and sets `scanned`/`truncated` so a caller can say the census is partial
 * rather than implying full coverage. Dense rows are decoded from their float32
 * blob (cheap, no JSON parse); only legacy rows fall back to the JSON scanner.
 */
const MAX_INTEGRITY_SCAN_VECTORS = 50_000

export async function surveyEmbeddingIntegrity(projectId: ProjectID): Promise<{
  total: number
  models: Array<{ model: string; rows: number; dimensions: number[] }>
  mixed: boolean
  dimensionMismatches: number
  malformedVectors: number
  unusableEmbeddings: number
  scanned: number
  truncated: boolean
}> {
  const empty = {
    total: 0,
    models: [],
    mixed: false,
    dimensionMismatches: 0,
    malformedVectors: 0,
    unusableEmbeddings: 0,
    scanned: 0,
    truncated: false,
  }
  try {
    const raw = await BrainDatabase.getRawInstance(projectId)
    const total = Number(
      (raw
        .prepare("SELECT COUNT(*) c FROM brain_semantic_embedding WHERE project_id = ?")
        .get(projectId) as any)?.c ?? 0,
    )

    // Per-model row counts and declared dimensions, straight from SQL.
    const byModel = raw
      .prepare(
        `SELECT embedding_model AS model, COUNT(*) AS rows, vector_dimension AS declared
         FROM brain_semantic_embedding WHERE project_id = ?
         GROUP BY embedding_model, vector_dimension`,
      )
      .all(projectId) as Array<{ model: string; rows: number; declared: number }>

    const models = new Map<string, { model: string; rows: number; dimensions: number[] }>()
    for (const r of byModel) {
      const cur = models.get(r.model) ?? { model: r.model, rows: 0, dimensions: [] }
      cur.rows += r.rows
      models.set(r.model, cur)
    }

    // Now actually look at the vectors, within a bounded scan. Blob first: dense vectors are stored
    // ONCE as float32 since 2026-11-01 (the JSON column is empty for those rows). Legacy dense rows
    // still carry JSON with a NULL blob, so the JSON scanner remains the fallback — but a dense row is
    // never parsed as JSON when its blob is present and valid.
    const limit = Math.min(total, MAX_INTEGRITY_SCAN_VECTORS)
    const rows = raw
      .prepare(
        `SELECT embedding_model AS model, embedding_vector AS vec, embedding_blob AS blob, vector_dimension AS declared
         FROM brain_semantic_embedding WHERE project_id = ? LIMIT ?`,
      )
      .all(projectId, limit) as Array<{ model: string; vec: string | null; blob: unknown; declared: number | null }>

    const { decodeVectorBlob, scanJsonVectorInto } = await import("../brain/semantic/vector-binary")
    const scratchByDim = new Map<number, Float32Array>()
    let dimensionMismatches = 0
    let malformedVectors = 0
    let usableRows = 0

    for (const r of rows) {
      const declared = typeof r.declared === "number" ? r.declared : Number(r.declared)
      const dimUsable = Number.isInteger(declared) && declared > 0 && declared <= 8192
      let observed: number | null = null
      let ok = false
      if (dimUsable) {
        const fromBlob = decodeVectorBlob(r.blob, declared)
        if (fromBlob) {
          ok = true
          for (let i = 0; i < fromBlob.length; i++) {
            if (!Number.isFinite(fromBlob[i])) {
              ok = false
              break
            }
          }
          if (ok) observed = declared
        }
        if (!ok && typeof r.vec === "string" && r.vec.length > 0) {
          let scratch = scratchByDim.get(declared)
          if (!scratch) {
            scratch = new Float32Array(declared)
            scratchByDim.set(declared, scratch)
          }
          const n = scanJsonVectorInto(r.vec, scratch)
          if (n > 0) {
            // Record the OBSERVED length even when it disagrees with the declared dimension: the
            // dimension-mismatch census exists exactly for that disagreement (old code did this by
            // taking parsed.length; a corrupt 4-element row declared 1536 must be reported as a
            // mismatch, not silently folded into "malformed").
            observed = n
            ok = n === declared
            if (ok) {
              for (let i = 0; i < n; i++) {
                if (!Number.isFinite(scratch[i])) {
                  ok = false
                  break
                }
              }
            }
          }
        }
      }

      const entry = models.get(r.model)
      if (entry && observed !== null && !entry.dimensions.includes(observed)) {
        entry.dimensions.push(observed)
      }
      if (!ok) malformedVectors++
      if (observed !== null && dimUsable && observed !== declared) dimensionMismatches++
      if (ok) usableRows++
    }

    const modelList = [...models.values()]
      .map((m) => ({ model: m.model, rows: m.rows, dimensions: m.dimensions.sort((a, b) => a - b) }))
      .sort((a, b) => b.rows - a.rows)

    return {
      total,
      models: modelList,
      mixed: modelList.length > 1,
      dimensionMismatches,
      malformedVectors,
      // A row can be both (wrong length AND non-finite), so count the union:
      // "unusable" is a count of rows, not of findings. Same verdict the loop used above.
      unusableEmbeddings: rows.length - usableRows,
      scanned: rows.length,
      truncated: total > limit,
    }
  } catch (e: any) {
    log.warn("could not survey embedding integrity", { error: e?.message })
    return empty
  }
}

/**
 * The pool numbers this run adds to the persisted summary.
 *
 * `BrainDatabase.IndexPerformanceStats["runs"][number]` declares exactly five keys
 * (database.ts:284-290) and this is a sixth, so the object literal below was
 * rejected for a property the type did not know about. The key IS written to the
 * JSON column and IS read back by nothing — `dbFlushMs` duplicates `phases`, and
 * the other four are pool counters that `phases` omits.
 *
 * Declared here rather than cast at the call site, because a cast would only
 * silence the check; naming the shape states what is actually persisted. The
 * honest long-term fix is one of:
 *
 *   - add `poolTelemetry?: {...}` to `IndexPerformanceStats` in
 *     src/brain/database.ts (one line, keeps the data), or
 *   - drop the key, since nothing consumes it.
 *
 * Neither is this file's to decide — the first belongs to database.ts, the second
 * changes persisted output. Kept as-is, typed honestly, until then.
 */
type PersistedRun = BrainDatabase.IndexPerformanceStats["runs"][number] & {
  poolTelemetry?: {
    dbFlushMs: number
    retries: number
    workerCount: number
    workerStartupFailures: number
    poisonFiles: number
  }
}

/**
 * Render the integrity census through the indexer's logger.
 *
 * Shared by both summary paths (derived-pass and no-op incremental) and used
 * instead of two inline copies, so the logger and the CLI cannot drift into
 * reporting different things about the same index. Silent when healthy.
 */
function reportEmbeddingIntegrity(
  _log: { log: (s: string) => void },
  // `IndexStatsSummary["embeddingIntegrity"]`, NOT `ReturnType<typeof
  // surveyEmbeddingIntegrity>` — the parameter type was derived from the
  // PRODUCER, which always sets both fields, while the argument is often the
  // value READ BACK from `performanceStats`, where a run persisted before those
  // fields existed genuinely lacks them. The producer's return type therefore
  // promised something the read path cannot deliver.
  //
  // The body already knew: it tests `if (integ.truncated)` and prints
  // `integ.scanned ?? 0`. Those are not defensive noise — they are the code
  // this signature was written for, and the annotation was the part that was
  // wrong.
  integ: NonNullable<ParallelIndexingStats["summary"]>["embeddingIntegrity"],
): void {
  if (!integ || (integ.models.length <= 1 && integ.unusableEmbeddings === 0)) return
  if (integ.mixed) {
    _log.log(
      `  ⚠ index holds ${integ.models.length} embedding models — search compares only one, so the rest are ignored:`,
    )
    for (const m of integ.models) {
      _log.log(
        `      ${m.model}: ${m.rows.toLocaleString()} vectors (observed dims ${m.dimensions.join(", ")})`,
      )
    }
  }
  if (integ.unusableEmbeddings > 0) {
    _log.log(
      `  ⚠ ${integ.unusableEmbeddings} of ${integ.total.toLocaleString()} vectors are unusable ` +
        `(${integ.dimensionMismatches} dimension mismatch, ${integ.malformedVectors} malformed) — ` +
        `counted as coverage, unreachable by search`,
    )
    _log.log(`      fix: reindex with a single provider — bb index --force`)
  }
  if (integ.truncated) {
    _log.log(
      `      (integrity census sampled ${(integ.scanned ?? 0).toLocaleString()} of ${integ.total.toLocaleString()} vectors)`,
    )
  }
}

/**
 * Files whose declared dialect the bundled grammar cannot fully parse (`.less` and
 * `.sass` on the CSS grammar). Their parse warnings are DECLARED here instead of
 * being reported as the file having a syntax error — the analyzer is incomplete, not
 * the file. Read by the run summary so the number is visible.
 */
export const declaredDialectMetrics = { files: 0 }

/**
 * THE EMBEDDING TEXT POLICY (validation/ab/EMBEDDING-CURE.md, measured on the
 * reference store at `.cmp/ab/whead`, 420,675 symbols).
 *
 * WHAT WAS WRONG. The snippet sent to the embedding provider was
 * `source_text || name qualified_name docstring`, sliced to 4,000 chars — the
 * symbol's whole BODY. A 4,000-character body does not make a better retrieval
 * vector: it dilutes the identity signal that the name and the docstring already
 * carry, and 64% of those characters belonged to JSON/YAML/Markdown/SQL
 * lookup-table keys that `analysis-exclusions.ts` already declares have no
 * callers. Measured consequence on the reference store: 123,009 distinct texts
 * costing 13.68M tokens, for a cold bootstrap that could not finish in a day.
 *
 * WHAT REPLACES IT is identity-shaped text, chosen by language and symbol kind:
 *   · structural-key languages  -> the NAME only (a key is its own identity;
 *     its children are keys too, and the parent path adds nothing a search asks for)
 *   · data members              -> name + docstring (no body: a field body is an
 *     initializer expression, which is noise in a vector)
 *   · everything else (code)    -> name + docstring + first 300 chars of source
 *
 * MEASURED EFFECT (`.artifacts/embbench/coverage-variants.py`, reproduced in
 * validation/ab/embed-policy-verification.md): distinct texts 123,009 -> 76,719,
 * tokens 13.68M -> 2.67M, 5.1x cheaper — with a vector for EVERY symbol, because
 * this policy changes the TEXT, never the population.
 *
 * WHY `source_text`'s 300 chars come from the STORED body rather than the file:
 * `boundSourceText` already bounded that column to 4,000 chars on a token
 * boundary, it is the column `bb_search` content mode indexes, and reading it
 * needs no second file I/O on the indexing hot path.
 */
const EMBED_STRUCTURAL_KEY_LANGUAGES = new Set([
  "json", "yaml", "markdown", "sql", "graphql", "xml", "csv", "ini", "toml",
])

const EMBED_DATA_MEMBER_KINDS = new Set([
  "property", "constant", "variable", "enum_member", "field",
])

/** First N chars of the body used for code symbols. Measured, see above. */
const EMBED_CODE_SOURCE_CHARS = 300

/** Whitespace collapsing: runs of any whitespace become one space, then trim. */
function collapseEmbedWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim()
}

/**
 * Build the text whose vector represents ONE symbol.
 *
 * THE HARD CONSTRAINT: this function NEVER returns "". Every symbol keeps a
 * vector — the owner's requirement is that nothing goes unembedded, and a
 * skipped symbol is a search capability lost with no error to show for it. A
 * symbol always has a name, so the fallback chain
 * (collapsed name -> qualified name -> kind -> "symbol") always terminates in
 * text that carries SOMETHING identity-shaped. The old code had `if
 * (!snippet.trim()) continue` at the call site, which silently dropped such a
 * symbol; that guard is gone and this function's totality is what replaces it.
 *
 * Exported so the verification script measures THE SHIPPED FUNCTION rather than
 * a re-implementation of it — a re-implementation would prove only that the two
 * copies agree.
 */
export function buildEmbeddingText(row: {
  name?: string | null
  qualified_name?: string | null
  symbol_type?: string | null
  docstring?: string | null
  source_text?: string | null
  language?: string | null
}): string {
  const name = collapseEmbedWhitespace(row.name ?? "")
  const kind = (row.symbol_type ?? "").trim().toLowerCase()
  const language = (row.language ?? "").trim().toLowerCase()
  const docstring = collapseEmbedWhitespace(row.docstring ?? "")

  let text: string
  if (EMBED_STRUCTURAL_KEY_LANGUAGES.has(language)) {
    text = name
  } else if (EMBED_DATA_MEMBER_KINDS.has(kind)) {
    text = `${name} ${docstring}`
  } else {
    const body = collapseEmbedWhitespace((row.source_text ?? "").slice(0, EMBED_CODE_SOURCE_CHARS))
    text = `${name} ${docstring} ${body}`
  }
  text = collapseEmbedWhitespace(text)
  if (text) return text

  // Totality fallbacks, in order of identity strength. A symbol always has a
  // name (the store rejects an empty one), so in practice this is unreachable —
  // which is the point: the coverage invariant is a PROPERTY OF THIS FUNCTION,
  // not of the data happening to be well-formed.
  const qualified = collapseEmbedWhitespace(row.qualified_name ?? "")
  if (qualified) return qualified
  if (kind) return kind
  return "symbol"
}

export const backgroundEmbedMetrics = {
  // M40.A9: verifier-only observability for the background queue (read by
  // script/m21 gates). Product code consumes queue state via DB rows, not
  // this counter object. Keep exported; do not call from product paths.
  //
  // CORRECTION (launch-readiness): that "verifier-only" framing is why a run
  // could fail to embed every vector and still print "✓ indexed N files" —
  // these numbers were accumulated and read by nothing a user sees. They are
  // now copied onto the run summary (`summary.embedOutcome`) and printed by
  // the CLI, because an embedding outage that is invisible is indistinguishable
  // from an index that succeeded.
  /** Items accepted into the queue (cap-permitting). */
  queued: 0,
  /** Items dropped because the queue cap or batch limit was hit. */
  dropped: 0,
  /** Items embedded via the real provider. */
  embedded: 0,
  /** Items written via the TF-IDF fallback after a provider failure. */
  fallback: 0,
  /** Items whose provider attempt AND fallback both failed. */
  failed: 0,
  /** Vectors the provider RETURNED that were unusable and were discarded at the
   *  write boundary: empty, not an array, or containing a non-finite component.
   *  A distinct fault from `failed` (which is "nothing came back") because the
   *  cause and the fix differ — this one points at a malformed provider response
   *  or a corrupt upstream, not at connectivity. */
  invalid: 0,
  /** Items the provider REFUSED by content-safety screening (HTTP 422). The
   *  request is rejected as a unit even though the fault is one item, so the
   *  provider-only reconcile pass isolates the offending text and records it here
   *  instead of failing the batch (and with it the whole run). A distinct fault
   *  from `failed`: nothing is wrong with the connection or the key, and retrying
   *  the same text will be refused again — it is a permanent per-item skip. */
  rejected: 0,
  /** Jobs skipped entirely because the project/db was removed. */
  skipped: 0,
  /**
   * What the in-run embedding dedupe saved, for the last drained run.
   *
   * `savedProviderInputs` is the number of texts that were answered from the
   * run-scoped map instead of being sent to the provider — i.e. the dedupe win
   * measured in the provider's own unit. It is NOT a coverage number: every
   * symbol still received its own vector and its own row (the map is expanded
   * back to one vector per input before the caller ever sees it).
   *
   * Null until a run with dedupe activity has drained, so "no run yet" is never
   * reported as "zero saved".
   */
  runDedupe: null as null | {
    hits: number
    misses: number
    savedProviderInputs: number
    inBatchDeduped: number
    totalSaved: number
    entries: number
    usedBytes: number
    budgetBytes: number
    evictions: number
  },
}

/**
 * Await completion of all queued background embedding jobs, with a deadline.
 * Returns when the queue is fully drained and idle, OR when the timeout
 * expires (resolve="timeout") — a timed-out flush leaves embeddings PARTIAL,
 * which callers must report honestly rather than claiming durability.
 * Note: the queue is shared process-wide, so this waits for every project's
 * queued jobs, not just the caller's. Used by tests and tools that need
 * semantic vectors durable before reading them back (verify-embed,
 * verify-semantic).
 */
export interface EmbeddingReconcileStart {
  configuredModel: string
  storedModels: Array<{ model: string; dimension: number; count: number }>
  /** Symbols still missing a vector for the configured model (the work set). */
  symbols: number
  totalSymbols: number
}

/** Why a reconcile pass stopped before the end of its queue (ledger R13). */
export type EmbeddingStopReason = "provider-unavailable"

export interface EmbeddingReconcileResult {
  status: "unconfigured" | "no-index" | "in-sync" | "busy" | "reconciled"
  configuredModel: string | null
  storedModels: Array<{ model: string; dimension: number; count: number }>
  /** Symbols that needed the configured model at the start of this pass. */
  symbols: number
  totalSymbols: number
  /** Symbols converted to the configured model by this pass. */
  embedded: number
  /** Symbols still missing the configured model after this pass. */
  remaining: number
  failed: number
  /** True when the pass stopped because consecutive batches converted nothing. */
  stoppedEarly: boolean
  /** Why the pass stopped early, when it did (ledger R13). `provider-unavailable`
   *  means consecutive batches produced NEITHER a vector NOR a recorded refusal,
   *  which is the signature of an outage. A pass that only met content-safety
   *  refusals runs to completion and reports `stoppedEarly: false`, because a
   *  refusal is a settled per-item verdict rather than a transient failure. */
  stopReason?: EmbeddingStopReason | null
  /** Last provider error from a failed provider-only batch, for the CLI. */
  lastError: string | null
  /** Symbols the provider refused by content-safety screening (422). Permanent
   *  per-item verdicts, distinct from a transient outage; they remain in
   *  `remaining` because the configured model really has no vector for them. */
  rejected?: number
}

/**
 * Repair the VECTOR LAYER when the configured embedding model differs from what
 * the index stores. Embeddings are derived data, but an unchanged index parses no
 * files, so the normal incremental path never queues a symbol again — before this,
 * running `bb setup` with a new model and then `bb index` reported "nothing to
 * index" while every stored vector still came from the old model (measured on
 * bettercap: config changed, DB still local-word-vectors-v3, summary printed the
 * stale model).
 *
 * The pass is INCREMENTAL and PROVIDER-ONLY:
 *  · only symbols with no row for the configured model are sent to the provider;
 *    symbols already converted are never re-embedded on a later run;
 *  · the local fallback is disabled for these batches, so a rate-limited/failed
 *    provider keeps the symbol's existing vector instead of replacing a good
 *    4096-dimensional vector with a 50-dimensional one. A retry therefore
 *    continues from where the last pass stopped;
 *  · superseded model rows are deleted only for symbols that now hold the
 *    configured model;
 *  · the result reports stored coverage (`remaining`), not provider attempts.
 *
 * It does not re-parse. `bb index --force` remains the full parse rebuild.
 */
export async function reconcileEmbeddingModel(
  projectId: ProjectID,
  projectPath: string,
  opts: {
    onStart?: (info: EmbeddingReconcileStart) => void
    onProgress?: (progress: { done: number; total: number }) => void
  } = {},
): Promise<EmbeddingReconcileResult> {
  const empty: EmbeddingReconcileResult = {
    status: "unconfigured",
    configuredModel: null,
    storedModels: [],
    symbols: 0,
    totalSymbols: 0,
    embedded: 0,
    remaining: 0,
    failed: 0,
    stoppedEarly: false,
    lastError: null,
  }
  const { getEmbeddingConfig } = await import("../brain/semantic/openai-embed")
  const cfg = await getEmbeddingConfig().catch(() => null)
  if (!cfg) return empty
  empty.configuredModel = cfg.model
  lastBackgroundEmbedError = null

  const rawDb = await BrainDatabase.getRawInstance(projectId)
  const totalSymbols = Number(
    (rawDb.prepare("SELECT COUNT(*) AS c FROM brain_symbol WHERE project_id = ?").get(projectId) as any)?.c ?? 0,
  )
  const storedModels = rawDb
    .prepare(
      `SELECT embedding_model AS model, vector_dimension AS dimension, COUNT(*) AS count
         FROM brain_semantic_embedding WHERE project_id = ?
        GROUP BY embedding_model, vector_dimension ORDER BY count DESC`,
    )
    .all(projectId) as Array<{ model: string; dimension: number; count: number }>
  empty.totalSymbols = totalSymbols
  empty.storedModels = storedModels
  if (totalSymbols === 0) return { ...empty, status: "no-index", storedModels }

  const mismatched =
    storedModels.length === 0 ||
    storedModels.some((row) => row.model !== cfg.model) ||
    (cfg.dimension !== undefined && storedModels.some((row) => row.dimension !== cfg.dimension && row.model === cfg.model))

  // COVERAGE IS NOT MODEL IDENTITY (AB-1). The pass used to return `in-sync` as soon as every
  // STORED row carried the configured model, and never asked how many symbols had no row at all.
  // Measured on .corpus/lodash: 2,030 of 3,576 symbols held a vector and 1,546 held none, yet the
  // pass reported `in-sync` and re-running `bb index` could not repair it — so semantic search was
  // silently 57% covered with no way to recover short of `--force`.
  //
  // The two states are different questions and both must be answered: a WRONG MODEL invalidates
  // stored vectors, and a MISSING VECTOR is lost coverage. `mismatched` alone answered the first.
  // Counting the uncovered symbols here is what makes the second answerable, because the very next
  // statement is the "in-sync" fast path that would otherwise skip them.
  const uncoveredSymbols = Number(
    (rawDb
      .prepare(
        `SELECT COUNT(*) AS c FROM brain_symbol s
           LEFT JOIN brain_semantic_embedding e
             ON e.project_id = s.project_id AND e.entity_id = s.id AND e.embedding_model = ?
          WHERE s.project_id = ? AND e.entity_id IS NULL`,
      )
      .get(cfg.model, projectId) as any)?.c ?? 0,
  )
  empty.symbols = uncoveredSymbols
  if (!mismatched && uncoveredSymbols === 0) return { ...empty, status: "in-sync", storedModels }

  if (embeddingDrainPending()) return { ...empty, status: "busy", storedModels }

  // INCREMENTAL: symbols that already have a row for the configured model are
  // left alone; only the missing ones are sent. A rate-limited run that converted
  // 5,800 of 55,785 symbols makes the next run ask for 49,985, not 55,785.
  // `f.language` is selected because the embedding text policy is chosen BY
  // LANGUAGE for structural-key files (see buildEmbeddingText). Before this the
  // query read the symbol alone and every JSON/YAML/Markdown key was embedded
  // with its whole body, because the builder had no way to know it was a key.
  const rows = rawDb
    .prepare(
      `SELECT s.id, s.file_id, s.name, s.qualified_name, s.symbol_type, s.docstring, s.source_text,
              f.language AS language
         FROM brain_symbol s
         LEFT JOIN brain_file f ON f.id = s.file_id
         LEFT JOIN brain_semantic_embedding e
           ON e.project_id = s.project_id AND e.entity_id = s.id AND e.embedding_model = ?
        WHERE s.project_id = ? AND e.entity_id IS NULL`,
    )
    .all(cfg.model, projectId) as Array<{
      id: string
      file_id: string
      name: string
      qualified_name: string | null
      symbol_type: string
      docstring: string | null
      source_text: string | null
      language: string | null
    }>
  const items: any[] = []
  for (const row of rows) {
    // NO `continue` ON EMPTY TEXT. buildEmbeddingText is total, so every row
    // becomes an item and every symbol in the store keeps a vector. The old
    // `if (!snippet.trim()) continue` was the only path by which a symbol could
    // be silently left unembedded.
    const snippet = buildEmbeddingText(row)
    items.push({ symbolId: row.id, fileId: row.file_id, name: row.name, kind: row.symbol_type, snippet })
  }
  const symbols = items.length
  const cleanupSuperseded = (): void => {
    // Delete old-model rows only where the symbol now holds the configured model.
    // A failed symbol keeps its existing vector; coverage is never silently lost.
    try {
      rawDb
        .prepare(
          `DELETE FROM brain_semantic_embedding
            WHERE project_id = ? AND embedding_model != ?
              AND entity_id IN (
                SELECT entity_id FROM brain_semantic_embedding WHERE project_id = ? AND embedding_model = ?
              )`,
        )
        .run(projectId, cfg.model, projectId, cfg.model)
    } catch {}
  }
  const countRemaining = (): number => {
    try {
      return Number(
        (rawDb
          .prepare(
            `SELECT COUNT(*) AS c FROM brain_symbol s
               LEFT JOIN brain_semantic_embedding e
                 ON e.project_id = s.project_id AND e.entity_id = s.id AND e.embedding_model = ?
              WHERE s.project_id = ? AND e.entity_id IS NULL`,
          )
          .get(cfg.model, projectId) as any)?.c ?? 0,
      )
    } catch {
      return symbols
    }
  }
  if (symbols === 0) {
    cleanupSuperseded()
    return { ...empty, status: "in-sync", storedModels }
  }

  opts.onStart?.({ configuredModel: cfg.model, storedModels, symbols, totalSymbols })
  const batchSize = 250
  let stalledBatches = 0
  let stoppedEarly = false
  let lastStopReason: EmbeddingStopReason | null = null
  for (let start = 0; start < items.length; start += batchSize) {
    const before = { ...backgroundEmbedMetrics }
    queueBackgroundEmbeddings(projectId, projectPath, items.slice(start, start + batchSize), {
      allowFallback: false,
      quiet: true,
      // A batch of long source snippets can legitimately take longer than the
      // 30s default; the repair is not interactive, so allow two minutes.
      timeoutMs: 120_000,
    })
    // Drain each batch before enqueueing the next: this bounds memory, keeps the
    // queue cap from dropping a large reconcile, and lets a rate-limited run stop
    // with a truthful remaining count instead of piling up fallback writes.
    await flushBackgroundEmbeddings()
    // ── A FULLY-REFUSED BATCH IS PROGRESS, NOT A STALL (ledger R13) ──
    //
    // This counter used to read `embedded` alone, so a batch in which the provider
    // refused EVERY item by content safety scored zero converted and counted as a
    // stall. Two such batches aborted the whole reconcile. That is correct for a
    // provider that is DOWN — nothing will ever convert — and wrong for permanent
    // per-item verdicts, because those items are done being asked about; the cursor
    // must advance past them or the pass can never reach the items behind them.
    //
    // Measured on this repository's own index: the missing 39,671 symbols are ordered
    // by rowid and the FIRST 588 of them are a refused cluster (probe: 40/40 at the
    // head refused, 0/40 at each of three later regions). The pass therefore spent both
    // stall budget on the head and stopped, leaving 39,083 perfectly embeddable symbols
    // untouched behind it — and because a refusal is never recorded, every subsequent
    // run restarted at the same head and gave up in the same place. The reported
    // "stopped early after repeated provider failures" was also wrong: the provider was
    // healthy (HTTP 200 elsewhere the entire time, 0 OOM, 0 429), it was refusing
    // specific inputs.
    //
    // So: advance on ANY durable outcome — an embedded vector OR a recorded refusal —
    // and reserve `stalled` for a batch that produced neither, which is the signature of
    // a provider outage. Refusals stay visible: they are counted, reported, and left in
    // `remaining` (the configured model genuinely has no vector for them), but they no
    // longer hide the 98.5% of the queue that can still be converted.
    const convertedThisBatch = backgroundEmbedMetrics.embedded - before.embedded
    const refusedThisBatch = backgroundEmbedMetrics.rejected - before.rejected
    const advancedThisBatch = convertedThisBatch + refusedThisBatch
    stalledBatches = advancedThisBatch === 0 ? stalledBatches + 1 : 0
    opts.onProgress?.({ done: Math.min(start + batchSize, symbols), total: symbols })
    if (stalledBatches >= 2) {
      stoppedEarly = true
      lastStopReason = "provider-unavailable"
      break
    }
  }
  cleanupSuperseded()
  const remaining = countRemaining()
  return {
    status: "reconciled",
    configuredModel: cfg.model,
    storedModels,
    symbols,
    totalSymbols,
    embedded: Math.max(0, symbols - remaining),
    remaining,
    failed: remaining,
    // Symbols the provider REFUSED by content safety (HTTP 422). They stay in
    // `remaining` — the configured model genuinely has no vector for them — but a
    // permanent per-item refusal is a different fact from "the provider is down",
    // and a reader needs to know which one is blocking the backfill. Without this
    // the report said only "pending", which is why the owner read it as "reports
    // pending but does not skip rejected inputs".
    rejected: backgroundEmbedMetrics.rejected,
    stoppedEarly,
    stopReason: lastStopReason,
    lastError: lastBackgroundEmbedError,
  }
}

export async function flushBackgroundEmbeddings(
  opts: { timeoutMs?: number; pollMs?: number; onProgress?: (progress: EmbeddingDrainProgress) => void } = {},
): Promise<{ resolved: "drained" | "timeout"; pendingItems: number }> {
  // M40.A9: no production caller BY DESIGN — the background queue drains
  // itself on its own loop; this is the deterministic-drain seam for
  // verifier/e2e harnesses (script/m18, script/m21) that must await
  // embedding durability. Keep exported; do not call from product paths.
  //
  // The optional progress poller exists for the CLI: waiting minutes for vectors
  // with no output reads as a hang, and a provider 429 window must be named as a
  // rate limit (with its retry countdown) rather than as a slow indexer.
  const deadline = opts.timeoutMs && opts.timeoutMs > 0 ? Date.now() + opts.timeoutMs : undefined
  let timer: ReturnType<typeof setInterval> | null = null
  if (opts.onProgress) {
    const emit = (): void => {
      try {
        opts.onProgress!(embeddingDrainProgress())
      } catch {}
    }
    emit()
    timer = setInterval(emit, Math.max(50, opts.pollMs ?? 500))
    ;(timer as any).unref?.()
  }
  try {
    while (backgroundEmbedActive || backgroundEmbedJobs.length > 0) {
      if (deadline !== undefined && Date.now() >= deadline) {
        return { resolved: "timeout", pendingItems: backgroundEmbedQueuedItems }
      }
      const wait = deadline !== undefined
        ? new Promise<void>((resolve) => {
            const t = setTimeout(() => resolve(), Math.max(1, deadline - Date.now()))
            embeddingFlushWaiters.push(() => { clearTimeout(t); resolve() })
          })
        : new Promise<void>((resolve) => embeddingFlushWaiters.push(resolve))
      await wait
    }
    return { resolved: "drained", pendingItems: 0 }
  } finally {
    if (timer) clearInterval(timer)
  }
}

function queueBackgroundEmbeddings(
  projectId: ProjectID,
  projectPath: string,
  items: any[],
  opts: { allowFallback?: boolean; quiet?: boolean; timeoutMs?: number } = {},
) {
  // ══ IN-RUN EMBEDDING DEDUPE — RUN LIFECYCLE ═════════════════════════════════
  //
  // Everything queued here between the moment the queue goes idle and the moment
  // the drainer goes idle again is ONE embedding run, which is the unit the
  // dedupe map lives for. Opening the run on the idle→busy transition (rather
  // than per call) means a single `bb index` that queues hundreds of batches gets
  // one map for the whole corpus — which is where the win is: measured on the
  // reference store, 75.7% of symbols repeat text that appeared EARLIER IN THE
  // SAME RUN, and most of those repeats are far apart in the queue.
  //
  // Opening it here rather than in the drainer is deliberate: the drainer can be
  // re-entered by `setImmediate` from its own finally block, and a run boundary
  // that resets mid-drain would silently throw away the map exactly when it is
  // fullest.
  if (!backgroundEmbedActive && backgroundEmbedQueuedItems === 0) SemanticEngine.beginEmbeddingRun()
  const embedBatchLimit = Number(process.env.BB_EMBEDDING_BATCH_LIMIT || 50000)
  if (items.length >= embedBatchLimit) {
    log.debug("skipping embeddings for oversized batch", { count: items.length, limit: embedBatchLimit })
    return
  }
  if (backgroundEmbedQueuedItems + items.length > EMBED_QUEUE_ITEM_CAP) {
    // Debug level: a saturated queue drops batches on huge corpora and this
    // would otherwise spam warns (hundreds per full index). The behavior is
    // documented in EMBEDDINGS.md; vectors are recoverable via `bb index --force`.
    log.debug("embedding queue at capacity — batch dropped (re-embed later with bb index --force)", {
      queued: backgroundEmbedQueuedItems,
      dropped: items.length,
      cap: EMBED_QUEUE_ITEM_CAP,
    })
    backgroundEmbedMetrics.dropped += items.length
    return
  }
  backgroundEmbedQueuedItems += items.length
  backgroundEmbedMetrics.queued += items.length
  // Keep project identity, not a live SQLite handle. A caller may close or
  // remove a project while this non-blocking queue is draining.
  backgroundEmbedJobs.push({ projectId, projectPath, items, allowFallback: opts.allowFallback, quiet: opts.quiet, timeoutMs: opts.timeoutMs })
  if (!backgroundEmbedActive) {
    backgroundEmbedActive = true
    setImmediate(() => {
      drainBackgroundEmbeddings().catch((e: any) =>
        log.warn("background embedding drainer failed", { error: e?.message }),
      )
    })
  }
}

async function drainBackgroundEmbeddings() {
  try {
    while (backgroundEmbedJobs.length > 0) {
      const job = backgroundEmbedJobs.shift()!
      backgroundEmbedQueuedItems -= job.items.length
      // M21.E2 deep-audit: `accounted` tracks how many items of THIS job have
      // already exited through a metric (embedded/failed). Every terminal path
      // below counts only the UNACCOUNTED remainder, so the conservation
      // invariant (queued == embedded + dropped + failed + fallback + skipped)
      // holds even when a job is interrupted mid-way (provider throw after
      // partial embedding, project removal between chunks).
      let accounted = 0
      try {
        const { existsSync } = await import("node:fs")
        const dbPath = BrainDatabase.getDbPath(job.projectId)
        // A removed project must not be recreated by the background worker.
        // This is the lifecycle boundary that prevents stale writes after
        // temporary-project cleanup or an explicit project deletion.
        if (!existsSync(job.projectPath) || !existsSync(dbPath)) {
          log.debug("dropping embeddings for removed project", { projectId: job.projectId })
          backgroundEmbedMetrics.skipped += job.items.length
          accounted = job.items.length
          continue
        }

        const { SemanticEngine } = await import("../brain/semantic/engine")
        const { Instance } = await import("../project/instance")
        const { createHash } = await import("crypto")
        let rawDb = await BrainDatabase.getRawInstance(job.projectId)
        // M50.A2 (#764): dense vectors are written as JSON (source of truth)
        // AND as a little-endian float32 blob (read accelerator).
        let insertEmbed = rawDb.prepare(`
          INSERT OR REPLACE INTO brain_semantic_embedding
          (id, project_id, entity_id, entity_type, embedding_model, embedding_vector, embedding_blob, vector_dimension, content_hash, semantic_context, similarity_threshold, last_updated, time_created, time_updated)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)

        const maxBatch = 100
        for (let j = 0; j < job.items.length; j += maxBatch) {
          const chunk: any[] = job.items.slice(j, j + maxBatch)
          const docs = chunk.map((i: any) => i.snippet)
          /** Indexes (within `chunk`) the provider refused by content safety. */
          let chunkRejectedIndexes: number[] = []
          let chunkRejected = 0

          const embeddings: any = await Instance.provide({
            directory: job.projectPath,
            fn: () => withTimeout(
              // The project id matters for the LOCAL model: it selects the
              // project's vocabulary, so the identifiers inside a snippet
              // contribute the same words a query naming that symbol will.
              // Word vectors are position-independent, so both sides sharing a
              // vocabulary is a pure coverage increase rather than a change of
              // vector space — see local-embed.ts `wordVector`.
              (async () => {
                const opts = job.timeoutMs ? { timeoutMs: job.timeoutMs } : {}
                if (job.allowFallback !== false) {
                  return SemanticEngine.embedMany(docs, job.projectId, opts)
                }
                // Provider-only pass (the reconcile/backfill). Try the NORMAL path
                // first so every behaviour it already has — the rate-limit circuit
                // breaker, the retry policy, the in-sync fast path — is unchanged.
                // Only a 422 (content safety) is handled differently: it rejects the
                // whole REQUEST although the fault is one input, and because that
                // input sits in every retry of the batch the run used to make no
                // progress ("stopped with 44,250 still pending"). On a 422 the
                // tolerant path bisects, isolates the refused text(s) and returns
                // the rest.
                try {
                  return await SemanticEngine.embedMany(docs, job.projectId, { ...opts, allowLocalFallback: false })
                } catch (providerError: any) {
                  if (providerError?.status !== 422) throw providerError
                  const tolerant = await SemanticEngine.embedManyTolerant(docs, job.projectId, opts)
                  chunkRejectedIndexes = tolerant.rejectedIndexes
                  return tolerant.vectors
                }
              })(),
              EMBED_CALL_TIMEOUT_MS,
              `embedding provider call exceeded ${EMBED_CALL_TIMEOUT_MS}ms bound`,
            ),
          })
          // M21.E2: an empty result is a provider failure, not a success.
          // SemanticEngine.embedMany returns [] once both the API and the
          // local model are unavailable; an empty array is truthy, so the old
          // truthiness guard on the result never fired and every item in the
          // batch was silently dropped — no TF-IDF fallback, no accounting.
          // Throwing routes the batch into the fallback path below, where it
          // gets tfidf-v1 vectors and honest `fallback`/`failed` counters.
          if (!embeddings || embeddings.length === 0) {
            // Every input in this chunk was refused by content safety: that is a
            // per-item verdict, already recorded, not a provider outage. Throwing
            // here would route permanent refusals into the transient-failure path
            // and stall the reconcile pass forever.
            if (chunkRejectedIndexes.length > 0 && chunkRejectedIndexes.length === chunk.length) {
              backgroundEmbedMetrics.rejected += chunkRejectedIndexes.length
              accounted = job.items.length
              continue
            }
            throw new Error("embedding provider returned no vectors")
          }

          const modelLabel = SemanticEngine.getLastEmbeddingModel()
          // Reopen after provider latency if a caller closed the project DB.
          // Never use a handle captured by storeResults.
          if (!existsSync(job.projectPath) || !existsSync(dbPath)) {
            log.debug("dropping embeddings after project removal", { projectId: job.projectId })
            backgroundEmbedMetrics.skipped += job.items.length - accounted
            accounted = job.items.length
            break
          }
          rawDb = await BrainDatabase.getRawInstance(job.projectId)
          insertEmbed = rawDb.prepare(`
            INSERT OR REPLACE INTO brain_semantic_embedding
            (id, project_id, entity_id, entity_type, embedding_model, embedding_vector, embedding_blob, vector_dimension, content_hash, semantic_context, similarity_threshold, last_updated, time_created, time_updated)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          let missingInChunk = 0
          // Vectors that ARRIVED but are unusable (empty, non-array, or holding
          // a non-finite component). Counted separately from `missing` so a
          // malformed-provider response is distinguishable from a short result —
          // they have different causes and different fixes.
          let invalidInChunk = 0
          const txEmbed = rawDb.transaction((rows: any) => {
            for (let k = 0; k < rows.length; k++) {
              const item = chunk[k]
              const vec = embeddings[k]
              if (chunkRejectedIndexes.length > 0 && chunkRejectedIndexes.includes(k)) {
                chunkRejected++
                continue
              }
              // M21.E2: a missing vector inside a non-empty result is a
              // partial provider failure — accounted as `failed`, never
              // silently skipped. Counts are applied AFTER the transaction
              // commits so a rolled-back batch is never counted as embedded.
              if (!vec) { missingInChunk++; continue }
              // Validate the vector before it becomes a stored claim.
              //
              // `vector_dimension` is written as `vec.length`, so a malformed
              // vector records a dimension that describes itself — the row then
              // looks internally consistent while the bytes are wrong. Nothing
              // downstream re-derives the true length, and the read path admits
              // a blob only at the exact byte length, so a bad vector surfaces
              // much later as a silently missing row rather than at the write.
              //
              // Co-agent 2 measured the cause: when the provider dies mid-run
              // some chunks are written under the API model and some under
              // `local-word-vectors-v3`, so ONE index can hold vectors of
              // different dimensions and different vector spaces. Per-vector
              // validation cannot prevent that (each vector is valid for its own
              // model); it prevents the corrupt-vector case, which it can.
              if (!Array.isArray(vec) || vec.length === 0) {
                invalidInChunk++
                continue
              }
              // A non-finite component makes every downstream cosine NaN, which
              // the read path filters — so the vector silently disappears from
              // results while the row claims a dimension.
              let hasNonFinite = false
              for (let j = 0; j < vec.length; j++) {
                if (typeof vec[j] !== "number" || !Number.isFinite(vec[j])) {
                  hasNonFinite = true
                  break
                }
              }
              if (hasNonFinite) {
                invalidInChunk++
                continue
              }
              const contentHash = createHash("sha256").update(item.snippet).digest("hex")
              insertEmbed.run(
                `${item.symbolId}:embed`,
                job.projectId,
                item.symbolId,
                item.kind || "symbol",
                modelLabel,
                // Dense vectors are stored ONCE, as float32 in embedding_blob; the JSON column is
                // empty for these rows. Writing both was measured at 28.9 MB of JSON digits beside
                // 9.15 MB of float32 on an 84.5 MB index (34% of the whole database duplicated).
                // Sparse token lists (tfidf) still use the JSON column — see vector-binary.ts.
                "",
                encodeVectorBlob(vec),
                vec.length,
                contentHash,
                JSON.stringify({ name: item.name, kind: item.kind }),
                0.7,
                Date.now(),
                Date.now(),
                Date.now(),
              )
            }
          })
          try {
            txEmbed(chunk)
            // `embedded` must count only vectors actually stored. Skipping
            // invalidInChunk here would report a corrupt vector as a success,
            // and the index would claim coverage it does not have.
            backgroundEmbedMetrics.embedded += chunk.length - missingInChunk - invalidInChunk - chunkRejected
            backgroundEmbedMetrics.failed += missingInChunk + invalidInChunk
            // Content-safety refusals are permanent per-item verdicts, counted on
            // their own so an operator can tell "the provider refused 3 snippets"
            // from "the provider is down" (failed) or "the response was malformed"
            // (invalid) — three different causes with three different responses.
            backgroundEmbedMetrics.rejected += chunkRejected
            if (invalidInChunk > 0) {
              backgroundEmbedMetrics.invalid += invalidInChunk
              log.warn("discarded malformed embedding vectors", {
                projectId: job.projectId,
                count: invalidInChunk,
                model: modelLabel,
              })
            }
            accounted += chunk.length
          } catch (txErr: any) {
            // Transaction rolled back: nothing durable was written for this
            // chunk. Count the whole chunk as failed (honest) and let the
            // outer catch fall back for the UNACCOUNTED remainder only.
            backgroundEmbedMetrics.failed += chunk.length
            accounted += chunk.length
            throw txErr
          }
        }
        log.debug("background embedding pass completed", { embedded: accounted })
      } catch (e: any) {
        if (!job.quiet) log.warn("background semantic embedding failed", { error: e?.message })
        if (job.allowFallback === false) {
          // Provider-only pass (embedding reconcile): keep whatever vector the
          // symbol already had. Writing a local fallback would replace an existing
          // 4096-dimensional vector with a 50-dimensional one and still leave the
          // symbol without the configured model. The reconcile pass reports the
          // stall itself; per-batch warnings here would be hundreds of lines.
          backgroundEmbedMetrics.failed += job.items.length - accounted
          accounted = job.items.length
          lastBackgroundEmbedError = SemanticEngine.lastEmbeddingError() || e?.message || String(e)
          if (!job.quiet) {
            log.warn("embedding provider required; keeping existing vectors for this batch", {
              error: e?.message,
              items: job.items.length,
            })
          }
          continue
        }
        // NO LOCAL FALLBACK IS WRITTEN (owner decision; ledger SEM-16).
        //
        // This block used to write `tfidf-v1` rows — sparse token lists derived from the
        // snippet's own identifiers — for every symbol the provider failed to embed. It was
        // added as "the index's ability to record a symbol lexically", but nothing reads it:
        // `semantic-search.ts` lists `tfidf-v1` in `NON_DENSE_MODELS` and the ONLY thing it
        // does with a non-dense model is route to `keywordFallback`, which queries the FTS
        // index — not these rows. So the write produced 20,135 unreadable rows on this store
        // (against 10,373 real dense vectors) and made every coverage number a lie, because
        // a row that exists and cannot answer still counts as coverage.
        //
        // The owner removed local embeddings for a reason. A silent pseudo-embedding that is
        // neither "the user's own key" nor "no embeddings" is exactly the third state that
        // decision eliminated, so it is gone. A provider failure is now recorded as a failure
        // — honestly — and the keyword path answers, which is a supported mode.
        backgroundEmbedMetrics.failed += job.items.length - accounted
        accounted = job.items.length
      }
      // Yield to the event loop between jobs so the indexer is never starved.
      await new Promise((r) => setTimeout(r, 0))
    }
  } finally {
    backgroundEmbedActive = false
    // The run is over: drop the dedupe map so a long-lived process (the MCP
    // server, a watch loop) does not keep the last corpus's vectors resident.
    // Nothing is lost — the map only ever saves REPEAT provider calls, and rows
    // for this run are already durable. The per-run counters are snapshotted into
    // `backgroundEmbedMetrics.runDedupe` below so the summary can still report
    // what this run saved after the map is gone.
    const runCache = SemanticEngine.embeddingRunCacheStats()
    if (runCache.hits + runCache.misses > 0) {
      backgroundEmbedMetrics.runDedupe = {
        hits: runCache.hits,
        misses: runCache.misses,
        savedProviderInputs: runCache.savedProviderInputs,
        inBatchDeduped: runCache.inBatchDeduped,
        totalSaved: runCache.totalSaved,
        entries: runCache.entries,
        usedBytes: runCache.usedBytes,
        budgetBytes: runCache.budgetBytes,
        evictions: runCache.evictions,
      }
    }
    // NOTE: the MAP is intentionally not released here — see
    // SemanticEngine.beginEmbeddingRun(). It is space-guarded and byte-bounded, and
    // keeping it lets a repair pass that queues→flushes per batch keep hitting it.
    SemanticEngine.endEmbeddingRun()
    // Race guard: a job queued while the loop was finishing.
    if (backgroundEmbedJobs.length > 0) {
      backgroundEmbedActive = true
      setImmediate(() => {
        drainBackgroundEmbeddings().catch((e: any) =>
          log.warn("background embedding drainer failed", { error: e?.message }),
        )
      })
    }
    // Wake flushBackgroundEmbeddings awaiters; they re-check the idle
    // condition in a loop, so a re-activated drainer is still awaited.
    const waiters = embeddingFlushWaiters
    embeddingFlushWaiters = []
    for (const w of waiters) w()
  }
}

// ── HOISTED FOR THE ID-CARRYING JOIN (r-lane, 2026-10-12) ─────────────────────────────────────────
// These two were inline inside `storeResults`. They are MUTATION-FREE — every use is a read
// (`CONTAINER_TYPES_LOOKUP.has`, `CONTAINER_PRIORITY[…]`) — so hoisting them is a pure move and the
// store's counts cannot change. They are hoisted because the companion pass needs the SAME span index
// the store builds: "one computation, one answer" means one implementation with two callers, not two
// implementations that agree. Hoisting the MUTABLE state is a different matter and is NOT done here
// (see the denylist note at the span-index construction).
const CONTAINER_TYPES_LOOKUP = new Set([
  "class", "interface", "struct", "trait", "enum", "object", "actor",
  "module", "namespace", "package", "impl", "type",
])

/** Container kinds sort first (class, interface, …) so FK references from methods to their containers
 *  resolve. Read-only, hoisted with the set above. */
const CONTAINER_PRIORITY: Record<string, number> = {
  class: 0, interface: 0, struct: 0, trait: 0, enum: 0, object: 0,
  module: 0, namespace: 0, package: 0, impl: 0, type: 0,
  method: 1, function: 1, constructor: 1, field: 2, property: 2,
  variable: 2,
}

/** The span index the store builds over a file's STOREABLE symbols. `start`/`end` are 1-based lines.
 *  Hoisted so the companion pass can build the SAME index the store builds — one implementation, two
 *  callers. The array is sorted by `start` ascending; the scans below rely on that. */
export type StoreableSpan = { id: string; name: string; start: number; end: number; kind: string }

/** The innermost storeable span whose extent covers `line`. A BACKWARD SCAN, not a predicate: the pass
 *  re-parses the same file, gets the same symbols, and FINDS the same span. */
export function enclosingSpanId(spans: StoreableSpan[], line: number | null): string | null {
  if (!line || line < 1) return null
  for (let i = spans.length - 1; i >= 0; i--) {
    const sp = spans[i]
    if (sp.start > line) continue
    if (sp.end >= line) return sp.id
  }
  return null
}

/** The innermost STOREABLE span carrying this NAME whose extent covers `line`. Same-name candidates are
 *  FIRST-WINS in the in-memory lookups, so the containment rule replaces them with the innermost. */
export function enclosingSpanIdByName(spans: StoreableSpan[], name: string, line: number | null): string | null {
  if (!name || !line || line < 1) return null
  for (let i = spans.length - 1; i >= 0; i--) {
    const sp = spans[i]
    if (sp.name !== name) continue
    if (sp.start > line) continue
    if (sp.end >= line) return sp.id
  }
  return null
}

/** The nearest enclosing span that is NOT a container and is not the span itself. */
export function enclosingNonContainerId(
  spans: StoreableSpan[],
  start: number,
  end: number,
  selfId: string,
): string | null {
  if (start < 1) return null
  for (let i = spans.length - 1; i >= 0; i--) {
    const sp = spans[i]
    if (sp.id === selfId) continue
    if (sp.start >= start) continue
    if (sp.end < end) continue
    if (CONTAINER_TYPES_LOOKUP.has(sp.kind)) continue
    return sp.id
  }
  return null
}

/** Build the span index for one file's symbols. INCLUDES THE SORT: a caller that skips it changes every
 *  scan result, and the sort is part of the construction rather than an optimisation.
 *  `isStoreable` IS A PARAMETER ON PURPOSE — see the denylist note at the call site: the name filter is
 *  per-call mutable state and must not be read from module scope. */
export function buildStoreableSpans(
  symbols: any[],
  fileId: string,
  isStoreable: (nm: string | undefined, startLine: number) => boolean,
  idForSymbol?: (symbol: any) => string,
): StoreableSpan[] {
  const out: StoreableSpan[] = []
  for (const s of symbols ?? []) {
    const sStart = s.startLine ?? s.range?.startLine ?? 0
    const sEnd = s.endLine ?? s.range?.endLine ?? sStart
    if (sStart < 1) continue
    if (!isStoreable(s.name, sStart)) continue
    out.push({
      id: idForSymbol ? idForSymbol(s) : `${fileId}:${s.name}:${sStart}`,
      name: String(s.name || ""),
      start: sStart,
      end: Math.max(sEnd, sStart),
      kind: String(s.type || s.kind || "unknown"),
    })
  }
  out.sort((a, b) => a.start - b.start)
  return out
}


/** The JS-family languages whose scope names are noise, shared by the factory below and by every
 *  caller that needs the same judgement. A pure constant — hoisting it cannot change behaviour. */
const JS_FAMILY = new Set(["javascript", "typescript", "tsx", "vue", "svelte"])

/**
 * THE ONE DEFINITION OF "IS THIS NAME STOREABLE" (r-lane, 2026-10-12).
 *
 * IT BUILDS ITS OWN DENYLIST ON EVERY CALL, AND THAT IS THE WHOLE POINT. The denylist was per-call before
 * this factory existed and it MUST STAY per-call: it is extended conditionally on whether the result came
 * from the REGEX FALLBACK path and on the FILE'S LANGUAGE. Hoisting the SET to module scope — which is the
 * obvious move and the one this lane nearly made — would make those extensions PERSIST FOR EVERY SUBSEQUENT
 * FILE IN THE PROCESS:
 *
 *   * one fallback-parsed file would make `true`/`false`/`None`/`unknown` … unstoreable everywhere after it;
 *   * ONE JAVASCRIPT FILE WOULD MAKE `module`, `default`, `exports`, `window` AND `document` UNSTOREABLE IN
 *     EVERY SUBSEQUENT FILE OF EVERY OTHER LANGUAGE — and `module` and `default` are ordinary identifiers in
 *     python, ruby, java and c#.
 *
 * The victim is a different file from the cause, and WHICH file is the victim depends on the walk order, so
 * the same repository indexed twice could produce different symbols. There is no module-level set here for
 * that to persist in — the leak is impossible by construction rather than avoided by care.
 *
 * AND IT IS THE SINGLE IMPLEMENTATION: `storeResults` calls it and the companion pass calls it. One
 * implementation, two callers — not two copies that are free to drift apart silently.
 */
export function makeStoreableName(
  isFallbackResult: boolean,
  fileLang: string | undefined,
): { denylist: Set<string>; isStoreable: (nm: string | undefined, startLine: number) => boolean } {
  // ── D2/D3: read the shared register instead of re-adding what it removed ──
  //
  // This literal used to re-declare all seven names the shared module records as
  // measured-and-re-admitted: self, Self, me, My, root, program, source_file. So the
  // store path dropped them even though the analyzer had kept them, and the module
  // whose stated purpose is to be the ONE denylist was imported by nothing.
  //
  // Measured: a 2-file fixture declaring self / source_file / root / program / me /
  // kept stored ONE symbol. Five real declarations were silently discarded with
  // `error_report` null and a successful run — the worst shape a defect can take,
  // because nothing downstream can tell a missing symbol from a symbol that was
  // never declared.
  //
  // The language-name decision now comes from the shared module; only the FALLBACK
  // and JS-family additions stay here, because those are properties of the caller's
  // input (regex-extracted placeholder text, JS global objects) rather than of the
  // name.
  // ONLY the universal set goes in the flat denylist. The language-reserved sets must
  // NOT be flattened in here: doing so makes `self` refused for JavaScript (it is
  // reserved only in php) and `program` refused for JavaScript (reserved only in sql),
  // which is the same conflation that created this defect in the first place. The
  // per-language half is consulted per symbol in `isStoreable` below.
  const denylist = new Set<string>(SYMBOL_NAME_UNIVERSAL_DENYLIST)
  if (isFallbackResult) {
    denylist.add("true")
    denylist.add("false")
    denylist.add("null")
    denylist.add("nil")
    denylist.add("None")
    denylist.add("True")
    denylist.add("False")
    denylist.add("undefined")
    denylist.add("NaN")
    denylist.add("Infinity")
    // `unknown` moved here from the universal set: it is a REAL method name (Ruby's Logger has it,
    // as do protobuf/graphql `Status.unknown` and schema `unknown` fields), and it is noise only on
    // the regex fallback path — which is exactly what this block gates.
    denylist.add("unknown")
  }
  if (JS_FAMILY.has(fileLang ?? "")) {
    denylist.add("global")
    denylist.add("Global")
    denylist.add("window")
    denylist.add("Window")
    denylist.add("document")
    denylist.add("module")
    denylist.add("exports")
    denylist.add("default")
    denylist.add("globalThis")
  }
  const isStoreable = (nm: string | undefined, startLine: number): boolean => {
    if (!nm || denylist.has(nm) || nm.length > 500) return false
    // Language-scoped reservation: `self` is refused for php, kept for lua/python3/rust/zig.
    if (isDenylistedSymbolName(nm, fileLang ?? "")) return false
    if (startLine < 1) return false
    return !(isFallbackResult ? isIndexArtifactNameStrict(nm) : isIndexArtifactName(nm))
  }
  return { denylist, isStoreable }
}

/**
 * Delete relationships emitted by this file, including rows whose source
 * could not be attached to a symbol. Their primary key carries the owner.
 * Incoming edges from other files are outside this predicate.
 */
function prepareOwnedRelationshipDelete(rawDb: Awaited<ReturnType<typeof BrainDatabase.getRawInstance>>) {
  const statement = rawDb.prepare(`
    DELETE FROM brain_relationship
    WHERE source_symbol_id IN (SELECT id FROM brain_symbol WHERE file_id = ?)
       OR (source_symbol_id IS NULL AND id >= ? AND id < ?)
  `)
  return {
    run(projectId: ProjectID, fileId: string, relativePath: string) {
      const anchor = `${projectId}:rel:file:${relativePath}`
      return statement.run(fileId, anchor + ":", anchor + ";")
    },
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// P0-2 — ONE authoritative name-binding / cross-language policy (fix campaign).
//
// Triage root cause (ISSUE-02, LEAD-FINDINGS L-1/L-2): the resolution arms
// (eager per-edge resolve, `_res_*` strategies, `_i13_*` ranked pass) bind a
// bare external target by NAME anywhere in the project, ranked
// declaration→same-file→same-language→lowest-id. For a target the analyzer
// declared EXTERNAL (a Go stdlib module path, a JS property name), that turns a
// name coincidence into a confident edge: `main.go imports "os"` bound to a
// YAML matrix key, `main = _ref.main` bound to `package main`. The
// cross-language marker then trusts the binding because the two files'
// languages differ, and stamps 0.9 / name-resolution.
//
// The policy below is the SINGLE enforcement point every arm flows through
// (called before BOTH cross-language marker sites — the insert-time resolve in
// `storeResults` and the deferred `resolveRelationships` pass). It does not add
// another ranking; it refuses bindings the analyzer's own metadata says are
// unownable and leaves the target unresolved (`ext:` at the read surfaces,
// exactly as docs/GRAPH_ENGINE.md declares).
//
// KNOWN BRIDGE PAIRS are the declared evidence for a cross-language binding:
// JVM interop (java/kotlin/scala/groovy), the TS/JS module graph, GraphQL
// codegen, c/cpp headers, objc/swift. Those stay name-resolution cross-language
// facts — the M26 java-scala and ts-js fixtures are the positive controls.
// Anything else is a name coincidence, not a bridge.

/** Declared interop pairs: the only language pairs where a name-resolution
 *  binding is evidence-bearing. Ordered a|b with both directions listed. */
export const P02_BRIDGE_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["java", "scala"], ["scala", "java"],
  ["java", "kotlin"], ["kotlin", "java"],
  ["java", "groovy"], ["groovy", "java"],
  ["scala", "kotlin"], ["kotlin", "scala"],
  ["typescript", "javascript"], ["javascript", "typescript"],
  ["typescript", "tsx"], ["tsx", "typescript"],
  ["javascript", "tsx"], ["tsx", "javascript"],
  ["vue", "typescript"], ["typescript", "vue"],
  ["vue", "javascript"], ["javascript", "vue"],
  ["svelte", "javascript"], ["javascript", "svelte"],
  ["svelte", "typescript"], ["typescript", "svelte"],
  ["graphql", "typescript"], ["typescript", "graphql"],
  ["graphql", "javascript"], ["javascript", "graphql"],
  ["c", "cpp"], ["cpp", "c"],
  ["objective-c", "swift"], ["swift", "objective-c"],
]

/** Mutation switch for the gate: disabling it must make the collisions reappear
 *  (script/m57/verify-p02-name-binding.ts MUTANT arm). Never disabled in product. */
export const P02_BINDING_POLICY = { enabled: true }

function p02NonCodeSqlList(): string {
  return [...NON_CODE_LANGUAGES].map((l) => `'${l.replace(/'/g, "''")}'`).join(",")
}

function p02AllowedPairSqlList(): string {
  return P02_BRIDGE_PAIRS.map(([a, b]) => `'${a}|${b}'`).join(",")
}

/**
 * XL-10 — THE FAMILY PAIRS THAT ARE LEGITIMATE BY CONSTRUCTION, NOT BY EVIDENCE.
 *
 * A declared pair (`ts|js`, `c|cpp`, `java|kotlin`) exists because these languages share a
 * module system: `import "./x.js"` resolves to `x.ts`, and a `.h` declares what a `.c`
 * defines. Those bindings are real without an import row, because the *resolver* followed a
 * module specifier or an include chain to get there.
 *
 * The defect this guards: the exemption was applied to the WHOLE language pair, so EVERY
 * `src/…ts` → `script/…mjs` name coincidence was waved through on the grounds that
 * typescript and javascript are related. Measured before the fix: 23 such rows, every one a
 * production symbol bound to a throwaway probe script (`probe-e1-offset-units.mjs`,
 * `probe-p9-design-options.mjs`, `groovy-build-compare.mjs`, …), and **not one** backed by an
 * import naming the target.
 *
 * So a family pair is exempt only when the edge's own binding evidence says the resolver
 * followed a real module path — `bindingBasis` naming an import/reexport/qualified module
 * specifier. A pure name coincidence inside a family is not evidence, which is exactly the
 * rule the non-family pairs already follow.
 */
const P02_FAMILY_PROVEN_BASIS = /import|reexport|include|module|specifier|export/i

/**
 * True when a declared-pair row carries evidence that the resolver followed a module path.
 *
 * M40.A9: no in-tree caller BY DESIGN, and it must not get one. This is the predicate the
 * RETIRED language-pair admission policy used; XL-4/XL-10 (`61efbfd0e`) replaced that policy
 * with "the row carries a stored bridge_mechanism", and `applyP02BindingGates` now admits or
 * refuses on `bridge_mechanism IS NULL` alone. The helper is kept because the two audit
 * records name it explicitly when they state that pair admission is gone
 * (docs/index-integrity/BOARD.md, verify-2026-12-05/VERIFY-XL.md: "0 call sites"), and
 * deleting it would leave those records describing a symbol that no longer exists. Keep
 * exported; do not call from product paths.
 */
export function p02PairEvidenceIsStructural(metadata: unknown): boolean {
  if (!metadata || typeof metadata !== "object") return false
  const m = metadata as Record<string, unknown>
  if (typeof m.bindingBasis === "string" && P02_FAMILY_PROVEN_BASIS.test(m.bindingBasis)) return true
  if (typeof m.importedBindingSpecifier === "string" && m.importedBindingSpecifier.length > 0) return true
  if (typeof m.importedBinding === "object" && m.importedBinding !== null) return true
  return false
}

/**
 * A cross-language binding is evidence-bearing only for a declared pair.
 *
 * M40.A9: no in-tree caller BY DESIGN — the question this answers is no longer the one the
 * gate asks. Retired with the pair-list policy (see `p02PairEvidenceIsStructural` above and
 * docs/index-integrity/BOARD.md XL-10, which records "0 call sites"). Keep exported; do not
 * call from product paths.
 */
export function p02PairIsDeclaredBridge(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false
  return P02_BRIDGE_PAIRS.some(([x, y]) => x === a.toLowerCase() && y === b.toLowerCase())
}

/**
 * CONTAINMENT REPAIR — a `contains` edge names its child, and the child may already be stored.
 *
 * `contains` is the one relationship an analyzer states with BOTH ends known: the owner and the
 * member it declares. It is not a name guess. Yet on the python lane's pygments+rich corpus
 * **6,872 of 7,862 `contains` edges were unresolved**, and the shape was unambiguous:
 *
 *   - every BOUND row targeted a symbol with no owner (module-level), 990 of 990
 *   - every UNBOUND row targeted a class member
 *   - 6,869 of the unbound rows name a symbol in the SAME FILE whose `owner_symbol_id` IS the
 *     row's own source symbol
 *
 * So the fact was stored in `brain_symbol` and the edge was left unbound beside it. This is the
 * campaign's recurring shape once more: a true fact nobody read, not a resolution that failed.
 *
 * THE RULE IS PROVABLE, NOT A GUESS, and it is deliberately narrow:
 *   - `contains` only. Every other type is a REFERENCE and its target needs a resolution argument.
 *   - the target must be declared in the SAME FILE as the source symbol
 *   - exactly ONE candidate must carry the name
 *   - that candidate's `owner_symbol_id` must BE the row's source symbol. Containment is a
 *     declaration fact: A contains B means A owns B, and the store already records ownership.
 *     A same-named symbol owned by a DIFFERENT class is not this row's child.
 * Zero or several candidates -> untouched, because a `contains` row that cannot name its own
 * child is not repairable by this rule and stays exactly as it was.
 */
/**
 * r1 SCOPING — "qualified name" matched a BARE leaf against a project-wide table.
 *
 * Strategy 1 is named `r1-qualified-name` and its JOIN is
 * `brain_relationship.target_external = _res_qname.qualified_name`. `_res_qname` is a
 * PROJECT-WIDE table (one row per distinct qualified_name, MIN(id) wins). For a symbol whose
 * qualified name is just its own name — every python module-level function, every JS/TS method
 * whose owner is not published in the qualified name — that JOIN matches a BARE leaf with no
 * file scoping whatsoever. The row then gets a cross-file target it has no evidence for.
 *
 * MEASURED before writing this, across every store on disk (rows carrying
 * `bindingBasis = 'r1-qualified-name'` with NO dot in the target spelling and `is_cross_file = 1`):
 *
 *   python      11,392     javascript  10,879     typescript   4,042     C(redis)  249
 *
 * and, for each of those stores, whether the source file has ANY import that resolves to the
 * target's file (relative specifiers resolved against the importer's own directory, JS/TS
 * extensions and python module paths both handled):
 *
 *   python      3,352 of 11,392 have no such import
 *   javascript  6,217 of 10,879
 *   typescript  3,238 of  4,042
 *
 * That is the population this pass withdraws. It does NOT rebind: measured on the python store,
 * ZERO of the affected rows have a same-file candidate, so there is nothing correct to point them
 * at — the honest answer is "unresolved", not a different guess.
 *
 * WHY WITHDRAW AND NOT "prefer a scoped match": strategy 1 runs BEFORE the same-file strategy, so
 * these rows never reach it. A scoped r1 (requiring the qualified name to be genuinely qualified,
 * or the target to be in the same file) would let the later, file-aware strategies decide them,
 * which is the correct architecture. This pass is the store-side expression of the same rule so
 * it also repairs stores written before it: a row whose target file the source cannot reach is
 * unbound with a named reason, and the resolution strategies of the NEXT index run may bind it
 * properly.
 */
export function applyR1ScopingRefusal(
  rawDb: any,
  projectId: string,
): { withdrawn: number; rebound: number; scanned: number } {
  const out = { withdrawn: 0, rebound: 0, scanned: 0 }
  const dirOf = (p: string): string => {
    const i = p.lastIndexOf("/")
    return i < 0 ? "" : p.slice(0, i)
  }
  // normalized module identity of a relative path, for comparing against an import specifier
  // `.php` added: without it a php specifier never normalized to a comparable module key, which is
  // the second half of the php blindness above (facet (b)).
  const moduleKey = (p: string): string => p.replace(/\.(js|mjs|cjs|jsx|ts|tsx|mts|cts|vue|svelte|json|py|pyi|php|phtml)$/, "")

  /**
   * ── A RELATIVE-SPECIFIER REACHABILITY TEST IS A JAVASCRIPT/PYTHON PREMISE ─────────────────────
   *
   * The loop below decides whether an import specifier reaches the target file by converting the
   * specifier to a path (`spec.replace(/\./g, "/")`) and comparing it to the target's path. That is
   * correct for a JS `from './a'` and for a Python `import pkg.util` — a Python package IS a
   * directory, so dots really are slashes.
   *
   * IT IS NOT CORRECT FOR KOTLIN, where a package is a NAMESPACE that need not match any directory.
   * MEASURED on the kotlin store: `org.gradle.api.tasks.X` becomes `org/gradle/api/tasks/X`, and
   * `SELECT COUNT(*) FROM brain_file WHERE relative_path LIKE 'org/%'` returns **0** — the target
   * declaration lives at `buildtools/.../X.kt`. Reachability is therefore STRUCTURALLY IMPOSSIBLE
   * for every Kotlin row, so r1 withdrew 17,366 of them with `rebound 0`. That single defect is what
   * put kotlin BELOW its own pre-campaign baseline (82.9% -> 75.7%) after a clean re-index.
   *
   * The Kotlin rule, measured rather than assumed: a row is reachable when the source file imports
   * the target's exact name or a wildcard for its package, or sits in the SAME package (Kotlin takes
   * the package from the directory). Applied to the 17,366 refused rows it proves ~2,650 reachable
   * and leaves the rest correctly refused.
   *
   * Same class as the Dart and Swift instances of ledger §31 — a JS/Python import-reachability
   * premise applied to a language whose module semantics differ. Third language to hit it.
   */
  // ── PHP IS THE FOURTH LANGUAGE, AND ITS CASE IS THE MOST TOTAL YET ───────────────────────────
  //
  // The loop below builds `importsByFile` from `brain_import WHERE is_external = 0` and skips every
  // `is_external = 1` row. For php that filter is TOTAL: MEASURED on the php store, **13,030 of
  // 13,030 php `brain_import` rows carry `is_external = 1`** (0 carry 0). So the gate sees an EMPTY
  // import list for EVERY php file, can never find reachability, and withdraws every row it scans.
  //
  // MEASURED COST: php's criterion-4 oracle reports 7,089 wrong of 9,204 decided (77.021%), and
  // **all 7,089 are withdrawn-by-this-gate, ZERO are genuine mis-binds**. Three example rows, each an
  // in-corpus declaration the store had indexed and this pass nulled:
  //   PhpMyAdmin\Dbal\DatabaseInterface        src/DbTableExists.php:7   (declared src/Dbal/DatabaseInterface.php)
  //   PhpMyAdmin\Container\ContainerBuilder    src/Application.php:10    (declared src/Container/ContainerBuilder.php)
  //   PhpMyAdmin\Http\Factory\ResponseFactory src/Application.php:11    (declared src/Http/Factory/ResponseFactory.php)
  //
  // Two independent grass-blind layers compound, both fixed here:
  //   (a) php was absent from this list, so the package-namespace branch never applied — a PHP
  //       namespace is a NAMESPACE, not a directory, exactly like kotlin's;
  //   (b) `moduleKey` below strips .js/.ts/.py/... but NOT .php, so a php specifier never normalized.
  //
  // PHP now takes the same package-namespace rule kotlin/java/csharp/scala take. A php `use A\B\C;`
  // is reachable when the source file imports that name or a namespace wildcard, or sits in the same
  // namespace — NOT when a dotted spelling happens to look like a path.
  const isPackageNamespaceLanguage = (lang: string): boolean =>
    lang === "kotlin" || lang === "java" || lang === "csharp" || lang === "scala" || lang === "php"

  // The project's file census, read once for this pass — see the note inside the loop.
  const r1ProjectPaths = (rawDb
    .prepare(`SELECT relative_path AS p FROM brain_file WHERE project_id = ?`)
    .all(projectId) as Array<{ p: string | null }>)
    .map((row) => String(row.p ?? ""))
    .filter((p) => p.length > 0)
  const importLocalityVerdict = storeModuleVerdict(r1ProjectPaths)

  // Helpers for the file-specifier reachability test above: a BASENAME may only stand for a file
  // when the project indexes exactly one file of that name, so `A.h` cannot be claimed by a
  // project that ships two of them.
  const baseOfPath = (p: string): string => p.slice(p.lastIndexOf("/") + 1)
  const r1BasenameCounts = new Map<string, number>()
  for (const p of r1ProjectPaths) {
    const b = baseOfPath(p)
    r1BasenameCounts.set(b, (r1BasenameCounts.get(b) ?? 0) + 1)
  }
  const basenameIsUnique = (b: string): boolean => b.length > 0 && (r1BasenameCounts.get(b) ?? 0) === 1

  const importsByFile = new Map<string, string[]>()
  for (const r of rawDb
    .prepare(`SELECT file_id AS f, import_path AS p, is_external AS e FROM brain_import WHERE project_id = ?`)
    .all(projectId) as any[]) {
    // ── `is_external = 1` IS NOT EVIDENCE OF EXTERNALITY, IT IS A CLAIM R1 CAN REFUTE ────────
    //
    // This skipped every external row, which is right when the flag is trustworthy and wrong
    // when it is not: an ANALYZER stamps `is_external` from the project index it could see, and
    // an incremental run sees only its own files, so a project module can arrive here marked
    // external. Measured (m65, clojure lane): `brain_import(ida, is_external = 1)` while this
    // project stores `ida:module@a.clj`, so the import that PROVES `ida/ref-target-clj`
    // reachable was discarded and the row was refused `refused-r1-bare-leaf-unscoped`. Same
    // shape on objective-c (`A.h` marked external while `A` is declared in `A.h`).
    //
    // The store's own file census settles it without a parse, exactly as
    // `refuteUnprovableExternalClaims` does for the relationship side: an import whose
    // specifier names a module this project indexes is proof of a PROJECT import regardless of
    // what the analyzer's partial view concluded. `unknown` keeps the old behaviour — a claim
    // is not refuted by absence of proof.
    if (Number(r.e) === 1) {
      const spec = String(r.p ?? "")
      if (spec.length === 0 || importLocalityVerdict(spec) !== "project-local") continue
    }
    const arr = importsByFile.get(String(r.f)) ?? []
    arr.push(String(r.p ?? ""))
    importsByFile.set(String(r.f), arr)
  }
  // THE SOURCE SIDE MUST NOT COME FROM `source_symbol_id`, and this pass measured that the hard
  // way. That column is NULL on the large majority of these rows (33,078 of 39,416 on the react
  // store), so an INNER JOIN through it silently verified 6,338 rows while reporting a population
  // - the exact instrument bug this campaign has now hit four times, committed here by the lead
  // in the fix for it.
  //
  // The source file is recoverable from the ROW ID instead: a row can be
  // `<project>:rel:file:<relativePath>:<name>:<relType>:<line>` (source is a FILE, so no symbol
  // row exists), or `<project>:rel:<sourceSymbolId>:<targetName>:<relType>:<line>`. Both forms
  // are handled, and `is_cross_file = 1` guarantees the target file differs from the source.
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.source_symbol_id AS srcSym, ss.file_id AS sfid, sf.relative_path AS srp,
              tf.relative_path AS trp, r.target_external AS te,
              COALESCE(sf.language, '') AS slang, ts.name AS tname,
              CASE WHEN r.id LIKE '%:rel:file:%'
                   THEN substr(r.id, length(r.project_id) + 11,
                               instr(substr(r.id, length(r.project_id) + 11), ':') - 1)
                   ELSE sf.relative_path END AS rowSrcPath
         FROM brain_relationship r
         LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         LEFT JOIN brain_file sf ON sf.id = ss.file_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         JOIN brain_file tf ON tf.id = ts.file_id
        WHERE r.project_id = ?
          AND json_extract(r.metadata, '$.bindingBasis') = 'r1-qualified-name'
          AND instr(r.target_external, '.') = 0
          AND r.is_cross_file = 1`,
    )
    .all(projectId) as any[]
  const fileByRel = new Map<string, string>()
  for (const f of rawDb
    .prepare(`SELECT id, relative_path AS p FROM brain_file WHERE project_id = ?`)
    .all(projectId) as any[]) {
    fileByRel.set(String(f.p), String(f.id))
  }
  const unbind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL, is_cross_file = 0,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', 'refused-r1-bare-leaf-unscoped',
              '$.reasonCode', 'a-bare-spelling-was-matched-against-the-project-wide-qualified-name-table-and-no-import-of-the-source-file-reaches-the-target-file')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )
  for (const r of rows) {
    out.scanned++
    const tgt = moduleKey(String(r.trp ?? ""))
    const tgtTail = tgt.slice(tgt.lastIndexOf("/") + 1)
    const srcPath = String(r.rowSrcPath ?? r.srp ?? "")
    const srcFileId = r.srcSym ? String(r.sfid ?? "") : (fileByRel.get(srcPath) ?? "")
    if (!srcFileId) { continue }
    const srcDir = dirOf(srcPath)
    let reachable = false
    // ── A GO PACKAGE IS A DIRECTORY, AND FILES IN ONE PACKAGE NEVER IMPORT EACH OTHER ───────────────
    //
    // The path branch below establishes reachability from IMPORT EDGES. That is correct for every
    // path-based language and WRONG for Go, because Go has no import statement between two files of
    // the same package — the package clause is the whole of the relationship. Measured at source:
    // `nomad/client/acl.go` and `nomad/client/client.go` are both `package client` and neither
    // mentions the other in an import block, yet `acl.go` uses `Client` from `client.go` freely.
    //
    // So every same-package bare-name binding in Go was refused by this gauge, no matter how correct,
    // because no import edge could ever be found to justify it. MEASURED on the nomad store: this
    // arm alone accounts for the whole `resolved` regression between two posts —
    //     refused-r1-bare-leaf-unscoped  32,761 -> 69,688  (+36,927)
    // while `withdrawn-go-*` was IDENTICAL before and after (31,011 both runs). The withdrawal
    // guards did not move a row; this gauge did.
    //
    // The test is the BOUND TARGET's own directory, not a search for some same-named declaration:
    // the row is admitted only when the declaration the analyzer actually chose lives in the same
    // package as the caller. A binding to a DIFFERENT package's declaration stays refused — which is
    // what this guard is for. This does not widen the gate; it stops the gate from rejecting the one
    // shape Go guarantees.
    if (String(r.slang ?? "") === "go") {
      const trp = String(r.trp ?? "")
      const tdirGo = trp.includes("/") ? trp.slice(0, trp.lastIndexOf("/")) : ""
      if (tdirGo === srcDir) reachable = true
    }
    // ── A QUALIFIED SPELLING IS ITS OWN REACHABILITY EVIDENCE ────────────────────────────────
    //
    // r1 exists because a BARE name can be matched by the project-wide qualified-name table to a
    // declaration in an unrelated file. A spelling that CARRIES A QUALIFIER is a different row: the
    // analyzer already said WHERE it believes the declaration lives, and the qualifier can be
    // checked against the target's own file instead of guessed at from `brain_import`.
    //
    // THE IMPORT MAP CANNOT ANSWER THIS FOR THREE LANDS, and each fails for its own honest reason:
    //   · clojure — `ida/ref-target-clj`: the qualifier is a NAMESPACE from `(ns ida)`, and the
    //     file is `a.clj`. No path arithmetic connects `ida` to `a.clj`.
    //   · erlang  — `a:ref_target_erlang/1`: the qualifier is a MODULE from `-module(a)` in
    //     `a.erl`, plus an arity suffix. Erlang has no import statement at all for this shape.
    //   · objective-c — `refTargetObjc:`: the target is a SELECTOR, and the only import
    //     (`#import "A.h"`) names the header rather than the symbol.
    // Measured: on all three, a full index refused the row `refused-r1-bare-leaf-unscoped` while a
    // bounded refresh of the same source kept it bound — the full pass was the one losing a correct
    // binding, so the gate was right to call the two worlds different.
    //
    // The test is deliberately narrow: the qualifier must name the TARGET'S FILE, either by an
    // indexed path/basename or by a `module` symbol that file declares. A qualifier naming anything
    // else still falls through to the import-evidence loop below and is refused if that finds
    // nothing, so this does not widen the gate — it stops the gate from rejecting rows whose
    // receiver the analyzer could actually see.
    if (!reachable) {
      const te = String(r.te ?? "")
      const cut = firstIndexOfEither(te, "/", ":")
      const qualifier = cut > 0 ? te.slice(0, cut) : ""
      if (qualifier) {
        const targetPath = String(r.trp ?? "")
        const targetBase = targetPath.slice(targetPath.lastIndexOf("/") + 1)
        const targetStem = targetBase.lastIndexOf(".") > 0 ? targetBase.slice(0, targetBase.lastIndexOf(".")) : targetBase
        if (qualifier === targetBase || qualifier === targetStem) {
          reachable = true
        } else {
          // A module symbol DECLARED IN THE TARGET'S FILE is the same proof for a namespace or a
          // module name that is not spelled like the filename (`ida` in `a.clj`).
          const decl = rawDb
            .prepare(
              `SELECT 1 AS ok FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
                WHERE s.project_id = ? AND s.name = ? AND f.relative_path = ? AND s.symbol_type = 'module' LIMIT 1`,
            )
            .get(projectId, qualifier, targetPath) as any
          if (decl) reachable = true
        }
      }
    }
    // ── A SPECIFIER THAT NAMES A FILE IS NOT A DOTTED MODULE PATH ────────────────────────────
    //
    // The loop below converts a non-relative specifier with `spec.replace(/\./g, "/")`, which is
    // right for a python module (`pkg.util`) and WRONG for a land whose import names a FILE:
    // objective-c's `#import "A.h"` became `A/h`, so it could never equal the target's
    // `moduleKey("A.h")`, and every cross-file selector binding was refused. Measured: a full
    // index stored `refused-r1-bare-leaf-unscoped` where a bounded refresh kept the same row
    // bound, because r1 does not run on the bounded path at all.
    //
    // The test uses the project's own census — a specifier that names an indexed file reaches
    // THAT file and nothing else, so this cannot admit a name coincidence.
    if (!reachable) {
      const targetPath = String(r.trp ?? "")
      for (const spec of importsByFile.get(srcFileId) ?? []) {
        const cleaned = spec.startsWith("./") ? spec.slice(2) : spec
        const baseName = cleaned.slice(cleaned.lastIndexOf("/") + 1)
        if (targetPath === cleaned || targetPath === spec || baseOfPath(targetPath) === baseName) {
          // The basename comparison alone would be a name coincidence, so it is accepted only
          // when the project indexes exactly ONE file with that basename.
          if (targetPath === cleaned || targetPath === spec || basenameIsUnique(baseName)) {
            reachable = true
            break
          }
        }
      }
    }
    for (const spec of reachable ? [] : importsByFile.get(srcFileId) ?? []) {
      let base: string | null = null
      // A PACKAGE-NAMESPACE LANGUAGE NEEDS ITS OWN REACHABILITY RULE — see the helper's header.
      // Guarded here rather than by changing the path conversion, because that conversion is correct
      // for every path-based language and changing it would move their numbers too.
      if (isPackageNamespaceLanguage(String(r.slang ?? ""))) {
        const trp = String(r.trp ?? "")
        const tdir = trp.includes("/") ? trp.slice(0, trp.lastIndexOf("/")) : ""
        const srcDir = srcPath.includes("/") ? srcPath.slice(0, srcPath.lastIndexOf("/")) : ""
        // (a) SAME PACKAGE. Kotlin grants implicit package visibility, and the package is derived
        // from the directory, so two files in one directory see each other without an import.
        if (srcDir === tdir) { reachable = true; break }
        // (b) AN EXACT `pkg.Name` IMPORT OR A WILDCARD FOR THAT PACKAGE. The package here is the
        // DOTTED form of the target's directory — NOT of the import specifier. A first version
        // compared the import against a package built from a mis-sliced path and matched nothing;
        // the unit test that caught it asserted all three accept-cases and two reject-cases.
        const bare = String(r.tname ?? "")
        if (bare && tdir) {
          const dotted = tdir.replace(/\//g, ".")
          if (spec === `${dotted}.${bare}` || spec === `${dotted}.*`) { reachable = true; break }
        }
        // A BARE NAME WITH NO IMPORT IS EXACTLY THE DECOY THIS GUARD EXISTS FOR. Keep refusing.
        continue
      }
      // REVIEW 2026-12-26 (PY-B-003): a PYTHON RELATIVE IMPORT follows PEP 328, not a
      // filesystem path: ONE leading dot is the current package, each further dot climbs
      // one package, and dots in the module part are separators. Treating `.util` as a
      // path segment produced `pkg/sub/.util`, so a legitimate `from . import util`
      // failed the reach test — the guard's evidence was false for the ordinary Python
      // relative shape. Resolve it with the N-1 rule (`pythonSpecifierToPath` in
      // import-resolution.ts states the same rule) before the path branch.
      if (String(r.slang ?? "") === "python" && spec.startsWith(".") && !spec.startsWith("/")) {
        let dots = 0
        while (dots < spec.length && spec[dots] === ".") dots++
        const rest = spec.slice(dots)
        const up = dots - 1
        const segs = srcDir ? srcDir.split("/").filter(Boolean) : []
        for (let i = 0; i < up; i++) segs.pop()
        const restParts = rest ? rest.split(".").filter(Boolean) : []
        const pyBase = [...segs, ...restParts].join("/")
        if (pyBase) {
          const pyKey = moduleKey(pyBase)
          if (pyKey === tgt || tgt.startsWith(pyKey + "/")) { reachable = true; break }
        }
        continue
      }
      if (spec.startsWith(".") || spec.startsWith("/")) {
        // resolve against the importer's own directory
        const parts = (srcDir ? srcDir.split("/") : []).concat(spec.split("/"))
        // CLAMP AT THE ROOT, do not reject. A specifier that climbs past the project root still
        // resolves - `api/browser/x.ts` importing `../../../base/common/lifecycle.js` climbs three
        // levels from a two-segment directory and is perfectly legal, because the extra climb
        // simply lands on the root. The first version treated that as "under-reachable" and
        // produced false "no import evidence" verdicts: it called
        // `api/browser/mainThreadChatOutputRenderer.ts`'s binding of `IDisposable` to
        // `base/common/lifecycle.ts` unscoped, when line 7 of that very file is
        // `import { Disposable, IDisposable } from '../../../base/common/lifecycle.js';`.
        const acc: string[] = []
        for (const seg of parts) {
          if (seg === "" || seg === ".") continue
          if (seg === "..") { acc.pop(); continue }
          acc.push(seg)
        }
        base = acc.join("/")
      } else {
        // a python-style module path: dots are slashes
        base = spec.replace(/\./g, "/")
      }
      if (!base) continue
      const key = moduleKey(base)
      // ── A BASENAME IS NOT A MODULE IDENTITY, AND TREATING IT AS ONE MISSES THE EXACT CASE THIS
      // GUARD EXISTS FOR. The previous test accepted `key` as reaching `tgt` when their BASENAMES
      // matched, so an import of `pkg.util` "reached" `other/util` — the decoy the row was
      // wrongly bound to. Reproduced on a 5-file fixture (app imports pkg.util.helper, a decoy
      // `helper` lives in other/util): the call bound to other/util/helper, the guard scanned the
      // row, found `pkg/util` matching on basename `util`, and LEFT IT. The reporter's diagnosis
      // was exact: the import edge was right and the binder used it only as a tiebreak.
      //
      // A file is reached when its path IS the resolved specifier, or when the specifier names a
      // PACKAGE/directory the file lives under (a Python `import pkg.util` reaches
      // `pkg/util.py`; a JS `from './a'` reaches `a/index.js`). Nothing else. A basename match
      // with different directories is a DIFFERENT FILE, which is precisely not reachability.
      if (key === tgt) { reachable = true; break }
      // DIRECTORY REACH: the specifier names an ancestor directory of the target file. This is the
      // `import pkg` / `from . import x` shape, and it requires a UNIQUE extension so it cannot
      // reach across two same-named packages (`pkg` vs `other`).
      if (tgt.startsWith(key + "/")) { reachable = true; break }
      // ── PYTHON `src/`-LAYOUT ABSOLUTE IMPORT (review 2026-12-26 r2) ─────────────────────────
      //
      // A package installed under `src/` (or any layout root) is imported by its PACKAGE NAME, not
      // by its path: `from requests.structures import CaseInsensitiveDict` in `tests/` names
      // `src/requests/structures.py`, and the dotted spelling never equals the path. Measured on
      // the requests store: 26 should-bind `imports` rows were withdrawn as
      // `refused-r1-bare-leaf-unscoped` solely because the target lives under `src/`.
      //
      // The proof is still uniqueness, not a layout guess: the module path must match the target
      // file's tail AND no other project file may match that same module path under any root.
      // Two same-named packages (`pkg` and `other/pkg`) therefore stay ambiguous and refused.
      if (String(r.slang ?? "") === "python" && key.includes("/")) {
        const modKeyOfPath = (cand: string): string =>
          cand.replace(/\.(py|pyi)$/, "").replace(/\/__init__$/, "")
        const holders = r1ProjectPaths.filter((cand) => {
          const mk = modKeyOfPath(cand)
          return mk === key || mk.endsWith(`/${key}`)
        })
        if (holders.length === 1 && holders[0] === String(r.trp ?? "")) {
          reachable = true
          break
        }
      }
    }
    if (reachable) continue

    // Withdraw FIRST — see the ordering note at the end of this loop. The rebind below is guarded
    // on `target_symbol_id IS NULL`, so the wrong target must already be gone or it can never fire.
    unbind.run(r.id, projectId)
    out.withdrawn++

    // ── THE IMPORT THAT CONTRADICTS THE BINDING IS ALSO THE EVIDENCE FOR THE RIGHT ONE ──────────
    //
    // Withdrawing is the safe half; REBINDING is the correct half. The row was bound by a
    // project-wide qualified-name table to whichever declaration sorted first, and the importing
    // file's own `from pkg.util import helper` names a DIFFERENT file. So: find the import edge
    // whose spelling ends in this row's leaf, resolve it to a file, and bind to the declaration of
    // that name IN THAT FILE. If exactly one such declaration exists, that is not a guess — it is
    // the import the file already wrote.
    //
    // Reproduced on a 5-file fixture before this was added: `from pkg.util import helper` bound to
    // `other/util.py:helper` because both declarations have qualified_name = 'helper' and MIN(id)
    // wins by path order; renaming the decoy so it sorted after `pkg` made the answer CORRECT, so
    // the result depended on luck. After this, the row binds to pkg/util.py.
    // The import edge's target IS a symbol in the imported file, so the candidate file comes from
    // that join rather than from re-parsing the row id.
    const importedFile = rawDb
      .prepare(
        // `ir.source_symbol_id` IS A SYMBOL ID, NOT A FILE ID. The first version joined it
        // straight to brain_file — the same confusion this campaign has recorded four times — so
        // the lookup returned zero rows and the rebind silently never fired. Verified against the
        // fixture: the wrong join yields 0 rows, the symbol->file join yields pkg/util.py.
        `SELECT tf.relative_path AS p
           FROM brain_relationship ir
           JOIN brain_symbol its ON its.id = ir.target_symbol_id
           JOIN brain_file tf ON tf.id = its.file_id
           JOIN brain_symbol ss ON ss.id = ir.source_symbol_id
           JOIN brain_file sf ON sf.id = ss.file_id
          WHERE ir.project_id = ?
            AND ir.relationship_type = 'imports'
            AND sf.relative_path = ?
            AND (ir.target_external = ? OR ir.target_external LIKE ?)
          LIMIT 1`,
      )
      .get(projectId, srcPath, String(r.te ?? ""), `%:${String(r.te ?? "")}`) as
      | { p: string }
      | undefined
    if (importedFile?.p) {
      const cand = rawDb
        .prepare(
          `SELECT s.id AS id FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
            WHERE s.project_id = ? AND f.relative_path = ? AND s.name = ?`,
        )
        .all(projectId, importedFile.p, String(r.te ?? "")) as Array<{ id: string }>
      if (cand.length === 1) {
        const ok = rawDb
          .prepare(
            `UPDATE brain_relationship
                SET target_symbol_id = ?, is_cross_file = 1,
                    metadata = json_set(COALESCE(metadata, '{}'),
                      '$.bindingBasis', 'import-rebound',
                      '$.reasonCode', 'the-import-this-file-writes-names-the-target-file-and-it-declares-exactly-one-such-name')
              WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
          )
          .run(cand[0]!.id, r.id, projectId)
        if (Number(ok.changes || 0) > 0) {
          // The row moved from wrong-target to right-target, so it is a REBIND, not a withdrawal.
          // Counted once, in the bucket that describes what actually happened.
          out.rebound++
          out.withdrawn--
          continue
        }
      }
    }
  }
  return out
}

export function applyContainmentRepair(
  rawDb: any,
  projectId: string,
): { repaired: number; scanned: number } {
  const out = { repaired: 0, scanned: 0 }
  const stmt = rawDb.prepare(
    `SELECT r.id AS id, r.target_external AS name, r.source_symbol_id AS sid
       FROM brain_relationship r
       JOIN brain_symbol ss ON ss.id = r.source_symbol_id
      WHERE r.project_id = ?
        AND r.relationship_type = 'contains'
        AND r.target_symbol_id IS NULL
        AND ss.id IS NOT NULL`,
  )
  const rows = stmt.all(projectId) as any[]
  const findChild = rawDb.prepare(
    `SELECT ts.id AS id
       FROM brain_symbol ts
       JOIN brain_symbol ss ON ss.id = ?
      WHERE ts.project_id = ? AND ts.file_id = ss.file_id
        AND ts.name = ? AND ts.owner_symbol_id = ss.id
      LIMIT 2`,
  )
  const setTarget = rawDb.prepare(
    `UPDATE brain_relationship SET target_symbol_id = ?,
       metadata = json_set(COALESCE(metadata, '{}'), '$.bindingPolicy', 'contains-owner-declares-member',
                          '$.bindingBasis', 'owner-declaration')
     WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )
  for (const r of rows) {
    out.scanned++
    if (!r.sid) continue
    const cands = findChild.all(r.sid, projectId, String(r.name ?? "")) as any[]
    if (cands.length !== 1) continue
    setTarget.run(cands[0].id, r.id, projectId)
    out.repaired++
  }
  return out
}

/**
 * GO PACKAGE LOCALITY — a bare callee cannot name a declaration in another package.
 *
 * Go's scoping rule is a LANGUAGE fact, not an inference: an unqualified identifier
 * resolves in the file block, then the package block, and NEVER in another package. So a
 * `calls`/`uses`/`references` row whose source expression is BARE, whose bound target
 * lives in a DIFFERENT package directory, and whose leaf IS declared in the calling
 * package, is provably mis-bound — not merely uncertain.
 *
 * Measured on the go lane's 472-file consul draw: 9,284 such rows. Verified against real
 * source rather than only against the store:
 *   `agent/config/builder.go:431` writes `c = Merge(c, c2)`; `Merge` is declared in
 *   `agent/config/merge.go`; the row was bound to `acl/enterprisemeta_ce.go`, a file that
 *   declares NO `Merge` at all.
 *   `internal/resource/resourcetest/acls.go:79` writes `res = Resource(...)`; `Resource`
 *   is declared in that same package's `builder.go`.
 *
 * The repair is a REBIND, not a refusal, and only when it is provable:
 *   - exactly ONE same-named candidate in the calling package -> rebind to it
 *   - MULTIPLE candidates -> DECLINE and unbind with a named reason (7,705 rows measured;
 *     choosing among same-package overloads is not a fact this pass has)
 *   - the leaf is not declared in the calling package at all -> leave untouched. The
 *     binding is then unproven, not refuted, and this pass does not touch unproven rows.
 *
 * The pure decision logic lives in `go-package-locality.ts` so a gate can call it without
 * dragging in the indexer; this function is the store-side application of it.
 */
export function applyGoPackageLocality(
  rawDb: any,
  projectId: string,
): { rebound: number; unbound: number; scanned: number; instantiatesBound: number } {
  const out = { rebound: 0, unbound: 0, scanned: 0, instantiatesBound: 0 }
  // dir of a project-relative path, "" at the root
  const dir = (p: string): string => {
    const i = p.lastIndexOf("/")
    return i < 0 ? "" : p.slice(0, i)
  }
  // package dir -> name -> symbol ids
  const byPkg = new Map<string, Map<string, string[]>>()
  for (const s of rawDb
    .prepare(
      `SELECT s.id AS id, s.name AS n, f.relative_path AS p
         FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
        WHERE s.project_id = ?`,
    )
    .all(projectId) as any[]) {
    const d = dir(String(s.p ?? ""))
    let m = byPkg.get(d)
    if (!m) byPkg.set(d, (m = new Map()))
    const list = m.get(String(s.n)) ?? (m.set(String(s.n), []), m.get(String(s.n))!)
    list.push(String(s.id))
  }
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_symbol_id AS tid, r.target_external AS tgt,
              sf.relative_path AS sp, tf.relative_path AS tp,
              json_extract(r.metadata, '$.callExpression') AS expr
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file sf ON sf.id = ss.file_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         JOIN brain_file tf ON tf.id = ts.file_id
        WHERE r.project_id = ?
          AND r.relationship_type IN ('calls','references','uses','instantiates')
          AND r.target_symbol_id IS NOT NULL
          AND sf.id <> tf.id
          AND sf.language = 'go'`,
    )
    .all(projectId) as any[]
  const setTarget = rawDb.prepare(
    `UPDATE brain_relationship SET target_symbol_id = ?, metadata = ? WHERE id = ? AND project_id = ?`,
  )
  const now = Date.now()
  for (const r of rows) {
    out.scanned++
    const expr = String(r.expr ?? r.tgt ?? "")
    // Only a BARE expression is a package-locality question; `pkg.X` is decided by the
    // qualifier's import path and belongs to a different rule.
    if (expr.length === 0 || expr.includes(".") || expr.includes("/") || expr.includes(":")) continue
    const sd = dir(String(r.sp ?? ""))
    const td = dir(String(r.tp ?? ""))
    if (sd === td) continue // already inside its own package: correct by construction
    const cands = byPkg.get(sd)?.get(expr)
    if (!cands || cands.length === 0) continue // unproven, not refuted: leave it alone
    const meta = JSON.stringify({
      goPackageLocality: true,
      bindingPolicy: cands.length === 1 ? "rebound-go-bare-callee-same-package" : "refused-go-bare-callee-ambiguous-in-package",
      reasonCode: cands.length === 1 ? "go-bare-callee-owner-is-the-calling-package" : "go-bare-callee-multiple-candidates-in-package",
      reboundAt: now,
    })
    if (cands.length === 1) {
      if (cands[0] === String(r.tid)) continue // already the right one
      setTarget.run(cands[0], meta, r.id, projectId)
      out.rebound++
    } else {
      setTarget.run(null, meta, r.id, projectId)
      out.unbound++
    }
  }
  // THE SAME PACKAGE-LOCALITY RULE, APPLIED TO UNBOUND `instantiates` ROWS.
  //
  // A Go composite literal `Foo{...}` with a BARE type name obeys the same scoping rule as a
  // bare callee: it resolves in the file block, then the package block, and never in another
  // package. The `calls` arm above only repairs rows that ARE bound (wrongly); this arm BINDS
  // rows that were never bound at all, and on this corpus that is the larger win.
  //
  // Measured on the go lane's consul store: 3,997 unbound `instantiates` rows, of which 2,200
  // carry a BARE qualifiedType. Among those, 1,465 name a type declared exactly ONCE in the
  // calling package, 659 name one declared several times, and 76 name nothing local.
  //
  // Only the unambiguous first case is bound. The rule is otherwise identical to the callee
  // arm: same package, exactly one candidate. A dotted spelling is left alone because the
  // qualifier's import path - not this function - decides it.
  const instRows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS tgt, sf.relative_path AS sp,
              json_extract(r.metadata, '$.qualifiedType') AS qt
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file sf ON sf.id = ss.file_id
        WHERE r.project_id = ?
          AND r.relationship_type = 'instantiates'
          AND r.target_symbol_id IS NULL
          AND COALESCE(json_extract(r.metadata, '$.isExternalTarget'), 0) <> 1
          AND sf.language = 'go'`,
    )
    .all(projectId) as any[]
  const bindInst = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?, is_cross_file = 0,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', 'bound-go-bare-composite-literal-same-package',
              '$.bindingBasis', 'package-locality',
              '$.reasonCode', 'a-bare-type-name-resolves-in-its-own-package')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )
  for (const r of instRows) {
    const name = String(r.qt ?? r.tgt ?? "")
    if (name.length === 0 || name.includes(".") || name.includes("/")) continue
    const pkgDir = dir(String(r.sp ?? ""))
    const instCands: string[] = (byPkg.get(pkgDir)?.get(name) ?? []) as string[]
    if (instCands.length !== 1) continue
    bindInst.run(instCands[0] as string, r.id, projectId)
    out.instantiatesBound++
  }
  return out
}

/**
 * DECLARE the externals the ANALYZER already asserted, on the rows resolution could not bind.
 *
 * ## Why this is a separate, LATE pass
 *
 * `recordAnalyzerExternalAssertion` cannot decide anything at write time, because the same
 * spelling means two different things in the analyzers (see its header): an EARNED conditional
 * proof in bash/markdown/yaml/sql/…, and an unconditional DEFAULT on swift's `emitCall`, which is
 * `true` on every call it emits including the ones that resolve. Promoting at write time would
 * stamp `declared-external` on swift's 1,347 RESOLVED `calls` rows and on every other lane's
 * resolved rows, turning real edges into claimed dependencies.
 *
 * This pass runs AFTER every resolution arm and its entire eligibility is "still unbound". That
 * makes the two cases collapse into one honest question: *resolution examined this row and found
 * no project declaration for it — and the analyzer had already asserted the target is outside the
 * project.* On that population the assertion is the only remaining evidence, and recording it is
 * a RESULT rather than a guess.
 *
 * ## What it may NOT do, stated because it is the whole safety argument
 *
 *  - It never binds. `target_symbol_id` is not written, so this can only move a row from
 *    INTERNAL-UNRESOLVED to DECLARED-EXTERNAL. It cannot mask a miss, because a row the resolver
 *    could have bound is already bound and therefore not selected.
 *  - It refuses a row whose name ANY project symbol carries. Measured on the swift store: 0 of the
 *    1,395 GAP rows name a project declaration (checked as any symbol kind, and as a callable), so
 *    the guard is belt-and-braces there and load-bearing on a lane that declares a name late.
 *  - It tags, it does not stamp over: `bindingPolicy` is only written where absent, so a row a
 *    gate already refused keeps its own, more specific reason.
 *
 * MEASURED on the swift store, which is the lane that motivated it: 1,395 GAP rows, of which
 * **1,395 name no project declaration of any kind** and every sampled spelling is platform
 * surface (`UISplitViewController.viewControllers`, `Data.utf8`, `URLError.Code`,
 * `Publishers.CombineLatest`, `XCTestExpectation`). They were never misses.
 */
/**
 * THE CONTAINS LINE-HINT PASS, SHARED BY BOTH INDEX PATHS.
 *
 * A `contains` edge takes the CHILD's own naming line as `line_number` (#921), and among
 * same-file, same-name candidates the one written on that line is the intended target. The
 * eager insert-time statement (`resolveContainsTargetStmt`) orders by exactly that hint; a
 * worker-pool index sets `skipResolution` and defers EVERY row, so this pass applies the same
 * ordering to the deferred population.
 *
 * WHY IT IS A FUNCTION AND NOT A BLOCK INSIDE THE FULL PASS (2026-12-17). It lived only in the
 * full pass, so a routine incremental refresh re-stored a changed file's `contains` rows
 * unresolved and NOTHING ever bound them: measured on the clojure fixture, a refresh left
 * `contains|use-two-clj` with no target while a full index of the identical source bound it,
 * and on erlang, vba, powershell and solidity the same shape appeared as m65's
 * `no-decidable-row-left-unresolved`. The rows name a symbol the project stores in the edge's
 * own file — the one case this pass exists to decide.
 *
 * Bounded resolution (scaling): the previous form materialized `_res_contains_targets` with
 * `ROW_NUMBER() OVER (PARTITION BY r.id ...)` over EVERY same-named symbol in the project —
 * 20,991,769 candidate rows on the bettercap specimen — and failed the whole index with
 * SQLITE_FULL. SQLite also refuses correlated references to the UPDATE target inside a scalar
 * subquery's ORDER BY, so the ordering is applied here with the row context passed as BOUND
 * PARAMETERS: same file, then own line, then declaration, then id, with the project-wide
 * fallback only when the edge's own file declares no such name.
 */
function applyContainsLineHint(
  rawDb: { prepare: (sql: string) => any; transaction: (fn: (rows: any[]) => void) => (rows: any[]) => void },
  projectId: ProjectID,
): number {
  type ContainsRow = { rel_id: string; project_id: string; source_symbol_id: string | null; target_external: string | null; line_number: number | null }
  const containsRows = rawDb.prepare(`
    SELECT r.id AS rel_id, r.project_id, r.source_symbol_id, r.target_external, r.line_number
      FROM brain_relationship r
     WHERE r.project_id = ? AND r.relationship_type = 'contains'
       AND r.target_symbol_id IS NULL AND r.target_external IS NOT NULL
       AND r.line_number > 0 AND r.source_symbol_id IS NOT NULL
  `).all(projectId) as ContainsRow[]
  if (containsRows.length > 0) {
    const sourceFile = rawDb.prepare("SELECT file_id FROM brain_symbol WHERE id = ?")
    const applyTarget = rawDb.prepare("UPDATE brain_relationship SET target_symbol_id = ?, is_cross_file = 0 WHERE id = ?")
    // ── A SYMBOL CANNOT CONTAIN ITSELF (K20) ──
    //
    // The ranking above is `ORDER BY (s.line_start = ?) DESC` on the edge's own line.
    // For a symbol whose NAME SITS ON ITS OWN FIRST LINE — a one-line declaration, and
    // the dominant shape in JSON/markdown where `"key": value` is both the container and
    // the name — the enclosing parent's `line_start` EQUALS the child token's line, so
    // the parent itself is the top-ranked candidate and wins its own `contains` edge.
    // Measured on the production index: all 672 cyclic `contains` rows had
    // `line_number = source.line_start` (672 of 672), every one of them a single-line
    // property/variable. `contains` is an anti-symmetric relation, so a self-bind is
    // never "a different but defensible answer" — it is always wrong.
    //
    // The guard is a candidate predicate rather than a post-check so the SECOND-best
    // candidate is still available: skipping the row entirely would throw away a real
    // child just because the parent collided with it.
    const SELF_EXCLUSION = "s.id <> ? "
    const sameFileBest = rawDb.prepare(`
      SELECT s.id FROM brain_symbol s
       WHERE s.project_id = ? AND s.name = ? AND s.file_id = ? AND ${SELF_EXCLUSION}
       ORDER BY (s.line_start = ?) DESC, COALESCE(s.is_declaration, 0) ASC, s.id LIMIT 1
    `)
    const projectBest = rawDb.prepare(`
      SELECT s.id FROM brain_symbol s
       WHERE s.project_id = ? AND s.name = ? AND ${SELF_EXCLUSION}
       ORDER BY (s.line_start = ?) DESC, COALESCE(s.is_declaration, 0) ASC, s.id LIMIT 1
    `)
    const resolveAll = rawDb.transaction((rows: ContainsRow[]) => {
      for (const row of rows) {
        const src = row.source_symbol_id
        if (!src) continue
        const fileRow = sourceFile.get(src) as { file_id: string } | undefined
        let pick = fileRow?.file_id
          ? (sameFileBest.get(row.project_id, row.target_external, fileRow.file_id, src, row.line_number) as { id: string } | undefined)
          : undefined
        if (!pick) pick = projectBest.get(row.project_id, row.target_external, src, row.line_number) as { id: string } | undefined
        if (pick) applyTarget.run(pick.id, row.rel_id)
      }
    })
    resolveAll(containsRows)
  }
  return containsRows.length
}

/**
 * Module locality from the STORE's own file census.
 *
 * Mirrors the analyzer's rule (`real-python-analyzer.ts`, `projectModuleLocalityOf`) but reads
 * `brain_file` instead of a parse-time project index — because on an incremental run the parse-time
 * index only holds the files that run touched, while the store holds every file the project has
 * ever indexed. The verdict is therefore at least as strong as the analyzer's and strictly stronger
 * on an incremental run.
 *
 * `"project-local"` when a dotted module names a path suffix of an indexed file (`a` -> `a.py`,
 * `pkg.mod` -> `pkg/mod.py`, `pkg` -> `pkg/__init__.py`). `"unknown"` when only a bare stem or
 * directory matches (unproven). `"third-party"` otherwise.
 */
/**
 * The first index at which `text` contains either of two single characters, or -1.
 *
 * A character scan rather than a regular expression, matching this file's existing idiom
 * (`real-python-analyzer.ts` records the same choice for its backslash normalisation: the
 * fleet's no-regex rule counts literals per analyzer, and a one- or two-character test needs
 * none). Both callers here split a QUALIFIED SPELLING — `ida/ref-target-clj`,
 * `a:ref_target_erlang/1` — at whichever separator appears, and `-1` must mean "no separator"
 * rather than "position zero", which is why the check is `>= 0` at one site and `> 0` at the
 * other: a spelling STARTING with a separator has no qualifier in front of it.
 */
function firstIndexOfEither(text: string, a: string, b: string): number {
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === a || ch === b) return i
  }
  return -1
}

function storeModuleVerdict(
  paths: string[],
  declaredModules: Iterable<string> = [],
): (module: string) => "project-local" | "third-party" | "unknown" {
  // MODULE SYMBOLS ARE EVIDENCE THE PATH CENSUS CANNOT SEE. A clojure `(ns ida)` in `a.clj`
  // declares a symbol literally named `ida`, and nothing in the file's PATH says so — the file is
  // `a.clj`. Without this set the verdict answered `unknown` for `ida`, the external claim
  // survived, and the row stayed refused. Measured on the clojure lane: `references ida` bound in
  // the refreshed world and refused `refused-external-claim` in a full index of the same source.
  const moduleNames = new Set<string>()
  for (const name of declaredModules) {
    const n = String(name ?? "")
    if (n.length > 0) moduleNames.add(n)
  }
  const normalized: string[] = []
  const stems = new Set<string>()
  const dirSegments = new Set<string>()
  for (const raw of paths) {
    let m = ""
    for (let i = 0; i < raw.length; i++) m += raw[i] === "\\" ? "/" : raw[i]
    if (m.length === 0) continue
    normalized.push(m)
    const slash = m.lastIndexOf("/")
    const base = slash >= 0 ? m.slice(slash + 1) : m
    const dot = base.lastIndexOf(".")
    if (dot > 0) {
      const stem = base.slice(0, dot)
      if (stem.length > 0) stems.add(stem)
    }
    if (slash > 0) {
      const dir = m.slice(0, slash)
      const dSlash = dir.lastIndexOf("/")
      dirSegments.add(dSlash >= 0 ? dir.slice(dSlash + 1) : dir)
    }
  }
  // EXTENSION-AGNOSTIC ON PURPOSE. The first version of this test listed python's extensions,
  // because python was the lane that motivated it — and it then could not see `a.clj` or `A.h`,
  // which are exactly the imports r1 needs to accept as evidence. A module identity is the file's
  // path WITHOUT its extension, so the test strips the extension and compares paths; that is
  // correct for every lane instead of for one.
  const stemOf = (p: string): string => {
    const slash = p.lastIndexOf("/")
    const base = slash >= 0 ? p.slice(slash + 1) : p
    const dot = base.lastIndexOf(".")
    if (dot <= 0) return p
    return p.slice(0, p.length - (base.length - dot))
  }
  // A SPECIFIER MAY NAME A FILE RATHER THAN A DOTTED MODULE. `#import "A.h"` (objective-c) and
  // `require "./a"` name a FILE, so the dotted-segment walk above can never match them — it turns
  // `A.h` into the suffix `A/h`. Compare against the project's real paths first, both in full and
  // by basename, which is what those lands actually write.
  const byFullPath = new Set<string>()
  const byBasename = new Set<string>()
  for (const p of normalized) {
    byFullPath.add(p)
    const slash = p.lastIndexOf("/")
    byBasename.add(slash >= 0 ? p.slice(slash + 1) : p)
  }
  const namesAnIndexedFile = (spec: string): boolean => {
    if (byFullPath.has(spec) || byBasename.has(spec)) return true
    const cleaned = spec.startsWith("./") ? spec.slice(2) : spec
    if (cleaned !== spec && (byFullPath.has(cleaned) || byBasename.has(cleaned))) return true
    return false
  }
  const hasPathSuffix = (suffix: string): boolean => {
    for (const p of normalized) {
      const stem = stemOf(p)
      if (stem === suffix || stem.endsWith(`/${suffix}`)) return true
      // `pkg/__init__` IS the module `pkg` (python), and `pkg/mod.py` IS `pkg.mod`.
      if (stem.endsWith(`/${suffix}/__init__`)) return true
    }
    return false
  }
  return (module: string): "project-local" | "third-party" | "unknown" => {
    const m = String(module ?? "").trim()
    if (m === "") return "unknown"
    // Checked BEFORE the leading-dot refusal: `./A.h` is a relative FILENAME, not a relative
    // module path, and returning `unknown` for it is what kept objective-c's own header out of
    // the evidence set.
    if (namesAnIndexedFile(m)) return "project-local"
    if (m.startsWith(".")) return "unknown"
    // A DECLARED MODULE SYMBOL OF THAT EXACT NAME is proof this project defines the module.
    if (moduleNames.has(m)) return "project-local"
    const segments = m.split(".").filter((seg) => seg.length > 0)
    if (segments.length === 0) return "unknown"
    // A SINGLE-SEGMENT MODULE IS THE WHOLE SUFFIX. The analyzer had a 2-segment floor here and it
    // marked every top-level module (`from a import x`) as unproven, which is the same defect this
    // function's sibling fix records; the floor is the segment count, minimum one.
    const floor = segments.length === 1 ? 1 : 2
    for (let k = segments.length; k >= floor; k--) {
      if (hasPathSuffix(segments.slice(segments.length - k).join("/"))) return "project-local"
    }
    const root = segments[0]!
    if (stems.has(root) || dirSegments.has(root)) return "unknown"
    return "third-party"
  }
}

/**
 * REFUTE AN EXTERNAL CLAIM THE STORE CAN DISPROVE.
 *
 * THE DEFECT (measured 2026-12-17, m65's python lane). A call to a symbol the project declares in
 * its own file was stored as EXTERNAL and never bound:
 *
 *   calls | target_external: ref_target_py | isExternalTarget: true
 *         | externalReason: "imported-name" | bindingPolicy: "refused-external-claim"
 *
 * `ref_target_py` lives in `a.py`, which this project indexes.
 *
 * WHY THE ANALYZER GOT IT WRONG, AND WHY IT CANNOT ALWAYS KNOW BETTER. The python lane suppresses
 * the stamp only when `projectModuleVerdict(specifier)` is `project-local`, and that verdict needs
 * a COMPLETE parse-time project index. An incremental run builds one from the files it was handed,
 * so the verdict answers `unknown` — honest for what that run could see, and `unknown` does not
 * suppress. `parallel-indexer.ts` records the trade-off deliberately: a second discovery pass would
 * have to re-implement `.bbignore` and `.git` boundaries, and duplicating that is worse than an
 * under-enriched incremental run. That reasoning is about the ANALYZER and it is right.
 *
 * WHAT CHANGED IS THAT THE STORE CAN NOW PROVE IT. The analyzer lacked the evidence; the store has
 * it — `brain_file` holds every indexed path, so a module named by a specifier can be tested for
 * project locality without a parse. `brain_import.is_external` is NOT used as the evidence because
 * it is written by the same partial run and carries the same wrong answer (measured: `a` reads
 * `is_external = 1` on the incremental path and `0` on the full one).
 *
 * WHAT THIS DOES **NOT** DO. It never invents a target. It clears only the external MARKER, so the
 * row becomes an ordinary unresolved row that every resolution arm may then examine — and if no arm
 * can bind it, it stays unresolved, which is the honest state. It acts only on an unambiguous
 * `project-local` verdict: `unknown` leaves the claim alone, because a claim may not be refuted by
 * absence of proof.
 */
export function refuteUnprovableExternalClaims(
  rawDb: { run(sql: string, params?: any[]): { changes?: number } | undefined; prepare: (sql: string) => any },
  projectId: string,
): { examined: number; refuted: number } {
  const claimed = rawDb
    .prepare(
      // A CLAIM MAY CARRY NO SPECIFIER, and requiring one skipped the rows that needed this most.
      // Solidity's `LibRef.refTargetSol` arrives after a bounded refresh as `refTargetSol` with
      // `isExternalTarget: true` and NO `externalSpecifier` — there is no specifier to test, so the
      // claim was never examined and the row stayed refused. For those the test is the LEAF itself:
      // when the project declares exactly one symbol of that name, in the target's own file, the
      // name is not evidence of anything external.
      // `target_symbol_id IS NULL` IS NOT PART OF THE QUESTION, and requiring it made this pass
      // a no-op on the full path. The claim is what the gates judge, and the gate that refuses
      // `refused-external-claim` only ever looks at rows that are still BOUND — so by the time the
      // row became the gate's business it had a target, this query could not see it, and the claim
      // the store disproves was left standing. Measured: the same function applied directly to a
      // full-index store refuted 4 of 4 on clojure and 2 of 2 on powershell, while the pipeline
      // refuted none of them.
      //
      // Clearing the marker on a bound row is safe by construction: this pass edits metadata only
      // and never touches `target_symbol_id`, so a binding the gate might have withdrawn is not
      // created or destroyed here — the only thing removed is a claim the store can disprove.
      `SELECT r.id AS id,
              json_extract(COALESCE(r.metadata, '{}'), '$.externalSpecifier') AS spec,
              json_extract(COALESCE(r.metadata, '{}'), '$.isStdlib') AS is_stdlib,
              r.target_external AS te,
              (SELECT sf.relative_path FROM brain_symbol ss JOIN brain_file sf ON sf.id = ss.file_id WHERE ss.id = r.source_symbol_id LIMIT 1) AS src_path
         FROM brain_relationship r
        WHERE r.project_id = ?
          AND json_extract(COALESCE(r.metadata, '{}'), '$.isExternalTarget') = 1`,
    )
    .all(projectId) as Array<{ id: string; spec: string | null; is_stdlib: number | null; te: string | null; src_path: string | null }>
  if (claimed.length === 0) return { examined: 0, refuted: 0 }

  const paths = (rawDb
    .prepare(`SELECT relative_path AS p FROM brain_file WHERE project_id = ?`)
    .all(projectId) as Array<{ p: string | null }>)
    .map((r) => String(r.p ?? ""))
    .filter((p) => p.length > 0)
  if (paths.length === 0) return { examined: claimed.length, refuted: 0 }

  const declaredModules = (rawDb
    .prepare(`SELECT name AS n FROM brain_symbol WHERE project_id = ? AND symbol_type = 'module'`)
    .all(projectId) as Array<{ n: string | null }>)
    .map((r) => String(r.n ?? ""))
    .filter((n) => n.length > 0)
  const verdict = storeModuleVerdict(paths, declaredModules)
  const clear = rawDb.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(
              json_remove(
                json_remove(
                  json_remove(COALESCE(metadata, '{}'), '$.isExternalTarget'),
                  '$.externalReason'),
                '$.externalProof'),
              '$.externalClaimRefuted',
              'the specifier names a module this project indexes (brain_file census), so the analyzer''s external claim is contradicted by the store''s own file evidence')
      WHERE id = ?`,
  )
  // The DECLARATIONS, for the no-specifier shape: a leaf the project declares exactly once is
  // project code whatever the analyzer's partial view concluded.
  const declsByName = new Map<string, number>()
  for (const d of rawDb
    .prepare(`SELECT name AS n FROM brain_symbol WHERE project_id = ?`)
    .all(projectId) as Array<{ n: string | null }>) {
    const n = String(d.n ?? "")
    if (n.length === 0) continue
    declsByName.set(n, (declsByName.get(n) ?? 0) + 1)
  }
  const normalizedSet = new Set<string>()
  for (const raw of paths) {
    let m = ""
    for (let i = 0; i < raw.length; i++) m += raw[i] === "\\" ? "/" : raw[i]
    if (m.length > 0) normalizedSet.add(m)
  }
  const leafOf = (spelling: string): string => {
    const cut = firstIndexOfEither(spelling, "/", ":")
    return cut >= 0 ? spelling.slice(cut + 1) : spelling
  }
  // ── PYTHON RELATIVE IMPORT (R4, PY-R4-02): a PEP 328 specifier is PROJECT-LOCAL when the
  //   module it names exists beside the importer ─────────────────────────────────────────────
  //
  // `from .Nodes import Node` in `Cython/Compiler/ExprNodes.py` carries
  // `externalSpecifier: ".Nodes"` and the analyzer's external claim, but `.Nodes` is the sibling
  // `Cython/Compiler/Nodes.py`, which this project indexes. `storeModuleVerdict` returns
  // `unknown` for EVERY leading-dot specifier (by rule: a dot is a relative module path), so the
  // claim survived and Node(+ its 4864 sibling `member-read`-shaped rows) stayed refused.
  // PEP 328: one leading dot is the importer's package, each further dot climbs one, dots in the
  // module part are separators. The claim is refuted only when the computed file or package
  // exists in the project's own `brain_file` census — a relative module that is NOT indexed
  // stays claimed (an honest external).
  const relModuleInProject = (spec: string, srcPath: string | null): boolean => {
    if (!spec.startsWith(".") || !srcPath) return false
    const clean = srcPath.replace(/\\/g, "/")
    const dots = spec.length - spec.replace(/^\.+/, "").length
    if (dots <= 0) return false
    const rest = spec.slice(dots)
    const parts = clean.includes("/") ? clean.slice(0, clean.lastIndexOf("/")).split("/").filter(Boolean) : []
    for (let i = 1; i < dots; i++) {
      if (parts.length === 0) return false
      parts.pop()
    }
    const base = [...parts, ...(rest ? rest.split(".") : [])].join("/")
    if (base.length === 0) return false
    const field = normalizedSet
    return field.has(`${base}.py`) || field.has(`${base}/__init__.py`)
  }
  let refuted = 0
  for (const row of claimed) {
    // TS-B3-002: a row the ANALYZER marked stdlib (`path`/`node:fs`/... from its pinned builtin
    // table) is not a name coincidence — a Node stdlib import has no relative specifier, so it
    // falls into the leaf branch below and a same-named project declaration would "refute" it,
    // then the name arms bind `path:join` to that unrelated `join`. The analyzer's isStdlib is
    // the stronger evidence and is never refuted here.
    if (Number(row.is_stdlib ?? 0) === 1) continue
    const spec = String(row.spec ?? "")
    if (spec.length > 0) {
      // A PEP 328 relative specifier resolves against the IMPORTER's package; the generic
      // verdict refuses every leading-dot spec as `unknown`, so it is handled here.
      if (spec.startsWith(".")) {
        if (!relModuleInProject(spec, row.src_path ?? null)) continue
      } else if (verdict(spec) !== "project-local") continue
    } else {
      // No specifier: the leaf must name exactly ONE project declaration.
      const leaf = leafOf(String(row.te ?? ""))
      if (leaf.length === 0 || (declsByName.get(leaf) ?? 0) !== 1) continue
    }
    refuted += Number((clear.run(row.id) as any)?.changes ?? 0)
  }
  return { examined: claimed.length, refuted }
}

export function declareAnalyzerAssertedExternals(
  rawDb: {
    prepare: (sql: string) => {
      get: (...p: any[]) => any
      run: (...p: any[]) => { changes?: number } | undefined
    }
  },
  projectId: string,
): { declared: number; scanned: number; leftDeclared: number } {
  const scanned = Number(
    (
      rawDb
        .prepare(
          `SELECT count(*) AS n FROM brain_relationship
            WHERE project_id = ? AND target_symbol_id IS NULL
              AND json_extract(COALESCE(metadata, '{}'), '$.analyzerAssertedExternal') = 1
              AND json_extract(COALESCE(metadata, '{}'), '$.isExternalTarget') IS NOT 1`,
        )
        .get(projectId) as any
    )?.n ?? 0,
  )
  if (scanned === 0) return { declared: 0, scanned: 0, leftDeclared: 0 }

  const res = rawDb.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(COALESCE(metadata, '{}'),
              '$.isExternalTarget', 1,
              '$.externalReason', COALESCE(json_extract(COALESCE(metadata, '{}'), '$.externalReason'), 'analyzer-asserted-relationship-isExternal'),
              '$.externalProof', 'the analyzer asserted isExternal on the RELATIONSHIP object, where the store never read it; every resolution arm has since examined this row and bound no project declaration of this spelling, so the assertion is the only remaining evidence and is recorded rather than discarded',
              '$.bindingPolicy', COALESCE(json_extract(COALESCE(metadata, '{}'), '$.bindingPolicy'), 'declared-external'))
      WHERE project_id = ? AND target_symbol_id IS NULL
        AND json_extract(COALESCE(metadata, '{}'), '$.analyzerAssertedExternal') = 1
        AND json_extract(COALESCE(metadata, '{}'), '$.isExternalTarget') IS NOT 1
        AND NOT EXISTS (
          SELECT 1 FROM brain_symbol bs
           WHERE bs.project_id = brain_relationship.project_id
             AND bs.name = brain_relationship.target_external)`,
  ).run(projectId)
  const declared = Number((res as any)?.changes ?? 0)
  return { declared, scanned, leftDeclared: scanned - declared }
}

/**
 * P0-2 binding gates — the ONE refusal pass shared by every resolution arm.
 * Runs after the resolution strategies and BEFORE the cross-language marker, so
 * a refused binding can neither be traversed nor labelled cross-language.
 * Leaves the target unresolved (the analyzer's own declared limitation).
 */
export function applyP02BindingGates(
  rawDb: { run(sql: string): { changes?: number } | undefined },
  projectId: string,
): { unbound: number } {
  if (!P02_BINDING_POLICY.enabled) return { unbound: 0 }
  const nonCode = p02NonCodeSqlList()
  // AB-15 (Fix 1a, SECOND SITE): a refusal must clear the basis it overrides.
  //
  // Fix 1a taught the WITHDRAWAL path (`member-owner-resolution.ts`) to write both halves of what
  // it did — drop `bindingBasis`, name the cause in `bindingPolicy`. It did not touch THIS site, and
  // that is the campaign's most repeated defect shape: a fix that landed at one of N sites.
  //
  // Here the refusal only ADDED a policy tag. So a row that had been bound by, say, `r2-bare-name`
  // and was then refused still carried `bindingBasis: "r2-bare-name"` with `target_symbol_id NULL` —
  // the store saying "this is how I chose the binding" about a row it had just un-bound. Measured on
  // a fresh .corpus/lodash index: **573 rows** in exactly that state, spread over
  // `refused-external-claim` (481) and `refused-non-code-target-language` (131), plus the
  // `declared-external-import` rows Fix 2 writes (24), which have no target by construction.
  //
  // `json_remove` is the counterpart of Fix 1a's `json_remove(..., '$.bindingBasis')`: the basis
  // describes a binding that is gone, so keeping it makes the one column every audit filters on
  // lie. A later successful binding rewrites the basis, so nothing is lost that a re-bind needs.
  const tag = (reason: string) =>
    `metadata = json_set(json_remove(COALESCE(metadata, '{}'), '$.bindingBasis'), '$.bindingPolicy', '${reason}')`
  // ── NESTED-TYPE GUARD, MATERIALISED ONCE (performance). ──────────────────
  //
  // Two statements below carry a NOT EXISTS guard that asks whether a project
  // symbol name appears as an INTERIOR segment of the row's imported specifier:
  // `LIKE '%.' || pfx.name || '.%'`. Written as a correlated subquery it runs
  // the leading-wildcard LIKE against EVERY symbol (327k) for EVERY candidate
  // row (20,658 on this repository's store), and it also re-executes
  // json_extract(metadata) per row — measured >10 minutes on the 7k-file
  // reference store, the second stall of the cross-language/post-index path.
  // The specifier set is small and fixed (82 distinct on this store), so the
  // guard is computed ONCE in JS against the distinct specifiers and both
  // statements test membership in the result. Semantics are identical: a
  // NULL/missing specifier matches no row, and a specifier matching an interior
  // symbol name is excluded exactly as before.
  // (SQLite's LIKE is case-insensitive for ASCII, so compare lowercased.)
  //
  // A caller whose RawDb has no `prepare` (the test shim, or a bare `run(sql)`
  // handle) keeps the ORIGINAL correlated guard: this optimisation must not
  // change behaviour for such a caller, so the guard text is selected once.
  const canPrecompute = typeof (rawDb as any).prepare === "function"
  const blockedSpecs = new Set<string>()
  if (canPrecompute) {
    const rawDbAny = rawDb as any
    const specRows = rawDbAny
      .prepare(
        `SELECT DISTINCT json_extract(metadata, '$.importedBinding.specifier') AS spec
           FROM brain_relationship
          WHERE project_id = ?
            AND json_extract(metadata, '$.importedBinding') IS NOT NULL`,
      )
      .all(projectId) as Array<{ spec: string | null }>
    const specs = specRows
      .map((r) => r.spec)
      .filter((s): s is string => typeof s === "string" && s !== "")
    if (specs.length > 0) {
      const symbolNames = rawDbAny
        .prepare(
          `SELECT DISTINCT name FROM brain_symbol
            WHERE project_id = ? AND length(name) > 0`,
        )
        .all(projectId) as Array<{ name: string }>
      // LIKE is case-insensitive for ASCII; lower both sides to match.
      const lowerNames = symbolNames
        .map((r) => String(r.name).toLowerCase())
        .filter((n) => n.length > 0)
      // A LIKE pattern is built from the symbol name, so `%` and `_` inside a
      // name are wildcards; honour that so the materialised verdict is the same
      // predicate the correlated form evaluated.
      const likePattern = (name: string): RegExp =>
        new RegExp("\\." + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".") + "\\.", "i")
      const patterns = lowerNames.map((n) => likePattern(n))
      for (const s of specs) {
        const low = s.toLowerCase()
        // The guard checks for a segment-bounded interior match: ".<name>."
        for (const re of patterns) {
          if (re.test(low)) {
            blockedSpecs.add(low)
            break
          }
        }
      }
    }
  }
  // ── PYTHON RELATIVE-IMPORT SPECIFIERS THAT RESOLVE TO A PROJECT FILE (R4, PY-R4-02) ──────
  //
  // The external-claim gates below exclude JS relative specifiers by spelling (`./%`, `../%`,
  // `/%`). PYTHON relative imports are spelled with LEADING DOTS only (`.Nodes`, `..Compiler.Main`)
  // and are excluded by none of them, so a PEP 328 import of a project module was read as an
  // EXTERNAL dependency: measured on Cython, `from .Nodes import Node` in
  // `Cython/Compiler/ExprNodes.py` (the sibling `Cython/Compiler/Nodes.py` exists) became
  // `declared-external-import`, `externalSpecifier: ".Nodes"`, and the 4,864 sibling
  // `member-read` rows stayed refused. Materialise the ROW IDS whose relative specifier resolves
  // to a project file, by the same PEP 328 arithmetic, and exclude exactly those rows from the
  // external-claim gates. A relative specifier whose module is NOT indexed stays external.
  const pyLocalRelRows = new Set<string>()
  if (canPrecompute && typeof (rawDb as any).prepare === "function") {
    try {
      const relRows = (rawDb as any)
        .prepare(
          `SELECT r.id AS id, json_extract(COALESCE(r.metadata, '{}'), '$.importedBinding.specifier') AS spec,
                  json_extract(COALESCE(r.metadata, '{}'), '$.externalSpecifier') AS espec,
                  (SELECT sf.relative_path FROM brain_symbol ss JOIN brain_file sf ON sf.id = ss.file_id WHERE ss.id = r.source_symbol_id LIMIT 1) AS src
             FROM brain_relationship r
            WHERE r.project_id = ?
              AND COALESCE(json_extract(r.metadata, '$.importedBinding.specifier'), '') LIKE '.%'`,
        )
        .all(projectId) as Array<{ id: string; spec: string | null; espec: string | null; src: string | null }>
      if (relRows.length > 0) {
        const filePaths = (rawDb as any)
          .prepare(`SELECT relative_path AS p FROM brain_file WHERE project_id = ?`)
          .all(projectId) as Array<{ p: string | null }>
        const pathSet = new Set(filePaths.map((r: any) => String(r.p ?? "").replace(/\\/g, "/")).filter(Boolean))
        for (const r of relRows) {
          const spec = String(r.spec ?? "")
          const src = String(r.src ?? "").replace(/\\/g, "/")
          if (!spec.startsWith(".") || !src) continue
          const dots = spec.length - spec.replace(/^\.+/, "").length
          const rest = spec.slice(dots)
          const parts = src.includes("/") ? src.slice(0, src.lastIndexOf("/")).split("/").filter(Boolean) : []
          let ok = true
          for (let i = 1; i < dots; i++) {
            if (parts.length === 0) { ok = false; break }
            parts.pop()
          }
          if (!ok) continue
          const base = [...parts, ...(rest ? rest.split(".") : [])].join("/")
          if (base.length === 0) continue
          if (pathSet.has(`${base}.py`) || pathSet.has(`${base}/__init__.py`)) pyLocalRelRows.add(String(r.id))
        }
      }
    } catch {
      /* a store without the expected columns: no Python relative rows to exempt */
    }
  }
  rawDb.run(`CREATE TEMP TABLE IF NOT EXISTS _p02_py_local_rel (id TEXT PRIMARY KEY)`)
  rawDb.run(`DELETE FROM _p02_py_local_rel`)
  if (pyLocalRelRows.size > 0 && canPrecompute) {
    const insPyRel = (rawDb as any).prepare(`INSERT OR IGNORE INTO _p02_py_local_rel (id) VALUES (?)`)
    for (const id of pyLocalRelRows) insPyRel.run(id)
  }
  const pyLocalRelGuardSql = `NOT EXISTS (SELECT 1 FROM _p02_py_local_rel b WHERE b.id = brain_relationship.id)`
  rawDb.run(`CREATE TEMP TABLE IF NOT EXISTS _p02_blocked_spec (s TEXT PRIMARY KEY)`)
  rawDb.run(`DELETE FROM _p02_blocked_spec`)
  if (blockedSpecs.size > 0 && canPrecompute) {
    const insBlocked = (rawDb as any).prepare(`INSERT OR IGNORE INTO _p02_blocked_spec (s) VALUES (?)`)
    for (const s of blockedSpecs) insBlocked.run(s)
  }
  // The guard body used by both statements: the materialised membership test on
  // a handle that can prepare queries, the original correlated guard otherwise.
  const blockedGuardSql = canPrecompute
    ? `NOT EXISTS (
         SELECT 1 FROM _p02_blocked_spec b
         WHERE b.s = lower(json_extract(COALESCE(brain_relationship.metadata, '{}'), '$.importedBinding.specifier'))
       )`
    : `NOT EXISTS (
         SELECT 1 FROM brain_symbol pfx
         WHERE pfx.project_id = '${projectId}'
           AND length(pfx.name) > 0
           AND json_extract(COALESCE(brain_relationship.metadata, '{}'), '$.importedBinding.specifier')
               LIKE '%.' || pfx.name || '.%'
       )`
  const statements = [
    // 0. A MARKER DESCRIBES A REFUSAL, SO IT MUST NOT SURVIVE A RE-BINDING.
    //
    // The gates run at the END of the deferred resolution pass, but the pass itself
    // re-binds rows (the linear plan rewrites target_symbol_id), and an incremental index
    // can resolve a row after an earlier run's refusal. Nothing cleared the marker on a
    // successful binding, so a bound row could still say `refused-cross-language-leaf` —
    // measured on the live SampleApp index as 5,214 rows whose census reading said "the
    // gate is refused and the resolver ignored it", when the truth was "an earlier run
    // refused this name, a later run bound a different symbol, and the label stayed".
    // A marker that can describe a row it does not apply to is worse than no marker: it
    // makes the one instrument that attributes cross-language defects report a machinery
    // failure that is not there. Every row that still holds a target when this pass starts
    // has been bound since the marker was written, so the marker is stale by construction;
    // the pass re-tags everything it refuses below.
    `UPDATE brain_relationship
     SET metadata = json_remove(metadata, '$.bindingPolicy')
     WHERE project_id = '${projectId}' AND target_symbol_id IS NOT NULL
       AND json_extract(metadata, '$.bindingPolicy') IS NOT NULL`,
    // 1. A target in a structural-key language (YAML key, Makefile target, JSON
    //    property, Markdown word) is never a call/use/import target — the same
    //    vocabulary analysis-exclusions.ts already declares has no callers.
    //
    //    L-2: THIS GATE MUST NOT APPLY TO `contains`. A JSON object containing its
    //    child key, or a Markdown heading containing its subheading, is a STRUCTURAL
    //    fact about that file — the nesting the analyzer actually parsed — not a name
    //    lookup that might have landed on a structural-key symbol by coincidence. The
    //    gate's premise ("this vocabulary has no callers") is true and irrelevant here:
    //    nothing is being called.
    //
    //    Measured on this project's live store: 117,897 `contains` rows carried
    //    `refused-non-code-target-language`, leaving 118,056 of 153,733 containment
    //    edges dangling — 76.8% of the type, with json (92,076) and markdown (24,832)
    //    accounting for all but a thousand. Every one of those is a same-file parent ->
    //    child edge whose two endpoints the analyzer created together, so there is no
    //    coincidence to guard against. Refusing them deletes real structure from the
    //    graph and leaves the containment half of it empty.
    //
    //    The remaining types keep the gate unchanged: the guard exists for calls, uses,
    //    imports and the rest, and for those it is still right.
    //    L-2b (2026-12-06, data-languages lane): THE SAME EXEMPTION IS OWED TO ANY EDGE
    //    WHOSE TWO ENDPOINTS LIVE IN ONE FILE, not just to `contains`.
    //
    //    L-2 scoped this gate by relationship TYPE, and that fixed 117,897 containment rows.
    //    But the premise it states — "this vocabulary has no callers", i.e. a name in a
    //    structural-key language cannot be the thing an edge means — is a claim about a NAME
    //    COINCIDENCE, and there is no coincidence when the analyzer emitted both endpoints from
    //    the same document it parsed. Measured on the live store: **115 non-contains edges were
    //    refused while their target's `qualified_name` is declared in the SOURCE'S OWN FILE** —
    //    json 79, xml 12, scss 5, css 4, markdown 3, svelte 3, vue 3, html 2, toml 2, yaml 2.
    //    Example: `package.json` emits `npm run build` as a `calls` edge whose target
    //    `package.scripts.build` is the literal `qualified_name` of a symbol in that same file,
    //    46/46 of its `calls` rows and 24/24 of its `uses` rows. Nulling those deletes a real
    //    intra-document fact, exactly as L-2 found for containment.
    //
    //    The gate still fires for the population it exists for: an edge whose non-code target
    //    lives in a DIFFERENT file, where a name match really could be a coincidence.
    //    This cannot resurrect a wrong binding: the exemption only applies where the target is
    //    already a stored symbol in the same file as the source, which is a fact the store holds.
    `UPDATE brain_relationship
     SET target_symbol_id = NULL, is_cross_file = 0, is_cross_language = 0,
         ${tag("refused-non-code-target-language")}
     WHERE project_id = '${projectId}' AND target_symbol_id IS NOT NULL
       AND relationship_type <> 'contains'
       AND EXISTS (
         SELECT 1 FROM brain_symbol ts JOIN brain_file tf ON tf.id = ts.file_id
         WHERE ts.id = brain_relationship.target_symbol_id
           AND lower(COALESCE(tf.language, '')) IN (${nonCode}))
       AND NOT EXISTS (
         SELECT 1 FROM brain_symbol ss
         JOIN brain_symbol ts2 ON ts2.id = brain_relationship.target_symbol_id
         WHERE ss.id = brain_relationship.source_symbol_id
           AND ts2.file_id = ss.file_id)`,
    // 2. The analyzer's own external claim: a stdlib/module-path target, an
    //    external target, a package-qualified leaf whose owner is not resolved
    //    per file, or a property/field access. Binding any of these by name is
    //    the L-1 defect (errors.New -> session.New; _ref.main -> package main).
    //
    //    `importedBinding` BELONGS IN THIS LIST AND WAS MISSING (ledger R12). The
    //    TypeScript analyzer already stamps an edge whose callee it has PROVEN to be a
    //    binding imported from another module — the metadata is `importedBinding:
    //    {specifier:"fs", binding:"readdirSync"}` — and nothing read it. The name
    //    resolver then bound those calls to whatever project symbol shared the leaf,
    //    and import BINDINGS are stored as `symbol_type='constant'` symbols owned by the
    //    IMPORTING file, so a call in file A landed on the binding constant that file B
    //    created for its own import. Measured on the code-only index: 13,179 edges carry
    //    `importedBinding` yet are bound cross-file, of which 11,807 are `calls` at
    //    confidence 0.9 with `bindingBasis` null — the single largest block of surviving
    //    false bindings, and the reason `calls` reads 20.1% after the honest changes
    //    removed the 241k rows the old pass invented. The claim is emitted by the
    //    analyzer from the import graph itself, so it is evidence, not inference; a row
    //    that carries it and crosses a file boundary is refused here.
    //    THE TAG MUST NAME THE PREDICATE THAT FIRED (fix 1b, 2026-12-06). This statement used to
    //    tag EVERY row it refused `refused-external-claim`, including the rows the LAST disjunct
    //    caught — `isFieldAccess = 1`, which is a property READ (`this.length`), not an external
    //    claim at all. Measured on the live store: **6,048 rows carried
    //    `refused-external-claim` while carrying NO external evidence whatsoever** — no
    //    `isStdlib`, no `isExternalTarget`, no `importedBinding`, no `isPackageQualified`. Their
    //    only evidence is that the target is a field read, and 937 of them name a symbol declared
    //    EXACTLY ONCE in this project, so "external" is not merely imprecise, it is false.
    //
    //    A marker that misnames its cause is the same defect class as a withdrawal that kept its
    //    `bindingBasis`: it makes the one column every audit filters on describe something the row
    //    is not. The predicate is unchanged — refusing a field access by name is still right,
    //    because a field read carries no declaration identity — but the two refusals are now two
    //    statements, each naming what it actually found.
    `UPDATE brain_relationship
     SET target_symbol_id = NULL, is_cross_file = 0, is_cross_language = 0,
         ${tag("refused-external-claim")}
     WHERE project_id = '${projectId}' AND target_symbol_id IS NOT NULL
       AND (json_extract(metadata, '$.isStdlib') = 1
            OR json_extract(metadata, '$.isExternalTarget') = 1
            OR (json_extract(metadata, '$.importedBinding') IS NOT NULL
                AND COALESCE(json_extract(metadata, '$.importedBinding.specifier'), '') NOT LIKE './%'
                AND COALESCE(json_extract(metadata, '$.importedBinding.specifier'), '') NOT LIKE '../%'
                AND COALESCE(json_extract(metadata, '$.importedBinding.specifier'), '') NOT LIKE '/%'
                -- A NODE SUBPATH IMPORT (#client/constants from package.json#imports) is a
                -- project-internal specifier, not an external module: the external-claim statement
                -- below already excludes '#%' for the same reason (JA-050, 2026-12-27). Treating it
                -- as external refused every bare read bound through such an import.
                AND COALESCE(json_extract(metadata, '$.importedBinding.specifier'), '') NOT LIKE '#%'
                -- PYTHON relative import that resolves to a project file (R4): .Nodes is not
                -- ./x spelled differently, and it is not external either when the sibling module exists.
                AND ${pyLocalRelGuardSql})
            -- JAVA-W4-L-006 (2026-12-29): a receiverImport row ({specifier, binding}) is the
            -- same imported-binding claim in RECEIVER position — the receiver's type is imported
            -- from an external specifier, so a same-named project member must not be bound to it
            -- (JLS 6.4.1 shadowing). Mirrors the importedBinding disjunct above.
            OR (json_extract(metadata, '$.receiverImport') IS NOT NULL
                AND COALESCE(json_extract(metadata, '$.receiverImport.specifier'), '') NOT LIKE './%'
                AND COALESCE(json_extract(metadata, '$.receiverImport.specifier'), '') NOT LIKE '../%'
                AND COALESCE(json_extract(metadata, '$.receiverImport.specifier'), '') NOT LIKE '/%'
                AND COALESCE(json_extract(metadata, '$.receiverImport.specifier'), '') NOT LIKE '#%')
            OR (json_extract(metadata, '$.isPackageQualified') = 1
                AND COALESCE(json_extract(metadata, '$.bindingBasis'), '') NOT IN ('import-path', 'receiver-type')))`,
    // 1c. THE FIELD-ACCESS REFUSAL, NAMED FOR WHAT IT IS (fix 1b).
    //
    // A property read carries no declaration identity, so it cannot be bound by name — that part
    // of the old gate was right and this statement keeps it. What was wrong is that it was filed
    // under `refused-external-claim`, which asserts something about the target's ORIGIN that
    // `isFieldAccess` says nothing about. Refusing a field read and refusing an external claim are
    // two different findings about two different rows, and only one of them is about externality.
    /**
     * ── A FIELD DECLARED IN THE CALLING FILE IS THE ONE CASE THAT IS PROVABLE ─────────────────
     *
     * MEASURED DEFECT (typescript lane, 2026-12-15): this statement withdrew **152,152 rows that
     * were already BOUND**, and **152,152 of them were SAME-FILE bindings** — 152,116 with the name
     * declared in that very file. Independent verification on an 800-row sample: **800 of 800** have
     * the leaf declared in the source file. Zero cross-file.
     *
     * The comment above was right that a property read "carries no declaration identity" *in
     * general*, and wrong as a universal: when the field is declared in the CALLING file, the
     * binding is the same-file case, which is the ONLY provable case for a member-access row under
     * this campaign's own rule. Withdrawing those does not protect anything — it discards the one
     * class the evidence actually settles.
     *
     * `amdX.ts:37-38` declares `private readonly _defineCalls` and `private _state`; the withdrawn
     * rows were `uses` edges on those fields from `amdX.ts` itself.
     *
     * NARROWED TO CROSS-FILE ONLY: a row is withdrawn only when `is_cross_file = 1` OR when the
     * target's declaring file is not the source's. A same-file field access keeps its binding.
     */
    `UPDATE brain_relationship
     SET target_symbol_id = NULL, is_cross_file = 0, is_cross_language = 0,
         ${tag("refused-field-access")}
     WHERE project_id = '${projectId}' AND target_symbol_id IS NOT NULL
       AND json_extract(metadata, '$.isFieldAccess') = 1
       AND NOT EXISTS (
             SELECT 1 FROM brain_symbol ss
               JOIN brain_symbol ts ON ts.id = brain_relationship.target_symbol_id
              WHERE ss.id = brain_relationship.source_symbol_id
                AND ss.file_id = ts.file_id
           )`,
    // 2b. FIX 2 — A PROVEN EXTERNAL DEPENDENCY IS DECLARED, NOT LEFT LOOKING BROKEN.
    //
    // Gate 2 above refuses a row whose analyzer already PROVED it refers to something outside the
    // project, and refusing to bind it is correct: a `node:fs` import named `readFileSync` must
    // never land on a local `readFileSync` in an unrelated script (the L-1 defect class).
    //
    // But it left the row with NO target and NO external claim, which makes the store say
    // "unresolved" about a row whose own metadata already says where it comes from. Measured on
    // this project's live store at HEAD: **62,119 referential edges** are in exactly that state —
    // 48,354 of them `node:*` builtins the analyzer proved with `isBuiltinModule()` and already
    // stamped `isStdlib`, 13,743 bare package specifiers, and 26 `#…` PATH ALIASES that are
    // PROJECT-LOCAL and are therefore excluded below (a `#ast/*` alias resolves inside this
    // project; declaring it external would be false).
    //
    // The claim is not inferred here — it is already on the row. This statement only stops
    // discarding it: the row keeps `target_symbol_id IS NULL` (nothing in the project is its
    // target) and gains `isExternalTarget = 1`, so the census can count it as a DECLARED
    // dependency instead of a resolution failure. `externalProof` records why, so the claim is
    // auditable rather than asserted.
    //
    // ORDER MATTERS: this runs AFTER gate 2, so it can only re-label rows gate 2 refused; it cannot
    // resurrect a row that is still bound. It is scoped to rows with no target by construction.
    `UPDATE brain_relationship
     SET metadata = json_set(json_remove(COALESCE(metadata, '{}'), '$.bindingBasis'),
           '$.isExternalTarget', 1,
           '$.externalReason', 'imported-from-external-module',
           '$.externalSpecifier', COALESCE(json_extract(COALESCE(metadata, '{}'), '$.importedBinding.specifier'),
                                            json_extract(COALESCE(metadata, '{}'), '$.receiverImport.specifier')),
           '$.externalProof', 'the analyzer proved this binding was imported from a module outside the project''s own space (importedBinding.specifier is neither relative nor a project path alias)',
           '$.bindingPolicy', 'declared-external-import')
     WHERE project_id = '${projectId}' AND target_symbol_id IS NULL
       AND json_extract(metadata, '$.isExternalTarget') IS NOT 1
       AND (json_extract(metadata, '$.importedBinding') IS NOT NULL
            OR json_extract(metadata, '$.receiverImport') IS NOT NULL)
       AND COALESCE(json_extract(metadata, '$.importedBinding.specifier'),
                    json_extract(metadata, '$.receiverImport.specifier'), '') <> ''
       AND COALESCE(json_extract(metadata, '$.importedBinding.specifier'),
                    json_extract(metadata, '$.receiverImport.specifier'), '') NOT LIKE './%'
       AND COALESCE(json_extract(metadata, '$.importedBinding.specifier'),
                    json_extract(metadata, '$.receiverImport.specifier'), '') NOT LIKE '../%'
       AND COALESCE(json_extract(metadata, '$.importedBinding.specifier'),
                    json_extract(metadata, '$.receiverImport.specifier'), '') NOT LIKE '/%'
       AND COALESCE(json_extract(metadata, '$.importedBinding.specifier'),
                    json_extract(metadata, '$.receiverImport.specifier'), '') NOT LIKE '#%'
       -- PYTHON relative import that resolves to a project file (R4): not an external dependency.
       AND ${pyLocalRelGuardSql}
       -- A NESTED-TYPE IMPORT OF PROJECT CODE IS NOT AN EXTERNAL DEPENDENCY.
       --
       -- 'import com.foo.LocalCache.Strength;' names a MEMBER TYPE of a type this project declares.
       -- The specifier is dotted and non-relative, so the shape rules above call it external - but
       -- LocalCache is project code, so its nested Strength is project code too. Java batches an
       -- inner type's import with the ordinary package import, and nothing above asks whether the
       -- OUTER type exists in this project.
       --
       -- Measured by the java lane on Guava: 410 refutable external claims; the flagship is
       -- CacheBuilder.java:33 importing LocalCache.Strength (a project enum) while Strength was
       -- claimed external at 7 lines. A declared-external row is read by bb_graph/bb_impact as a
       -- package dependency, so a false one silently adds edges the project does not have.
       --
       -- The guard asks whether the project declares a symbol named by an INTERIOR segment of the
       -- specifier (neither first nor last) - which is what an inner-type import names.
       -- NOTE: the alias below is 'pfx', not 'outer'. OUTER is a reserved SQL word, and using it
       -- made the ENTIRE statement fail to prepare - the failure read as 'near WHERE', which is
       -- why it looked like a structural problem rather than a naming one.
       AND ${blockedGuardSql}`,
    // 3. An import of a bare module name must not cross a language boundary
    //    (L-2: a Go import of "os" cannot be satisfied by a YAML key). Same-
    //    language bare imports keep their pre-existing behavior — this gate is
    //    about the language jump, not about re-litigating same-file resolution.
    `UPDATE brain_relationship
     SET target_symbol_id = NULL, is_cross_file = 0, is_cross_language = 0,
         ${tag("refused-bare-module-name-import")}
     WHERE project_id = '${projectId}' AND target_symbol_id IS NOT NULL
       AND relationship_type = 'imports' AND target_external IS NOT NULL
       AND instr(target_external, '.') = 0 AND instr(target_external, '/') = 0
       AND instr(target_external, ':') = 0
       AND EXISTS (
         SELECT 1 FROM brain_symbol ss
         JOIN brain_file sf ON sf.id = ss.file_id
         JOIN brain_symbol ts ON ts.id = brain_relationship.target_symbol_id
         JOIN brain_file tf ON tf.id = ts.file_id
         WHERE ss.id = brain_relationship.source_symbol_id
           AND COALESCE(sf.language, '') <> '' AND COALESCE(tf.language, '') <> ''
           AND ${LANG_FAMILY_SF} <> ${LANG_FAMILY_TF})`,
    // 4. NO LABEL BINDS ACROSS LANGUAGES without evidence (an external bridge mechanism
    //    or an import/module path). A declared interop pair is NOT itself evidence; see the
    //    XL-4/XL-10 note on the SQL predicate below.
    //
    //    THE LABEL LIST USED TO BE `imports`/`calls`/`instantiates`, and the exclusion was
    //    not a rule about those three: it was the order the defect was found in. A `uses`
    //    read of `raw.png` cannot be satisfied by a JavaScript file's `png` any more than a
    //    call can, and the gap was measured: 1,028 rows from dart sources alone were bound
    //    by name to another language in `uses`/`renders`/`implements`, stored as
    //    `is_cross_language = 1, bridge_mechanism = name-resolution, confidence 0.5`. The
    //    marker made them look like candidates rather than defects, and the graph traverses
    //    them. The rule is therefore stated over the LABELS THAT NAME A DECLARATION, all of
    //    them, with the same declared-pair exemption; a pair that really has a bridge keeps
    //    its row through `P02_BRIDGE_PAIRS`.
    `UPDATE brain_relationship
     SET target_symbol_id = NULL, is_cross_file = 0, is_cross_language = 0,
         ${tag("refused-cross-language-leaf")}
     WHERE project_id = '${projectId}' AND target_symbol_id IS NOT NULL
       AND relationship_type IN ('imports', 'exports', 'calls', 'instantiates', 'uses', 'references',
                                 'renders', 'implements', 'extends', 'mixes_in', 'overrides',
                                 'part_of', 'contains', 'decorates')
       AND EXISTS (
         SELECT 1 FROM brain_symbol ss
         JOIN brain_file sf ON sf.id = ss.file_id
         JOIN brain_symbol ts ON ts.id = brain_relationship.target_symbol_id
         JOIN brain_file tf ON tf.id = ts.file_id
         WHERE ss.id = brain_relationship.source_symbol_id
           AND COALESCE(sf.language, '') <> '' AND COALESCE(tf.language, '') <> ''
           AND ${LANG_FAMILY_SF} <> ${LANG_FAMILY_TF}
           -- XL-4 + XL-10: ONE ADMISSION POLICY, AND IT IS THE EVIDENCE.
           --
           -- This rule used to be: no label binds across languages except a DECLARED
           -- interop pair. The pair list stood in for evidence, which was wrong in both
           -- directions:
           --   * it ADMITTED ts|js rows carrying no evidence at all (this repo: 800
           --     family rows, 796 of them production symbols bound by bare name to
           --     throwaway probe scripts -- XL-10), and
           --   * it REFUSED rows outside the list that carried REAL evidence (a
           --     typescript-to-bash subprocess hand-off, a python-to-csharp HTTP
           --     contract -- XL-4).
           --
           -- The evidence pass now runs BEFORE this gate (see the call sites), so the
           -- gate asks the only question that has an answer: does this row carry a
           -- stored MECHANISM naming how the boundary was crossed? That is a fact about
           -- the edge, while the pair list was a guess about languages.
           --
           -- Measured: EVERY genuinely flagged cross-language row already carries a
           -- mechanism (this repo 20/20, aspnetcore 905/905), and of the 800 ts|js
           -- family rows only 4 carry one. Requiring a mechanism therefore keeps every
           -- real hand-off and drops every coincidence, on both corpora, with no pair
           -- list consulted at all. The declaration table stays for readers that still
           -- consult it, but it no longer decides admission.
           AND brain_relationship.bridge_mechanism IS NULL)`,
    // 2c RUNS LAST, AND THE ORDER IS THE FIX. It used to sit BEFORE statement 4, which
    // unbinds cross-language rows. Its predicate requires `target_symbol_id IS NULL`, so every
    // row statement 4 unbound was INVISIBLE to it on that pass: the row kept its earned proof,
    // lost its target, and the store reported it unresolved. Proved by the small-languages lane
    // by controlled experiment on a copy of the lodash store — same rows, only the order varied:
    //     2c -> 4 : promoted 0,  stranded 73
    //     4 -> 2c : promoted 73, stranded 0
    // `bb index --post` does not heal it, because the bounded gate only runs when touchedFileIds
    // is non-empty and a post-only pass has none. Running last, 2c sees every unbound row.
    // 2b-ter. A STDLIB IMPORT ROW NAMES A MODULE PATH, NOT A SYMBOL - and that is final.
    //
    // Go's analyzer marks an import of a standard-library package with three keys it already
    // holds: `isImport`, `isGoImportDep` and `isStdlib`, plus
    // `reasonCode: target_is_a_module_path_not_a_symbol`. The store reads none of them, so every
    // such row read `unresolved` - the census counted a DECLARED DEPENDENCY as a resolution
    // failure.
    //
    // MEASURED on the go lane's consul store (receipt: 40,840 table rows): 391 `imports` rows
    // unresolved carrying `isStdlib`, and the top targets are exactly what a module path looks
    // like - `testing` 70, `time` 61, `fmt` 59, `strings` 43, `context` 31, `io` 23. None is a
    // symbol and none can ever be one, so "unresolved" is the wrong label rather than a miss.
    //
    // THE PREDICATE IS DELIBERATELY NARROW: `imports` only (a module path is the SUBJECT of an
    // import and cannot be the subject of a call), and `isImport = 1` AND `isStdlib = 1` must
    // BOTH hold. A third-party path is NOT promoted here: `isStdlib` is the claim that Go's own
    // standard library declares it, and `github.com/pkg/errors` does not satisfy it.
    `UPDATE brain_relationship
     SET metadata = json_set(COALESCE(metadata, '{}'),
           '$.isExternalTarget', 1,
           '$.externalReason', 'stdlib-module-path-import',
           '$.externalProof', 'the analyzer recorded this as an import of a Go standard-library package (isImport AND isStdlib); a module path is not a symbol and no project declaration can be its target',
           '$.bindingPolicy', 'declared-external-import')
     WHERE project_id = '${projectId}'
       AND relationship_type = 'imports'
       AND target_symbol_id IS NULL
       AND json_extract(metadata, '$.isExternalTarget') IS NOT 1
       AND json_extract(metadata, '$.isImport') = 1
       AND json_extract(metadata, '$.isStdlib') = 1`,
    // 2c-bis. A TERMINAL LOCAL BINDING IS THE CORRECT ANSWER, AND IT MUST SAY SO.
    //
    // `metadata.localBinding: true` means the analyzer PROVED the name is bound in a local
    // scope (a `function` parameter, a `const` in the same block, a loop variable). Such a
    // row can never name a project declaration, so leaving it unresolved is the RIGHT
    // outcome - not a resolution failure. But it carried no `bindingPolicy` and no
    // `reasonCode`, so every census counted it as an unexplained gap.
    //
    // Measured by the javascript lane on moment: **14,657 `uses` rows** with no reason at
    // all, of which 14,657 of 14,833 are `localBinding` (the remaining 1,778 are a different
    // class and are deliberately NOT labelled here). That is 88% of the lane's `uses`
    // "unresolved" population being counted as failure while being correct.
    //
    // This writes a LABEL ONLY. It cannot change a binding: the predicate requires
    // `target_symbol_id IS NULL` and the statement sets no target. It is the same class of
    // fix as the born-NULL withdrawal marker (TS-T3) - a true fact nobody recorded - and it
    // is applied here once for every language rather than per analyzer.
    `UPDATE brain_relationship
     SET metadata = json_set(COALESCE(metadata, '{}'),
           '$.bindingPolicy', 'terminal-local-binding',
           '$.reasonCode', 'name-bound-in-a-local-scope-cannot-name-a-project-declaration')
     WHERE project_id = '${projectId}'
       AND target_symbol_id IS NULL
       AND json_extract(metadata, '$.localBinding') = 1
       AND json_extract(metadata, '$.bindingPolicy') IS NULL
       AND json_extract(metadata, '$.isExternalTarget') IS NOT 1`,
    // 2c. THE SAME CLAIM PUBLISHED ON THE WRONG KEY (bash lane's finding, generalised).
    //
    // There are TWO external-claim keys in this store and they are not interchangeable:
    //   - `metadata.isExternal` is the key `script/m14/incoming-rule.ts` verifies (EXTERNAL_KEYS),
    //     and BD12's pinned fixture asserts it;
    //   - `metadata.isExternalTarget` is the key THE STORE reads. `brain_relationship.target_basis`
    //     is a GENERATED COLUMN whose external branch tests exactly `$.isExternalTarget`, and
    //     statement 2b above only fires on `importedBinding`.
    //
    // Ten analyzers publish a complete, earned proof on `isExternal` and nothing on
    // `isExternalTarget`, so the row reads `target_basis='unresolved'` while the analyzer has
    // already proved where it comes from. Measured on the live store: **121 rows carry
    // `isExternal` and not `isExternalTarget`** — bash 58, markdown 55, c 4, clean 1, sql 1 —
    // and **all 121 are unrefutable** (no project symbol bears their name, measured, so promoting
    // them cannot launder a local name into an external claim).
    //
    // THIS IS A FOUR-KEY DEFECT, not two. A third key, `metadata.languageNamespace`, is the
    // namespace claim the analyzers publish for a language's predeclared vocabulary (GraphQL's five
    // spec scalars `String`/`Int`/`Float`/`Boolean`/`ID`, a JVM's reserved roots, a Python module
    // namespace). Exhaustive grep: it has **ZERO consumers in src/ outside the analyzers that emit
    // it**, and the store's generated column never tests it — so the same invisibility applies.
    // Measured on the live store: 4,522 rows carry `languageNamespace`, of which **4,348** lack
    // `isExternalTarget`; 4,283 of those are unrefutable and 65 name a project declaration (left
    // alone by the guard, correctly).
    //
    // The graphql lane proved the claim is not merely plausible but VERIFIED: running the shared
    // arbiter (`script/m14/incoming-rule.ts classifyEdge`) over the lane's own emission, 4,080 rows
    // read `externalVerified` and 0 refuted. A verified, spec-backed external claim that the store
    // reports as a resolution failure is exactly the defect class this statement exists for.
    //
    // A FOURTH spelling, `metadata.external`, is the same defect one more time: it IS in the
    // arbiter's EXTERNAL_KEYS, so the gate verifies those rows, but it was in NEITHER store-visible
    // key space. Found by the small-languages lane on lua (17 rows: `tostring` 6, `insert` 4, …).
    // It is matched as `= 1` ONLY, not as presence: `json_extract(metadata,'$.external')` is also
    // used elsewhere as a TEXT marker (`"providedFunction"`), and promoting that to an external
    // claim would be exactly the mislabelling this statement exists to stop. Measured: 42 rows
    // carry the integer form, 20 of them unrefutable.
    //
    // This is deliberately a STORE-side promotion and not twelve analyzer edits: the proof is already
    // on the row, the defect is that one consumer cannot see it, and fixing the reader once is the
    // difference between one mechanism and twelve copies of it. `externalReason` is
    // `claimed-key-promoted` so the provenance stays visible rather than being rewritten as if the
    // analyzer had always published the store's key.
    `UPDATE brain_relationship
     SET metadata = json_set(COALESCE(metadata, '{}'),
           '$.isExternalTarget', 1,
           '$.externalReason', COALESCE(json_extract(COALESCE(metadata, '{}'), '$.externalReason'),
                CASE WHEN json_extract(COALESCE(metadata, '{}'), '$.packageScope.name') IS NOT NULL
                       AND json_extract(COALESCE(metadata, '{}'), '$.packageScope.name') = target_external
                     THEN 'package-scope-promoted' ELSE 'claimed-key-promoted' END),
           '$.externalProof', CASE WHEN json_extract(COALESCE(metadata, '{}'), '$.packageScope.name') = target_external
                THEN 'the analyzer published a package-scope claim on metadata.packageScope ({package, name}), gated on this project''s own manifest naming that dependency; the store read no packageScope key at all, so the earned claim was invisible to it'
                ELSE 'the analyzer published this external claim on metadata.isExternal, the key the incoming gate verifies; this store reads isExternalTarget, so the claim was invisible to it' END,
           '$.bindingPolicy', COALESCE(json_extract(COALESCE(metadata, '{}'), '$.bindingPolicy'), 'declared-external'))
     WHERE project_id = '${projectId}' AND target_symbol_id IS NULL
       AND (json_extract(metadata, '$.isExternal') = 1
            OR json_extract(metadata, '$.languageNamespace') IS NOT NULL
            OR json_extract(metadata, '$.external') = 1
            -- A FIFTH PROOF KEY, AND THE ONE RUBY NEEDS (ruby lane, 2026-12-14).
            --
            -- 'metadata.packageScope = {package, name}' is the fleet's package-scope claim: "this
            -- target is a member of the DEPENDENCY named 'package', and this project's own manifest
            -- declares that dependency." It is written by the ruby, cpp, elixir and rust analyzers
            -- (ruby: 'rubyTestDslClaim'/'rubyGemModuleClaim', both gated on the project's Gemfile/
            -- gemspec actually naming the gem) and it had ZERO consumers in src/ outside those
            -- analyzers: 'grep -c packageScope src/ast/parallel-indexer.ts' was 0. So a row whose
            -- own metadata already proved where it comes from read 'unresolved'.
            --
            -- MEASURED on the ruby sinatra store (status complete, 17,877 edges): **1,653 rows**
            -- are in exactly that state - minitest 1,629, rack 14, tilt 7, rackup 1, rabl 1,
            -- eventmachine 1 - and they are 28.8% of that store's whole 5,732-row GAP. All 1,653
            -- satisfy this statement's own unrefutability guard (no project symbol bears the name),
            -- and all 1,653 carry 'packageScope.name' EQUAL to 'target_external' with a non-empty
            -- package, so the claim is about the same spelling the row is about.
            --
            -- WHY IT IS SAFE HERE AND NOT A LAUNDERING LOOP: the claim is vocabulary/dependency
            -- MEMBERSHIP proved against a manifest, not a binding by name, and the unrefutability
            -- guard below still refuses every row whose name the project declares. A gem the
            -- manifest does not name emits no packageScope at all, so it cannot reach this branch.
            --
            -- 'externalReason' is 'package-scope-promoted' (not 'claimed-key-promoted') so the
            -- provenance names the actual mechanism, and this stays distinguishable from the
            -- isExternal/languageNamespace promotion above.
            OR (json_extract(metadata, '$.packageScope.name') IS NOT NULL
                AND COALESCE(json_extract(metadata, '$.packageScope.package'), '') <> ''
                AND json_extract(metadata, '$.packageScope.name') = target_external))
       AND json_extract(metadata, '$.isExternalTarget') IS NOT 1
       AND NOT EXISTS (
         SELECT 1 FROM brain_symbol bs
         WHERE bs.project_id = '${projectId}' AND bs.name = brain_relationship.target_external)
       -- THE SAME NESTED-TYPE GUARD AS STATEMENT 2b. Without it here, an analyzer that publishes
       -- metadata.isExternal true (rather than an importedBinding) bypasses 2b entirely and
       -- this statement promotes the claim - which is exactly what the java fixture did. The two
       -- statements claim on DIFFERENT keys and each needs its own copy of the guard; a guard
       -- added to one of N sites is this campaign's most repeated defect.
       AND ${blockedGuardSql}`,
  ]
  // ── L6: A NAME-ONLY BINDING IS NOT CONFIDENCE 1.0, IN ANY LANGUAGE ────────
  //
  // `applyP02CrossLanguageDegrade` already floors confidence to 0.5 for name-only
  // CROSS-LANGUAGE rows. The same coincidence happens INSIDE one language and nothing
  // caught it: a shell `head` is a BUILTIN, and the resolver bound 47 cross-file calls
  // to a `head()` function declared in one unrelated script, at confidence 1.0.
  //
  // Measured on the current index, the whole falsifiable population is small enough to
  // read exactly: 62 cross-file `calls` at confidence 1.0, of which 47 (75.8%) target
  // `head` (declared in 66 files), 9 `run` (246 files), 5 `say` (28), 1 `new` (8). The
  // remaining population is 0 for javascript/typescript. So this is not a pervasive
  // miscalibration — it is a narrow, fully-enumerated one, and the honest fix is to stop
  // claiming certainty where the only evidence is a shared name.
  //
  // The rule: a cross-file `calls`/`uses`/`references` row whose target NAME is declared
  // in more than one file cannot be confidence 1.0 unless it carries real binding
  // evidence. Confidence 1.0 is a claim that the resolver KNOWS; a name that appears 66
  // times is exactly the case where it does not.
  const ambiguityGate = `
    UPDATE brain_relationship
    SET confidence = CASE WHEN confidence IS NULL OR confidence > 0.5 THEN 0.5 ELSE confidence END,
        metadata = json_set(COALESCE(metadata, '{}'),
                            '$.bindingBasis', 'ambiguous-name-only',
                            '$.ambiguity', 'target-name-declared-in-multiple-files')
    WHERE project_id = '${projectId}'
      AND relationship_type IN ('calls','uses','references')
      AND target_symbol_id IS NOT NULL AND confidence >= 1.0
      AND is_cross_file = 1
      AND NOT (COALESCE(json_extract(metadata, '$.bindingBasis'), '') IN ('import-path','include-graph','i13-ranked')
               OR COALESCE(json_extract(metadata, '$.ffi'), 0) = 1
               OR json_extract(metadata, '$.generatedFrom') IS NOT NULL)
      AND (SELECT COUNT(DISTINCT s2.file_id) FROM brain_symbol s2
            JOIN brain_file f2 ON f2.id = s2.file_id
            WHERE s2.project_id = '${projectId}'
              AND f2.language NOT IN (${p02NonCodeSqlList()})
              AND s2.name = (SELECT s3.name FROM brain_symbol s3 WHERE s3.id = brain_relationship.target_symbol_id)) > 1
  `
  statements.push(ambiguityGate)
  let unbound = 0
  for (const sql of statements) unbound += Number(rawDb.run(sql)?.changes ?? 0)
  return { unbound }
}

/**
 * P0-2 marker honesty — runs AFTER the cross-language marker. A row whose
 * binding was a name coincidence is still a stored row, but it is a CANDIDATE,
 * not an edge: floor its confidence to 0.5, relabel its evidence class
 * `inferred`, and record the basis in metadata so every read surface can say
 * so. The KNOWN BRIDGE PAIRS list does NOT exempt a row from this: a pair
 * allowlist may only decide whether a name-only row is RETAINED as a candidate
 * (parallel-indexer gate 4); it can never turn a name collision into a
 * `structural`/`symbol` edge. Evidence-bearing rows are exempt only when the
 * row carries import-path/FFI/generated evidence.
 *
 * `include-graph` belongs in that exempt list and was missing from it. It is not
 * a second spelling of "name-only": `applyMacroIncludeBinding` writes it only
 * after resolving the macro through the calling translation unit's own
 * `#include` list (direct, then transitive), and it withdraws the row outright
 * when no reachable header defines the name. Flooring those rows to 0.5 would
 * re-create the exact asymmetry ledger J3 records — the C++ lane's correct,
 * include-graph-backed binding demoted below the C lane's wrong one.
 */
export function applyP02CrossLanguageDegrade(
  rawDb: { run(sql: string): { changes?: number } | undefined },
  projectId: string,
): { degraded: number } {
  if (!P02_BINDING_POLICY.enabled) return { degraded: 0 }
  const result = rawDb.run(`
    UPDATE brain_relationship
    SET confidence = CASE WHEN confidence IS NULL OR confidence > 0.5 THEN 0.5 ELSE confidence END,
        metadata = json_set(COALESCE(metadata, '{}'),
                            '$.evidenceClass', 'inferred',
                            '$.bindingBasis', 'name-only')
    WHERE project_id = '${projectId}' AND is_cross_language = 1
      AND target_symbol_id IS NOT NULL
      AND NOT (json_extract(metadata, '$.bridgeMechanism') IS NOT NULL
               OR COALESCE(json_extract(metadata, '$.bindingBasis'), '') IN ('import-path', 'include-graph')
               OR COALESCE(json_extract(metadata, '$.ffi'), 0) = 1
               OR json_extract(metadata, '$.generatedFrom') IS NOT NULL
               OR (relationship_type = 'imports' AND target_external IS NOT NULL
                   AND (instr(target_external, '.') > 0 OR instr(target_external, '/') > 0
                        OR instr(target_external, ':') > 0)))
      AND EXISTS (
        SELECT 1 FROM brain_symbol ss
        JOIN brain_file sf ON sf.id = ss.file_id
        JOIN brain_symbol ts ON ts.id = brain_relationship.target_symbol_id
        JOIN brain_file tf ON tf.id = ts.file_id
        WHERE ss.id = brain_relationship.source_symbol_id
          AND COALESCE(sf.language, '') <> '' AND COALESCE(tf.language, '') <> ''
          AND ${LANG_FAMILY_SF} <> ${LANG_FAMILY_TF})
  `)
  return { degraded: Number(result?.changes ?? 0) }
}

/**
 * P0-2 write-side fix — PACKAGE-SCOPED binding for Go rows (the go-imports contract).
 *
 * The binding gates refuse a `metadata.isPackageQualified` row because the L-1 defect was a
 * name coincidence (errors.New -> session.New). But Go's analyzer sets that flag for ANY
 * selector call, including a SAME-MODULE, SAME-LANGUAGE call that is provably bindable:
 * `modules.LoadModules()` in package main. Blanket refusal nulled those too (measured on a
 * fresh bettercap copy: main.go:47 and modules_test.go:16 both NULL while the OLD index bound
 * both — the refactor gate then missed modules_test.go).
 *
 * This pass runs AFTER every name strategy and BEFORE the gates at BOTH marker sites, so it
 * has the final say for Go rows. Contract (verified by go-imports against a fresh phase-2 DB):
 *   - qualifier = metadata.callExpression's first segment; it is a PACKAGE only when exactly
 *     one FILE-LOCAL brain_import row satisfies
 *     COALESCE(NULLIF(imported_as,''), imported_name) = qualifier AND is_external = 0.
 *     No such row => variable receiver (`s.Save()`) => never package-bind.
 *   - qualified: packageDir = goPackageDirForSpecifier(import_path, module identity from
 *     brain_project_meta); candidates are symbols name=leaf in GO files DIRECTLY in that dir,
 *     symbol_type function/variable (never 'module'), prefer function; exactly one or NULL;
 *     cross-package requires an EXPORTED leaf (uppercase).
 *   - bare callExpression (no dot): same-package dir = dirname(source file); same-file wins,
 *     else exactly one; never bind 'module'.
 * A binding records metadata.bindingBasis='import-path' so the gates know it is
 * evidence-backed; a refusal records metadata.bindingPolicy=<reason>.
 */
export function applyP02PackageScopedBinding(
  rawDb: {
    prepare(sql: string): { all(...params: unknown[]): unknown[]; get(...params: unknown[]): unknown; run(...params: unknown[]): { changes?: number } }
    run(sql: string): { changes?: number } | undefined
  },
  projectId: string,
): { bound: number; refused: number } {
  if (!P02_BINDING_POLICY.enabled) return { bound: 0, refused: 0 }
  const metaRows = rawDb
    .prepare("SELECT key, value FROM brain_project_meta WHERE project_id = ? AND key IN ('go_module_path','go_module_dir')")
    .all(projectId) as Array<{ key: string; value: string }>
  const modulePath = metaRows.find((r) => r.key === "go_module_path")?.value ?? ""
  const moduleDir = metaRows.find((r) => r.key === "go_module_dir")?.value ?? ""
  if (modulePath.length === 0) return { bound: 0, refused: 0 }

  const dirname = (rel: string): string => {
    const i = rel.lastIndexOf("/")
    return i < 0 ? "" : rel.slice(0, i)
  }
  const goFiles = rawDb
    .prepare("SELECT id, relative_path FROM brain_file WHERE project_id = ? AND lower(COALESCE(language,'')) = 'go'")
    .all(projectId) as Array<{ id: string; relative_path: string }>
  const filesByDir = new Map<string, Array<{ id: string; rel: string }>>()
  for (const f of goFiles) {
    const dir = dirname(f.relative_path)
    const list = filesByDir.get(dir) ?? []
    list.push({ id: f.id, rel: f.relative_path })
    filesByDir.set(dir, list)
  }
  const importsByFile = new Map<string, Map<string, string[]>>()
  const importsFor = (fileId: string): Map<string, string[]> => {
    let m = importsByFile.get(fileId)
    if (m) return m
    m = new Map()
    const rows = rawDb
      .prepare(
        "SELECT import_path, COALESCE(NULLIF(imported_as,''), imported_name) AS qualifier FROM brain_import WHERE file_id = ? AND is_external = 0",
      )
      .all(fileId) as Array<{ import_path: string; qualifier: string }>
    for (const r of rows) {
      const q = r.qualifier
      if (!q) continue
      const list = m.get(q) ?? []
      list.push(r.import_path)
      m.set(q, list)
    }
    importsByFile.set(fileId, m)
    return m
  }
  const symCache = new Map<string, Array<{ id: string; type: string; rel: string }>>()
  const symbolsNamed = (leaf: string): Array<{ id: string; type: string; rel: string }> => {
    const cached = symCache.get(leaf)
    if (cached) return cached
    const rows = rawDb
      .prepare(
        "SELECT s.id, s.symbol_type, f.relative_path AS rel FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id " +
          "WHERE s.project_id = ? AND s.name = ? AND lower(COALESCE(f.language,'')) = 'go'",
      )
      .all(projectId, leaf) as Array<{ id: string; symbol_type: string; rel: string }>
    const out = rows.map((r) => ({ id: r.id, type: r.symbol_type, rel: r.rel }))
    symCache.set(leaf, out)
    return out
  }
  const pickCandidate = (
    candidates: Array<{ id: string; type: string; rel: string }>,
    sameFileRel?: string,
  ): { pick: { id: string; rel: string } | null; reason: string } => {
    // The package clause pseudo-symbol is never a call target; only callables are.
    const callable = candidates.filter((c) => c.type === "function" || c.type === "variable")
    if (callable.length === 0) return { pick: null, reason: "no-callable-candidate" }
    if (sameFileRel) {
      const sameFile = callable.find((c) => c.rel === sameFileRel)
      if (sameFile) return { pick: sameFile, reason: "" }
    }
    const functions = callable.filter((c) => c.type === "function")
    const pool = functions.length > 0 ? functions : callable
    if (pool.length !== 1) return { pick: null, reason: "ambiguous-candidates" }
    return { pick: pool[0]!, reason: "" }
  }
  const bindStmt = rawDb.prepare(
    "UPDATE brain_relationship SET target_symbol_id = ?, is_cross_file = ?, is_cross_language = 0, " +
      "metadata = json_set(COALESCE(metadata,'{}'), '$.bindingBasis', 'import-path') WHERE id = ?",
  )
  const refuseStmt = rawDb.prepare(
    "UPDATE brain_relationship SET target_symbol_id = NULL, is_cross_file = 0, is_cross_language = 0, " +
      "metadata = json_set(COALESCE(metadata,'{}'), '$.bindingPolicy', ?) WHERE id = ?",
  )
  let bound = 0
  let refused = 0
  const rowSql = (qualified: boolean): string =>
    "SELECT r.id AS rel_id, r.target_external AS leaf, r.target_symbol_id AS current_target, " +
    "json_extract(r.metadata, '$.callExpression') AS call_expr, " +
    "s.file_id AS src_file_id, f.relative_path AS src_rel " +
    "FROM brain_relationship r " +
    "JOIN brain_symbol s ON s.id = r.source_symbol_id " +
    "JOIN brain_file f ON f.id = s.file_id " +
    "WHERE r.project_id = ? AND r.relationship_type IN ('calls','uses','instantiates','references') " +
    "AND r.target_external IS NOT NULL AND r.target_external <> '' " +
    "AND instr(r.target_external,'.') = 0 AND instr(r.target_external,'/') = 0 AND instr(r.target_external,':') = 0 " +
    "AND lower(COALESCE(f.language,'')) = 'go' " +
    "AND (json_extract(r.metadata,'$.isStdlib') IS NOT 1) " +
    "AND (json_extract(r.metadata,'$.isExternalTarget') IS NOT 1) " +
    "AND (json_extract(r.metadata,'$.isFieldAccess') IS NOT 1) " +
    // A receiver-typed binding was proven from the calling file's declarations;
    // the package-qualified pass has no business re-deciding it (its qualifier
    // is a VARIABLE, not a package).
    "AND COALESCE(json_extract(r.metadata,'$.bindingBasis'),'') <> 'receiver-type' " +
    (qualified
      ? "AND json_extract(r.metadata,'$.callExpression') IS NOT NULL AND instr(json_extract(r.metadata,'$.callExpression'),'.') > 0"
      : "AND r.target_symbol_id IS NULL AND r.relationship_type = 'calls' AND (json_extract(r.metadata,'$.callExpression') IS NULL OR instr(json_extract(r.metadata,'$.callExpression'),'.') = 0)")
  for (const row of rawDb.prepare(rowSql(true)).all(projectId) as any[]) {
    const call = typeof row.call_expr === "string" ? row.call_expr.trim() : ""
    const dot = call.indexOf(".")
    if (dot <= 0) continue
    const qualifier = call.slice(0, dot).trim()
    // Exactly one segment: chains (`a.b.C`) are not a package reference this pass decides.
    if (qualifier.length === 0 || qualifier.includes(".") || qualifier.includes("*")) continue
    const leaf = String(row.leaf)
    const imports = importsFor(String(row.src_file_id)).get(qualifier) ?? []
    if (imports.length !== 1) {
      if (row.current_target) { refuseStmt.run("refused-unvalidated-qualifier", row.rel_id); refused++ }
      continue
    }
    const pkgDir = goPackageDirForSpecifier(imports[0]!, { modulePath, moduleDir })
    if (pkgDir === null) {
      if (row.current_target) { refuseStmt.run("refused-specifier-outside-project", row.rel_id); refused++ }
      continue
    }
    const srcDir = dirname(String(row.src_rel))
    const crossPackage = srcDir !== pkgDir
    if (crossPackage && !/^[A-Z]/.test(leaf)) {
      if (row.current_target) { refuseStmt.run("refused-unexported-target", row.rel_id); refused++ }
      continue
    }
    const inDir = symbolsNamed(leaf).filter((c) => dirname(c.rel) === pkgDir)
    const { pick, reason } = pickCandidate(inDir)
    if (!pick) {
      if (row.current_target) { refuseStmt.run("refused-" + reason, row.rel_id); refused++ }
      continue
    }
    bindStmt.run(pick.id, pick.rel === String(row.src_rel) ? 0 : 1, row.rel_id)
    bound++
  }
  for (const row of rawDb.prepare(rowSql(false)).all(projectId) as any[]) {
    const leaf = String(row.leaf)
    const srcRel = String(row.src_rel)
    const dir = dirname(srcRel)
    const inDir = symbolsNamed(leaf).filter((c) => dirname(c.rel) === dir)
    const { pick } = pickCandidate(inDir, srcRel)
    if (!pick) continue
    bindStmt.run(pick.id, pick.rel === srcRel ? 0 : 1, row.rel_id)
    bound++
  }
  void filesByDir
  return { bound, refused }
}

/**
 * May this relationship be stored as CROSS-LANGUAGE?
 *
 * Only with evidence: the analyzer asserted it, or it recorded a real bridge mechanism.
 * A `name-resolution` match — two symbols sharing a spelling — is a candidate, and a
 * stored flag is read as a fact by bb_graph/bb_impact/bb_visualize. Measured on 0.1.9:
 * 110 of 122 cross-language edges were name-only Go->minified-JS collisions.
 *
 * The row itself is NOT dropped — it is still a stored relationship, and its bridge stays
 * `name-resolution` in metadata. Only the cross-language claim is withheld.
 */
export function crossLanguageStorable(metadata: any, analyzerSaidCrossLanguage: boolean | number): boolean {
  if (metadata?.isCrossLanguage === true) return true
  const bridge = metadata?.bridgeMechanism
  if (typeof bridge === "string" && bridge.length > 0 && bridge !== "name-resolution") return true
  // No assertion and no real bridge: `relIsCrossLanguage` here is the fallback guess.
  void analyzerSaidCrossLanguage
  return false
}

/**
 * RECORD a relationship's TOP-LEVEL `isExternal` assertion, WITHOUT acting on it yet.
 *
 * ## The defect this closes
 *
 * `ASTEngine.UniversalRelationship` is an open interface (`[key: string]: any`) and its
 * documented external channel is `metadata.isExternalTarget` — the key
 * `brain_relationship.target_basis` is a GENERATED column over. Eleven analyzers instead set the
 * flag on the RELATIONSHIP OBJECT: `rel.isExternal = true`. THIS INSERT serialises
 * `rel.metadata` and nothing else, so that write is dropped and the row is stored with no
 * external claim at all — reading as INTERNAL-UNRESOLVED forever.
 *
 * ## Why this RECORDS instead of PROMOTING
 *
 * The two kinds of `isExternal` found in the analyzers are NOT the same fact, and promoting both
 * would be a fabrication:
 *
 *   EARNED   A conditional proof about the TARGET. bash writes it only for an absolute
 *            (`/usr/bin/env`) or drive-letter spelling; markdown only when the destination has a
 *            URI scheme; the same for yaml, sql, clean, clojure, fsharp, erlang, objc, c.
 *            Here `true` means "I checked and this cannot be a project file".
 *   DEFAULT  A LITERAL on an unconditional push. `real-swift-analyzer.ts`'s `emitCall` sets
 *            `isExternal: true` on EVERY call it emits, including the 1,347 swift-source calls
 *            that DO resolve to a project declaration. It is the shape of the emission, not a
 *            verdict about any particular row.
 *
 * A store-wide promotion cannot tell the two apart, and it would be wrong in the one direction
 * that matters: on the swift store it would stamp `declared-external` on 1,347 RESOLVED `calls`
 * rows, turning real edges into claimed dependencies. So this function writes the assertion to
 * `metadata.analyzerAssertedExternal` — an INERT key nothing resolves against — and the DECISION
 * is left to `declareAnalyzerAssertedExternals`, which runs AFTER every resolution arm and may
 * only act on a row that is still unbound.
 *
 * `metadata.isExternalTarget` already present wins untouched: a lane that publishes the store's
 * own key is never re-stamped.
 */
export function recordAnalyzerExternalAssertion(rel: any): any {
  if (rel?.isExternal !== true) return rel?.metadata
  const md = rel.metadata
  if (md !== null && typeof md === "object" && !Array.isArray(md) && md.isExternalTarget !== undefined) {
    return md
  }
  const base = md !== null && typeof md === "object" && !Array.isArray(md) ? md : {}
  return { ...base, analyzerAssertedExternal: 1 }
}

export async function storeResults(
  projectId: ProjectID,
  projectPath: string,
  results: FileResult[],
  options: { skipResolution?: boolean } = {},
): Promise<{
  symbols: number
  relationships: number
  imports: number
  /** M72: spec-engine leads persisted into brain_security_flow by this call. */
  securityLeads?: number
  /** Batches that rolled back during this call — their files are NOT in the index. */
  rolledBackBatches?: number
  /** How many files those rolled-back batches carried (an upper bound on the loss). */
  rolledBackFiles?: number
  /** Bridge facts REFUSED by `bridgeFactRefusal` (shape/mechanism/key violation). A refused
   *  fact is not stored; counted and surfaced so a dropped fact is a measurement rather than a
   *  silent `continue` — the store and a lane must see what did not reach the new plane. */
  bridgeFactsRefused?: number
  /** Per-reason counts of refused bridge facts (reason text -> count). */
  bridgeFactRefusalReasons?: Record<string, number>
}> {
  let totalSymbols = 0
  let totalRelationships = 0
  let totalImports = 0
  // XL-CONTRACT-REVIEW #10: a refused bridge fact used to be silently `continue`d; count the
  // drop and its reasons so the run can report it instead of losing it.
  let totalBridgeFactsRefused = 0
  const totalBridgeRefusalReasons = new Map<string, number>()
  // M72: security leads persisted in this call. Counted separately so a run can
  // report "0 leads" as a fact about the engine/specs rather than as silence.
  let totalSecurityLeads = 0
  // A rollback used to be swallowed: the batch was skipped, a line went to stderr, and
  // the run went on to report success with a status of "complete". Measured consequence:
  // a full disk (or any constraint failure) produced `✓ indexed N files` with N silently
  // smaller and nothing in the persisted status to say so. The counters below are how
  // that becomes a fact the run can report.
  let rolledBackBatches = 0
  let rolledBackFiles = 0
  // Test hook, OFF by default and named after the existing worker hooks.
  //
  //   BB_TEST_FAIL_STORE_ONCE=1    the FIRST batch of the first storeResults call throws
  //                                — the rollback that recovery can still rescue.
  //   BB_TEST_FAIL_STORE_ALWAYS=1  EVERY batch throws — the full-disk case, where the
  //                                recovery pass cannot save the run either.
  //
  // Both exercise the rollback path end to end without needing a full disk. Used by
  // script/perf/verify-store-failure-honesty.ts.
  const failOnce = process.env.BB_TEST_FAIL_STORE_ONCE === "1"
  const failAlways = process.env.BB_TEST_FAIL_STORE_ALWAYS === "1"
  // MODULE-level, not per-call: the recovery pass calls storeResults again, and a
  // per-call flag made "fail once" fail once per call — so recovery re-injected and
  // the run lost every file instead of exercising the path where recovery works.
  const injectFailure = () => {
    if (failAlways) return true
    if (failOnce && !(globalThis as any).__bbInjectedStoreFailure) {
      ;(globalThis as any).__bbInjectedStoreFailure = true
      return true
    }
    return false
  }

  const rawDb = await BrainDatabase.getRawInstance(projectId)
  // M54.P1 (#727): FK enforcement is ON at every open AND during the bulk
  // store (the old store-phase "PRAGMA foreign_keys = OFF" was removed when
  // the finally-restore was added; the historical "compiled binary's SQLite
  // can spuriously reject valid data" claim was never reproduced and the
  // full verification suite — P1 parity, m51 A1, m21 R2, m13 H3, m52 V1 —
  // plus the multi-language soak (script/m54/probe-fk-store-soak.ts) runs
  // green with store-phase enforcement active). The finally below restores
  // the open-time policy on every exit; BB_FK_ENFORCE=0 disables enforcement
  // stack-wide (open AND store) for legacy-posture tooling.
  try {
   const now = Date.now()
 
   // P1-1 PHASE 2 — GO MODULE IDENTITY, PERSISTED ONCE PER STORE CALL.
   //
   // The go.mod `module` directive is a PROJECT fact and the file-dependency engine has no
   // project path in hand (it opens by projectId), so the identity is written to
   // `brain_project_meta` here — the same place the READ side looks for it. The reader is
   // bounded and cached (`go-module.ts`), so this is one small read per index run, not per
   // file. A project with no go.mod writes nothing and every consumer degrades honestly.
   const projectGoModule = moduleInfoForProject(projectPath)
   if (projectGoModule) {
     const upsertProjectMeta = rawDb.prepare(
       "INSERT INTO brain_project_meta (project_id, key, value, time_updated) VALUES (?, ?, ?, ?) " +
         "ON CONFLICT(project_id, key) DO UPDATE SET value = excluded.value, time_updated = excluded.time_updated",
     )
     const metaNow = Date.now()
     upsertProjectMeta.run(projectId, "go_module_path", projectGoModule.modulePath, metaNow)
     upsertProjectMeta.run(projectId, "go_module_dir", projectGoModule.moduleDir, metaNow)
   }

   // TSCONFIG PATH ALIASES. Same reasoning as the Go module identity above: import
   // resolution runs with a projectId, not a path, so the aliases are written here and
   // read back by the resolver. `@/*` is the DEFAULT in Next.js, Vite and CRA, and
   // nothing read `compilerOptions.paths` — 74.1% of internal imports were lost on a
   // real Next.js app because every alias import fell through to "package scope".
   const projectPathAliases = loadProjectPathAliases(projectPath)
   // The project-relative paths this run is writing. An alias specifier names a file
   // in THIS project only if one of its expansions is in here — no second filesystem
   // walk, and a specifier that matches nothing correctly stays external.
   const projectRelativePaths = (() => {
     const out = new Set<string>()
     const norm = (p: string) => String(p).replace(/\\/g, "/")
     for (const r of results) {
       const raw = (r as any).relativePath || (r as any).filePath || ""
       if (!raw) continue
       let rel = norm(String(raw))
       const base = norm(projectPath).replace(/\/$/, "")
       if (rel.startsWith(base + "/")) rel = rel.slice(base.length + 1)
       else if (rel.startsWith("/")) rel = rel.replace(/^\/+/, "")
       out.add(rel)
     }
     return out
   })()

   /**
    * Does this alias specifier name a real project file? Tested with the SAME
    * extension/index expansions import resolution uses, so the two agree.
    */
   const aliasSpecIsInternal = (spec: string): boolean => {
     if (projectPathAliases.length === 0 || projectRelativePaths.size === 0) return false
     for (const cand of applyPathAliasCandidates(spec, projectPathAliases)) {
       for (const expanded of candidatePaths(cand)) {
         if (projectRelativePaths.has(expanded)) return true
       }
     }
     return false
   }
   if (projectPathAliases.length > 0) {
     const upsertAlias = rawDb.prepare(
       "INSERT INTO brain_project_meta (project_id, key, value, time_updated) VALUES (?, ?, ?, ?) " +
         "ON CONFLICT(project_id, key) DO UPDATE SET value = excluded.value, time_updated = excluded.time_updated",
     )
     upsertAlias.run(projectId, "path_aliases", JSON.stringify(projectPathAliases), Date.now())
   }
 
   const semanticBatch: any[] = []
 
   // G6: the documentation / configuration classification the schema asked for and no writer
// ever produced. Declared as language sets rather than path patterns because `language` is
// already decided by detection, and a second guess from the path could disagree with it —
// the same two-answers-to-one-question defect as W7's snippet kinds.

const insertFile = rawDb.prepare(`
     INSERT OR REPLACE INTO brain_file 
     (id, project_id, path, relative_path, file_hash, size_bytes, line_count, last_modified, language, framework_type, has_syntax_errors, error_report, is_test_file, layer, time_created, time_updated, metadata, is_documentation, is_config_file)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
   `)
 
   const insertSymbol = rawDb.prepare(`
     INSERT OR REPLACE INTO brain_symbol
     -- RESOLVED 2026-10-02 (branch consolidation): a UNION, and an ORDERED one.
     -- The local side added super_types; the remote side added source_text.
     -- Both writers exist downstream (the merged .run() below binds 34 values,
     -- verified by parse: docstring, source_text, scope_kind, is_declaration,
     -- is_override, is_getter, is_setter, super_types, time_created, time_updated).
     -- The column list must therefore carry EVERY column in exactly that order and
     -- VALUES must carry 34 placeholders -- one short and every value after the gap
     -- binds to the wrong column, which is the seam class this INSERT was fixed for.
     -- The count is written as a number because the last version of this comment said
     -- "31" while the list grew: stale prose here is how is_override/is_getter/
     -- is_setter stayed declared-and-dropped across three separate audits.
     (id, project_id, file_id, name, qualified_name, symbol_type, line_start, line_end, byte_start, byte_end, visibility, parameters, return_type, qualified_calls, complexity, api_contract_path, gravity_score, layer, owner_symbol_id, annotations, is_async, is_static, is_abstract, is_override, is_getter, is_setter, generic_parameters, docstring, source_text, scope_kind, is_declaration, super_types, time_created, time_updated)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
   `)
 
   const insertImport = rawDb.prepare(`
     INSERT OR REPLACE INTO brain_import
     (id, project_id, file_id, imported_name, imported_as, import_path, import_type, is_external, line_number, time_created, time_updated)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
   `)
 
   const insertRelationship = rawDb.prepare(`
     INSERT OR IGNORE INTO brain_relationship
     (id, project_id, source_symbol_id, target_symbol_id, source_external, target_external, relationship_type, confidence, context, line_number, is_cross_file, is_cross_language, bridge_mechanism, metadata, time_created, time_updated)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
   `)
 
   // We are creating a "placeholder" for taint flows directly on the file if they haven't been resolved across files yet.
   // Actually, we can store partial taints right now, where the sink is known and the source is known inside the symbol.
   const insertTaintSource = rawDb.prepare(`
     INSERT OR REPLACE INTO brain_taint_flow
     (id, project_id, source_symbol_id, sink_symbol_id, source_type, sink_type, vulnerability_type, severity, is_mitigated, flow_path, cross_language_boundaries, time_created, time_updated)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
   `)
 
   const deleteFileSymbols = rawDb.prepare(`DELETE FROM brain_symbol WHERE file_id = ?`)
   const deleteFileImports = rawDb.prepare(`DELETE FROM brain_import WHERE file_id = ?`)
   // Co-agent 2 measured this: nothing in src/ ever deleted from
   // brain_semantic_embedding, so a renamed or moved symbol kept a live vector
   // forever (3 embedding rows for 2 live symbols after a rename). The table
   // grows without bound across reindexes and `coverage` counts those orphans,
   // so a health check reports coverage it does not have.
   //
   // Must run BEFORE deleteFileSymbols: it selects the file's symbol ids while
   // they still exist. Ordered after the relationship deletes so nothing is
   // removed out from under a constraint.
   const deleteFileEmbeddings = rawDb.prepare(`
     DELETE FROM brain_semantic_embedding
     WHERE entity_id IN (SELECT id FROM brain_symbol WHERE file_id = ?)
   `)
   const deleteFileRelationships = prepareOwnedRelationshipDelete(rawDb)
   // NOT deleted any more: the rows from OTHER files that target this file's
   // symbols. The comment this statement carried said deleteFileSymbols would hit
   // an FK violation without it, but the FK on `target_symbol_id` is declared
   // `ON DELETE SET NULL` (schema-ddl.ts), so deleting a symbol CLEARS the inbound
   // pointer and the row SURVIVES — the contract the bounded repair was built on
   // and asserts (`script/m59/verify-legacy-zero-heal.ts`,
   // `fk-clears-the-pointer-not-the-row`). The DELETE destroyed rows that nothing
   // can re-emit on an incremental run: only the touched file is re-parsed, so the
   // other files' rows are never re-created.
   //
   // MEASURED, at two scales and on a gate that predates this round:
   //   script/m65/probe-a2-shape.ts   30 leaves + 1 hub: editing the hub dropped
   //                                  117 of its 120 inbound edges (E1=3 vs E0=120)
   //   script/m40/verify-a2-bounded-post.ts  full fixture: E1=0 vs E0=11,998 — RED
   //                                  at HEAD in a clean worktree, not just here
   //   script/m59/verify-legacy-zero-heal.ts "row … VANISHED — the store deleted a
   //                                  row it cannot re-emit"
   //   this repo's index              69,171 rows (11.0%) carry no source symbol —
   //                                  the population D1's `unattributed` count
   //                                  exists for; deleting the attributable ones
   //                                  only grows it
   //
   // The statement is kept (unused at this call site) because `stmt` is the #737
   // diagnostic map and `purgeDeletedFiles` has its own delete-by-target for files
   // that are genuinely gone — that one is correct and stays.
   const deleteFileRelationshipsByTarget = rawDb.prepare(`
     DELETE FROM brain_relationship
     WHERE target_symbol_id IN (SELECT id FROM brain_symbol WHERE file_id = ?)
   `)

   const deleteFileTaints = rawDb.prepare(`
     DELETE FROM brain_taint_flow 
     WHERE source_symbol_id IN (SELECT id FROM brain_symbol WHERE file_id = ?)
        OR sink_symbol_id IN (SELECT id FROM brain_symbol WHERE file_id = ?)
   `)

   // M72: the spec-engine lead store. Prepared ONCE for the whole store phase —
   // `prepareSecurityFlowStatements` also creates the table when a pre-existing
   // database has never been opened writable since the table existed (additive,
   // idempotent; safe on every open).
   //
   // The delete is FILE-scoped and must run BEFORE `deleteFileSymbols`, because
   // two of its three predicates resolve through `brain_symbol`. That ordering is
   // the whole stale-row contract: an edit that REMOVES a lead re-parses the file,
   // the delete drops every row the file owned (as a source OR as a sink), and
   // only then does the new parse insert whatever leads remain — so a dead lead
   // cannot survive the edit.
   const securityFlowStmts = prepareSecurityFlowStatements(rawDb)
   const deleteFileSecurityFlows = securityFlowStmts.deleteForFile
 
   const batchSize = ParallelIndexerConfig.dbBatchSize
 
   // Pre-prepare target resolution statement — reused for every relationship.
   // file_id is needed to compute the honest is_cross_file flag at insert time.
   // M49 #816: proximity-ordered and deterministic. The previous form was
   // `WHERE s.project_id = ? AND s.name = ? LIMIT 1` — no ORDER BY and no
   // language awareness, so among same-named symbols SQLite returned an
   // arbitrary row (row order is not a contract; it changes with inserts,
   // ANALYZE and VACUUM). Measured on a two-file TypeScript project that
   // DECLARES `name` in its own file (src/greeter.ts:name:2 exists as a
   // symbol): `greet --uses--> name` and `Greeter --contains--> name` both
   // resolved to the `name` KEY OF package.json, and were then stamped
   // is_cross_language=1 with bridge mechanism `name-resolution` — so a
   // same-file declared member lost to a JSON manifest key, and the stored
   // graph asserted a cross-language containment that does not exist.
   //
   // Prefer the nearest candidate: same file, then same language, then any;
   // ties broken by id so the same input always yields the same graph.
   //
   // #612: a DEFINITION beats a DECLARATION, ahead of every proximity rule.
   // Proximity alone is wrong in the one case this family exists to measure:
   // `math.c` holds both the CALLER (`main`) and a c prototype
   // (`extern int run_engine(void);`), while the definition lives in
   // `engine.cpp`. Same-file preference picked the prototype in the caller's
   // own file, so the c→cpp edge was stored `is_cross_file = 0`,
   // `is_cross_language = 0` and the M14.0.SC1 family gate could not see a
   // cross-language call that plainly exists. A declaration is a promise, a
   // definition is the thing itself; and when the definition is not in the
   // index at all (a libc prototype, an FFI symbol implemented elsewhere)
   // every candidate is still a declaration, so the remaining rules decide
   // exactly as before. `COALESCE` puts legacy NULL rows in the definition
   // tier — the pre-#612 behaviour for DBs that have not been re-indexed.
   const resolveTargetStmt = rawDb.prepare(
     `SELECT s.id, s.file_id, f.language FROM brain_symbol s
      LEFT JOIN brain_file f ON f.id = s.file_id
      WHERE s.project_id = ? AND s.name = ?
      ORDER BY COALESCE(s.is_declaration, 0) ASC, (s.file_id = ?) DESC, (f.language = ?) DESC, s.id
      LIMIT 1`
   )

   // #612 follow-up: a `contains` edge names its TARGET by NAME only, and the
   // graph's most repeated names are exactly the ones containment is built from —
   // every constructor normalizes to `constructor` (the family contract), and a
   // member name recurs in every class that has it. Same-file, same-name
   // candidates therefore abound and the statement above picks between them by
   // `s.id` alone, which is `${fileId}:${name}:${line}` compared as TEXT — so it
   // is the LEXICOGRAPHICALLY smallest line that wins, not the intended symbol
   // (`constructor:22` beats `constructor:227`, but `constructor:227` beats
   // `constructor:25`).
   //
   // The edge already says which one it meant: a contains edge takes the CHILD's
   // own naming line as `line_number` (#921 — the same field this family's other
   // relationship types carry), so the intended target is the candidate written
   // on that line. MEASURED before landing, over the same-file containment edges
   // of the ten pinned heavy repos (record:
   // validation/m14/measurements/containment-612.before.json — the control arm; the
   // arm after this rule is validation/m14/measurements/containment-612.json. Those two
   // names, not `M14.0.*`: that namespace belongs to gates that call `emitEvidence`,
   // and a corpus sweep is a measurement, not a gate. They also sit outside
   // validation/m14/results/ itself, because the evidence harness validates every
   // JSON in that directory and a non-harness record there fails it. Probe
   // contains-line-hint-612;
   // `line pins 1` = the target name repeats AND exactly one same-file candidate
   // sits on the edge's own line. The table is the CONTROL arm, and a rule cannot
   // re-resolve a name it never sees, so the after arm's figures are identical on
   // the nine repos whose symbol selection did not move; only zig's index run did
   // (report §8.4), so its row and the totals appear once per arm):
   //
   //   repo / lang          ambiguous  line pins 1  pins none  old id-tier WRONG
   //   nlohmann-json cpp        3,199        3,151         48             2,422
   //   fmt cpp                  1,220        1,211          9               880
   //   sqlite c                 1,030        1,030          0               608
   //   ripgrep rust             1,905        1,905          0             1,434
   //   go-tools go              3,029        3,029          0             2,151
   //   zig zig                 27,068       27,068          0            20,440
   //   all ten repos           49,729       49,672         57            37,318
   //
   //   after arm only:
   //   zig zig                 35,444       35,444          0            28,327
   //   all ten repos           58,105       58,048         57            45,205
   //
   // `old id-tier WRONG` is the probe's counterfactual for the LAST tier of the
   // statement this one replaces: the id is `${projectId}:${path}:${name}:${line}`
   // compared as TEXT, so among candidates tied on the tiers above it the
   // lexicographically smallest LINE wins — `constructor:227` beats
   // `constructor:25`. The count of edges the WHOLE old statement would misresolve
   // is larger, and it is measured by replay for exactly that reason: 37,532 of the
   // control arm's 127,521 edges would resolve to a different symbol, 37,611 to a
   // symbol whose line the edge contradicts, and 437 to a symbol in ANOTHER FILE —
   // containment is intra-file, so those edges leave the file they describe. The
   // after arm's own replay reads 45,419 of its 135,922, 45,498, and the SAME 437
   // and 436 escapes: the escape counts are arm-invariant, which is how the change
   // is separated from the population it moved (records:
   // validation/m14/measurements/containment-old-rule-612.before.json and
   // validation/m14/measurements/containment-old-rule-612.json, probe
   // contains-old-rule-612, which replays the old ORDER BY against the same
   // candidate sets, so no pre-#612 build has to be resurrected to compare).
   // Every one of the 49,672 edges the line pins (58,048 on the after arm) resolves
   // to the candidate on that line (`ambiguousCurrentChoiceMatchesHint` ==
   // `ambiguousHintPinsExactlyOne` on all ten repos), and the 57 the line cannot pin
   // fall through to the remaining keys, so an edge the hint cannot place loses
   // nothing. 0 of the 127,521 edges carries a target in another file
   // (`containsTargetInAnotherFile`; 0 of the after arm's 135,922 too — the rule must
   // not lose a property the old one did not have either) and 0 is left unplaced
   // although its line pins one candidate (`contains-residual-612`: 0 rows on both
   // arms — every after row carries `residual: 0`, and the control record keeps the
   // same answer as unparsed stdout). The field means what this rule reads it to
   // mean, verified rather than assumed: 77,793 of the after arm's 77,817 edges
   // whose target name is unique — the case where the old choice is provably right —
   // store the target on the edge's own line (99.97%; the control arm reads the same
   // 24 exceptions as 77,768 of 77,792. Both pairs are the recorded gauges
   // `containsEdgesTotal` minus `ambiguousTargetName`, and `edgeLineEqualsTargetLine`
   // minus `ambiguousAndEdgeLineEqualsTargetLine`).
   //
   // "On the line" is exact equality of `line_start`, and those 24 rows are a SPAN
   // shape, not a wrong symbol: every one of them was listed and checked against the
   // source text (record: validation/m14/measurements/containment-inner-line-samples-612.json,
   // probe contains-inner-line-samples-612). In all 24 the edge's line IS a line the
   // name is written on, and the stored span simply OPENS EARLIER — either on the
   // line directly above (17 rows; nlohmann's `lexer::get_decimal_point`, span
   // 171-177 with the edge on 172, line 171 being `JSON_HEDLEY_PURE`; `basic_json::create`,
   // span 410-424, edge 411, line 410 being `JSON_HEDLEY_RETURNS_NON_NULL`) or further
   // up the file (7 rows; fmt's `write2digits`, span 1193-1218 with the edge on 1210,
   // a `typedef struct sha1nfo {…} sha1nfo;` whose edge names the trailing
   // declarator, and the `NLOHMANN_JSON_NAMESPACE_END` macro, whose span is a whole
   // namespace body). The target name is unique in the file by construction — that
   // is what selects these rows — so the same-file preference resolves them
   // correctly; only the equality test is strict, not the resolution.
   //
   // The key ORDER is part of the rule, and the first cut of it got this wrong:
   // `COALESCE(s.is_declaration, 0) ASC` — the definitions-over-declarations
   // preference added earlier in #612 — ran FIRST and outranked the line, so an
   // edge whose child is a PROTOTYPE resolved to the same-named DEFINITION below
   // it. The shape exists in this corpus by name: nlohmann-json's
   // tests/src/unit-class_lexer.cpp stores `scan_string` twice — the one-line
   // `void scan_string(...)` declaration at 18 (is_declaration = 1) and its
   // definition at 19-23 — and carries a `contains` edge from `anonymous@15` to
   // each, on lines 18 and 19. With the declaration preference first, the line-18
   // edge falls to the definition and the two edges collapse onto one symbol; with
   // the order below, each resolves to the symbol its own line names. The two
   // preferences do not conflict when the order is right, because
   // they answer different questions: declaration-vs-definition distinguishes two
   // CANDIDATES for one entity across files, while the line identifies WHICH
   // declaration the edge means — and a declaration and its definition are two
   // distinct stored symbols that the edge's own `line_number` already tells
   // apart. So proximity/identity first, and the declaration preference kept for
   // the case it was added for (the fallback where no candidate sits on the line).
   const resolveContainsTargetStmt = rawDb.prepare(
     `SELECT s.id, s.file_id, f.language FROM brain_symbol s
      LEFT JOIN brain_file f ON f.id = s.file_id
      WHERE s.project_id = ? AND s.name = ?
      ORDER BY (s.file_id = ?) DESC, (s.line_start = ?) DESC, COALESCE(s.is_declaration, 0) ASC, (f.language = ?) DESC, s.id
      LIMIT 1`
   )

   // #737 diagnostics wiring: every batch call site runs through the `stmt`
   // map (originals kept in stmtOriginal) so the diagnose pass can swap in
   // capturing wrappers and restore them afterwards. The per-batch closure is
   // created inside the loop (it needs that batch's tx).
   const stmtOriginal = {
     insertFile,
     insertSymbol,
     insertImport,
     insertRelationship,
     insertTaintSource,
     deleteFileSymbols,
     deleteFileImports,
     deleteFileEmbeddings,
     deleteFileRelationships,
     deleteFileRelationshipsByTarget,
     deleteFileTaints,
     // M72 lead store: participates in the same per-file delete sequence and the
     // same #737 per-statement diagnostics map as every other file-scoped write.
     deleteFileSecurityFlows,
     insertSecurityFlow: securityFlowStmts.insert,
   }
   const stmt: Record<string, any> = { ...stmtOriginal }


   for (let i: any = 0; i < results.length; i += batchSize) {
     const batch = results.slice(i, i + batchSize)
     let batchSymbols = 0, batchRelationships = 0, batchImports = 0
   // M72: security leads are counted per batch like every other write, so a
   // ROLLED-BACK batch cannot leave its leads in the run's total.
   let batchSecurityLeads = 0
   // XL-CONTRACT-REVIEW #10: bridge facts refused by the store loop (same per-batch rule as
   // every other counter — a rolled-back batch does not commit its refusals).
   let batchBridgeFactsRefused = 0
   const batchBridgeRefusalReasons = new Map<string, number>()
 
     const tx = rawDb.transaction((batch: any) => {
       for (const result of batch) {
         if (!result.success) continue
 
         // M68: the relative path is computed from REAL paths on BOTH sides.
         //
         // `projectPath` and `result.filePath` reach this line spelled two
         // different ways, and have done all along. `result.filePath` is the
         // caller's own string — `results.push({ filePath: file, ... })` at the
         // top of this loop, straight out of the `files` list — while
         // `projectPath` is whatever the CALLER passed to indexProjectParallel.
         // bb_edit is the one caller that realpath'd its project root, so for it
         // the pair was `/private/var/folders/X` against `/var/folders/X`: the
         // same directory, two spellings, and `path.relative` between them
         // returned `../../../../var/folders/X/src/a.ts` instead of `src/a.ts`.
         //
         // The consequence was the worst kind of silent. `fileId` below is built
         // from this value, so it matched no existing row, every DELETE ran
         // against zero rows, and the INSERT created a SECOND brain_file row for
         // a file that was already indexed. The file then appeared twice, its
         // symbols appeared twice, and the second bb_edit on that file failed
         // permanently with "symbol is ambiguous". MEASURED: bb_edit was usable
         // exactly ONCE per file on macOS.
         //
         // No bb_edit gate saw it, because every one of them edits each symbol
         // exactly once. A gate that only ever performs the happy path once
         // cannot see a defect that makes the SECOND attempt fail.
         //
         // Both sides are realpath'd HERE rather than at the call sites, because
         // this is the one place the two are combined and seven callers reach it.
         // The file side falls back to its own spelling when realpath throws,
         // which is the create-a-new-file case where the leaf does not exist yet;
         // for that the nearest existing ancestor's spelling is what matters and
         // it is already consistent with the project root.
         const realFilePath = (() => {
           try { return realpathSync(result.filePath) } catch { return result.filePath }
         })()
         let relativePath = path.relative(realpathSync(projectPath), realFilePath)
         const fileId = `${projectId}:${relativePath}`
         // #756: per-file buffer for auto-generated contains edges (see the
         // symbol loop below) — flushed after the file's symbol rows exist.
         const bufferedContains: unknown[][] = []
         // Trace: only log significant files to avoid terminal I/O bottleneck
         const symCount = result.symbols?.length || 0
         const relCount = result.relationships?.length || 0
         // Verbose diagnostic only. This used to be a raw `[STORE]` line on stderr for every file with
         // >50 relationships or >20 symbols — on a real repo that is a wall of same-colour lines between
         // the progress/ETA line and the summary, and it made the messages a user needs (ETA, warnings,
         // verdict) impossible to pick out. `log.debug` keeps the trace for `--verbose` and is silent by
         // default. Aggregates (per-file counts) are not user information; the summary owns them.
         if (relCount > 50 || symCount > 20) {
           log.debug("large file stored", { file: relativePath.split("/").pop(), symbols: symCount, relationships: relCount })
         }         // NO per-file savepoint: a mid-file FK violation rolls back the whole
         // batch (per-batch transaction, skip-and-continue below). The deletes
         // run before every insert and REPLACE precisely so the batch should
         // never see one; if it does, diagnoseBatchFailure (#737) names the
         // exact file and offending statements in the catch.

         // Delete this file's prior rows (and edges touching them) BEFORE the
         // brain_file REPLACE below cascades — keeps REPLACE's ON DELETE
         // CASCADE reach empty, which is what makes FK-ON safe here.
         stmt.deleteFileRelationships.run(projectId, fileId, relativePath)
         // Inbound rows are intentionally LEFT ALIVE: the FK clears their target
         // pointer (`ON DELETE SET NULL`), and the bounded pass re-points them from
         // the pre-parse snapshot (repairInEdges pass 1) or the full pass
         // re-resolves them by name. Deleting them here is unrecoverable on any
         // run that does not re-parse their source file — see the statement's own
         // comment above.
         // Must precede deleteFileSymbols — it resolves the file's symbol ids
         // through brain_symbol, so running it after would delete nothing.
         stmt.deleteFileEmbeddings.run(fileId)
         // M72: the file's security leads are deleted HERE — before the symbol
         // rows go — for the same reason as embeddings: the delete finds the
         // rows through brain_symbol as well as through file_id. This is the
         // stale-lead contract: reindexing a file clears every lead it owned, so
         // a lead the edit removed is GONE (and only re-inserted if the new parse
         // still produces it). Ordered after relationships and before symbols so
         // no FK/REPLACE cascade can pre-empt it.
         stmt.deleteFileSecurityFlows.run(projectId, fileId, fileId, fileId)
         stmt.deleteFileSymbols.run(fileId)
         stmt.deleteFileImports.run(fileId)
 
         // M68: `relativePath` is NOT recomputed here. The line this replaces was
         //
         //   relativePath = result.filePath.replace(projectPath, "").replace(/^\//, "")
         //
         // which is a STRING replace standing in for a path operation, and it
         // OVERWROTE the correct `path.relative(projectPath, result.filePath)`
         // computed 25 lines above. It is only right when `result.filePath`
         // literally contains `projectPath` as a prefix — which is false on
         // macOS, where /var and /tmp are symlinks into /private. There
         // projectPath is the unresolved spelling and result.filePath is a
         // realpath, so the replace matches nothing and `relativePath` becomes
         // the absolute path with its leading "/" stripped.
         //
         // The two spellings then disagree inside the SAME row: `fileId` on line
         // 2191 came from the correct relative path, `relative_path` came from the
         // broken one. So reindexing an already-indexed file computed a fileId
         // that matched no existing row, every DELETE above hit zero rows, and the
         // INSERT created a SECOND brain_file row for the same file — filed under
         // the absolute path.
         //
         // MEASURED, through bb_edit, which is how this was found. Editing ONE
         // symbol in a fresh project left:
         //   brain_file    src/a.ts                  (the original)
         //                 var/folders/.../src/a.ts  (the duplicate)
         //   brain_symbol  alpha  x2
         // and the consequence is that THE SYMBOL COULD NEVER BE EDITED AGAIN —
         // the second edit failed with "symbol alpha is ambiguous; provide
         // filePath and lineStart", permanently, because the duplicate never goes
         // away. bb_edit was usable exactly once per file, on macOS.
         //
         // Not one bb_edit gate caught it, because every one of them edits each
         // symbol exactly once. A gate that only ever does the happy path once
         // cannot see a defect that makes the SECOND attempt fail.
         //
         // `path.relative` is the operation that was always meant here, and it is
         // already what the fileId above uses. If the two ever need to differ,
         // that deserves a loud failure rather than a second spelling.
         const pathLower = relativePath.toLowerCase()
 
         let fileLayer = "core"
         if (
           pathLower.includes("/ui/") ||
           pathLower.includes("/components/") ||
           pathLower.includes("/pages/") ||
           pathLower.includes("/views/")
         ) {
           fileLayer = "ui"
         } else if (
           pathLower.includes("/db/") ||
           pathLower.includes("/database/") ||
           pathLower.includes("/repository/") ||
           pathLower.includes("/storage/") ||
           pathLower.includes("/models/") ||
           pathLower.includes("/schema/")
         ) {
           fileLayer = "db"
         } else if (
           pathLower.includes("/services/") ||
           pathLower.includes("/api/") ||
           pathLower.includes("/controllers/")
         ) {
           fileLayer = "service"
         } else if (isTestFileCandidate(relativePath, result.language)) {
           // THE LAYER PREDICATE IS THE CANONICAL ONE, NOT A SUBSTRING (ledger R8).
           //
           // This branch used to read `pathLower.includes("test") || pathLower.includes("spec")`,
           // which classifies a file by whether those five letters appear anywhere in its path.
           // Measured on this repository: 300 `src/` symbols were classified `test` — every one
           // of them production code — because `latest.ts` contains "test" and `inspection.ts`
           // contains "spec". It even mislabelled `test-classification.ts`, the module that
           // DEFINES the canonical predicate, and `pathing.ts`/`attestation.ts` inherit the same
           // fault. The damage is not cosmetic: `layer` feeds `layerFlow`, the gravity
           // multipliers (a `test` file is down-weighted) and the test census, so production
           // symbols were being discounted in the ranking that decides what the agent reads
           // first. `isTestFileCandidate` already exists for exactly this question and was
           // already imported and used eight lines below for the `is_test_file` column; the two
           // answers must not disagree about the same file.
           fileLayer = "test"
         }
 
         if (result.imports) {
           const hasReact = result.imports.some(
             (i: any) =>
               typeof i.module === "string" &&
               (i.module.includes("react") || i.module.includes("vue") || i.module.includes("svelte")),
           )
           if (hasReact) fileLayer = "ui"
         }
 
         // DECLARED-DIALECT LANGUAGES: `.less` and `.sass` are routed to the CSS
         // grammar because no LESS/indented-Sass grammar is bundled (see the routing
         // table in src/ast/engine.ts, which already documents them as declared). The
         // CSS grammar cannot understand `@variable`, mixin guards or indented syntax,
         // so it reports parse warnings for constructs the file uses CORRECTLY —
         // measured on 0.1.8 as "24 Font Awesome LESS/SCSS syntax errors". Counting
         // those as the file being broken is the wrong claim: the analyzer is
         // incomplete, not the file. They stay declared (the report is still stored)
         // and are counted separately from real syntax errors.
         const DECLARED_DIALECT_EXTS = new Set([".less", ".sass"])
         const fileExt = (relativePath.match(/\.[A-Za-z0-9]+$/)?.[0] ?? "").toLowerCase()
         const declaredDialect = DECLARED_DIALECT_EXTS.has(fileExt)
         const rawSyntaxErrors = result.errors && result.errors.some((e: any) => e.severity === "warning")
         const hasSyntaxErrors = rawSyntaxErrors && !declaredDialect
         if (rawSyntaxErrors && declaredDialect) {
           declaredDialectMetrics.files++
         }
         const errorReport = rawSyntaxErrors ? JSON.stringify(result.errors) : null
 
        // M57.T1 (#789): a test file must be CODE. The old path-substring
        // classifier flagged directory segments with no file-type check — all 30
        // flagged files on the real index were JSON fixtures (M50 receipt:
        // validation/m50/results/A2-test-sources.json). ONE canonical predicate
        // (test-classification.ts) now gates on file type first; the path-shape
        // rules are unchanged and shared with AnalysisExclusions (T5).
        const isTestFile = isTestFileCandidate(relativePath, result.language) ? 1 : 0
        // M72: leads are deduped per FILE by (ruleId, absolute sink line,
        // vulnerability). Container symbols are skipped in pool-worker; this set
        // is the second guard against any remaining duplicate emission (e.g. a
        // macro-expanded body and its declaration) and keeps the stored row count
        // equal to the number of distinct danger sites, not symbol matches.
        const securityLeadKeys = new Set<string>()
 
         // ── W1: the FILE's line count, not the last extracted symbol's line ──
         //
         // This used to be `MAX(symbol.endLine)` — "use max symbol endLine as estimate".
         // That number answers "how far into this file did extraction get", which is a
         // statement about the ANALYZER, and it was being stored in a column the whole
         // product reads as "how long is this file". Measured: 6,198 of 7,556 files wrong,
         // 77,667 lines missing corpus-wide; `bb_analyze mode=stats` published
         // `linesOfCode: 1,664,389` against a true 1,742,430.
         //
         // The parser now reports `lineCount` computed from the bytes (see pool-worker),
         // which is the answer to the question the column actually asks. The symbol-extent
         // fallback is kept ONLY for results that predate the field or a path that could
         // not count (a failed read returns 0) — and it is no longer allowed to stand in
         // for the real number, because keeping the larger of the two would hide exactly
         // the truncated files W2 is about.
         const reportedLines =
           typeof result.lineCount === "number" && result.lineCount > 0
             ? result.lineCount
             : 0
         let lineCount = reportedLines
         if (lineCount === 0 && result.symbols && result.symbols.length > 0) {
           // Fallback: no countable bytes (unreadable file). The symbol extent is a LOWER
           // BOUND here and is labelled as such by being the only value available.
           for (const s of result.symbols) {
             const end = s.endLine ?? s.range?.endLine ?? 0
             if (end > lineCount) lineCount = end
           }
         }
 
         stmt.insertFile.run(
           fileId,
           projectId,
           result.filePath,
           relativePath,
           result.fileHash || "",
           result.sizeBytes || 0,
           lineCount,
           result.lastModified || 0,
           result.language || "unknown",
           result.framework || null,
           hasSyntaxErrors ? 1 : 0,
           errorReport,
           isTestFile,
           fileLayer,
           now,
           now,
           // The analyzer's FileMetadata, which every analyzer returns and this
           // table had nowhere to store. The framework_type column above is the
           // only field ever promoted out of it, so patterns, detectedFrameworks,
           // architecturalInsights, complexity, cyclomaticComplexity and
           // codeQuality were computed for all 29 languages and discarded on the
           // way in. Serialized whole rather than split into columns, matching
           // brain_relationship.metadata, so a field an analyzer adds later needs
           // no migration. See ensureFileMetadataColumn in schema-ddl.ts.
           result.metadata ? JSON.stringify(result.metadata) : null,
             // ── G6: two columns that had NO producer ──────────────────────────
             //
             // `is_documentation` and `is_config_file` exist in brain_file, are READ by
             // doc-engine.ts (`configA = Number(a.is_config_file ?? 0)`) and were written
             // by NOTHING: measured NULL on all 7,556 files across every run. A consumer
             // that filters on them silently treated every file as source.
             //
             // Derived from the stored `language`, which is the strongest signal already
             // available and is language detection's own answer rather than a second,
             // independent guess from the path: markdown/mdx/rst/asciidoc/text are
             // documentation; json/yaml/toml/ini/xml/hcl/terraform are configuration. A
             // file whose language is neither is 0, which is a measurement, not an absence.
             DOC_LANGUAGES.has(String(result.language || "")) ? 1 : 0,
             CONFIG_LANGUAGES.has(String(result.language || "")) ? 1 : 0,
)
 
         // Hoisted per-file index structures — used by both symbol storage and
         // relationship source resolution (which runs outside the symbols block).
         const fileLang = (result.language || "").toLowerCase()
         const phpSymbolIds = new Map<any, string>()
         const symbolStorageId = (symbol: any): string => phpSymbolIds.get(symbol) ??
           `${fileId}:${symbol.name}:${symbol.startLine ?? symbol.range?.startLine ?? 0}`
         if (fileLang === "php") {
           const groups = new Map<string, any[]>()
           for (const symbol of result.symbols ?? []) {
             const key = symbolStorageId(symbol)
             const group = groups.get(key) ?? []
             group.push(symbol)
             groups.set(key, group)
           }
           for (const group of groups.values()) {
             if (group.length < 2) continue
             for (const [index, symbol] of group.entries()) {
               const offset = symbol.startIndex ?? symbol.range?.startIndex ?? index
               const line = symbol.startLine ?? symbol.range?.startLine ?? 0
               phpSymbolIds.set(symbol, `${fileId}:${symbol.name}@${offset}:${line}`)
             }
           }
         }
         // JS-global names are only noise for JS-family languages; a Scala
         // `object Global` or `def process` is a legitimate declaration and
         // must survive indexing. Universal entries below are keywords and
         // synthetic tree-sitter artifacts — noise everywhere. Language-literal
         // words (None/True/False/nil/...) are NOT here: they are legitimate
         // identifiers in verified analyzer output (e.g. TypeScript/C# enum
         // members named `None`) and only the regex fallback path can pick
         // them up as noise (const None = ...), so they are gated on fallback.
         const isFallbackResult = !!result.fallback
         const fallbackEvidence = isFallbackResult ? { method: "regex", evidenceClass: "inferred" } : undefined
         // ONE IMPLEMENTATION, TWO CALLERS: the same factory the companion pass calls. The denylist it
         // returns is built for THIS call and cannot leak into the next file — see the factory's note.
         const { denylist: SYMBOL_NAME_DENYLIST, isStoreable: storeableName } = makeStoreableName(
           isFallbackResult,
           fileLang,
         )
         const nameToSymbol = new Map<string, any>()
         const sourceDeclarationsByOffset = new Map<number, any>()
         const containersByStart: { name: string; start: number; end: number }[] = []
         // M59/#855: intervals of the symbols this file will ACTUALLY STORE, so
         // an edge whose analyzer source is a synthetic scope the store filters
         // reject (anonymous_*/block_N/lambda_N/object_N) can be attributed to
         // the innermost real enclosing symbol instead of losing attribution.
         // Filled in the symbol loop below (needs the storeableName replica).
         // `kind` was added for #879: the OWNER fallback below needs to know
         // whether an enclosing span is a container. The #855 edge path reads
         // only id/start/end, so the extra field changes nothing for it.
         const storeableSpans: { id: string; name: string; start: number; end: number; kind: string }[] = []
         // Hoisted out of the relationship loop: it closes over storeableSpans
         // only, so defining it per relationship would allocate a closure per
         // edge for no reason.
         const enclosingStoreableId = (line: number | null): string | null => {
           // THIN WRAPPER over the module-level scan, so the pass can use the same implementation.
           return enclosingSpanId(storeableSpans, line)
         }
         // #612 follow-up (the SOURCE half of the containment target rule): the
         // innermost STOREABLE span carrying this NAME whose extent covers
         // `line`. A `contains` edge names its container by name only, and the
         // in-memory lookups below are FIRST-WINS — so a name that repeats in the
         // file (cpp's synthetic `anonymous` namespaces, rust's `impl Foo` beside
         // `struct Foo`, zig's `Group`) resolves to the first candidate rather
         // than to the one the edge belongs to. The child's own naming line is a
         // point INSIDE the intended container, so among same-named candidates
         // the innermost one whose extent covers that line is the only reading the
         // edge supports. Scanned backwards over storeableSpans (sorted by start
         // ascending), so the first hit is the innermost. Returns null when NO
         // candidate of that name covers the line — the edge's own evidence cannot
         // place it, and the caller keeps the existing choice rather than inventing
         // one.
         const enclosingStoreableIdByName = (name: string, line: number | null): string | null => {
           // THIN WRAPPER over the module-level scan.
           return enclosingSpanIdByName(storeableSpans, name, line)
         }
         // M59 #879: the innermost storeable NON-container symbol enclosing a
         // span — the lexical owner a nested declaration executes under (a method
         // whose body holds the declaration). Scanned backwards over
         // storeableSpans (sorted by start ascending), so the first hit is the
         // innermost. `sp.start < start` is strict, which excludes the symbol
         // itself and any span sharing its start line, and makes an owner cycle
         // arithmetically impossible.
         const enclosingNonContainerSpanId = (start: number, end: number, selfId: string): string | null => {
           // THIN WRAPPER over the module-level scan.
           return enclosingNonContainerId(storeableSpans, start, end, selfId)
         }
         let firstContainerSymbol: any = undefined
 
         // M51.A1/A3 (#716/#718): the storeable-row replica used by BOTH the
         // owner-assignment path and the relationship-source path. Must stay an
         // exact mirror of the insert-time guards below (denylist, name length,
         // startLine >= 1, artifact-name filter honoring fallback mode).
         // Computing references against the RAW analyzer list is what produced
         // 134,073 orphan owner ids on this repo (whole-repo evidence in
         // docs/m51/PLAN.md): the owner row was skipped by a later filter,
         // leaving every child pointing at a ghost. Consumers JOIN on
         // owner_symbol_id, so a phantom value was already invisible — omitting
         // it removes the lie without changing any read path.
         // `storeableName` comes from makeStoreableName above — ONE implementation.
 
         // M59/#879: hoisted to the FUNCTION scope. The owner fallback helper is
         // defined ABOVE this block and calls it, and a block-scoped name used
         // inside a nested function compiles clean but throws on the call
         // ("CONTAINER_TYPES_LOOKUP is not defined") — the same silent-failure
         // shape this milestone keeps finding in its own instruments. Function
         // scope removes the ordering trap and the three call sites share one list.
         // CONTAINER_TYPES_LOOKUP is hoisted to module scope (mutation-free).

         if (result.symbols) {
           const insertedSymbolIds = new Set<string>()
           // Names that should NEVER become standalone symbols — language keywords,
           // scope objects, and root-level nodes that are always noise.
           // Sort symbols: container types first (class, interface, etc.) so FK
           // references from methods to their containers resolve successfully.
           // CONTAINER_PRIORITY is hoisted to module scope (mutation-free).
           result.symbols.sort((a: any, b: any) => {
             const pa = CONTAINER_PRIORITY[a.type || a.kind] ?? 3
             const pb = CONTAINER_PRIORITY[b.type || b.kind] ?? 3
             return pa - pb
           })
 
           // Pre-build fast lookup structures to eliminate per-symbol O(n) scans.
           // nameToSymbol: first symbol with each name (mirrors Array.find semantics).
           // containersByStart: container symbols sorted by startLine ascending for
           // line-containment lookups (replaces two full-array scans per symbol).
           for (const s of result.symbols) {
             const start = s.startIndex ?? s.range?.startIndex
             if (typeof start === "number" && ["function", "method"].includes(s.kind ?? s.type)) {
               sourceDeclarationsByOffset.set(start, s)
             }
             const nm = s.name || ""
             if (nm && !nameToSymbol.has(nm)) nameToSymbol.set(nm, s)
             // #17 seam repair: elixir function-scope relationship sources carry
             // the arity-qualified identity (`Mod.fn/N` — scopeName = fnId), and
             // the store must resolve that spelling back to the SYMBOL. Without
             // this, every elixir function-sourced edge landed with
             // source_symbol_id NULL (caught by the pipeline e2e through the
             // REAL CLI: `calls` joined via the source symbol read 0 while
             // symbols and docstrings persisted). Register the exact spellings
             // the analyzers emit — `Scope.name` and `Scope.name/arity`.
             const sScope = s.scope || s.ownerName || ""
             if (nm && sScope) {
               const q = `${sScope}.${nm}`
               if (!nameToSymbol.has(q)) nameToSymbol.set(q, s)
               // TASK-112 — THE ARITY WAS READ FROM A KEY PRODUCTION DOES NOT CARRY.
               //
               // `s.metadata?.arity` is written by the elixir analyzer
               // (`real-elixir-analyzer.ts:2667`), and `pool-worker.ts`'s symbol-metadata
               // allowlist does not carry it, so on every production path it is `undefined`
               // and this alias NEVER registered. Measured through both entry points on the
               // same source: `engine.parseFile` -> arity 1 and 2 present;
               // `pool-worker.parseFile` -> `undefined` (task-109 §3.1).
               //
               // THE FACT ALREADY CROSSES, UNDER ANOTHER NAME: the analyzer defines its arity
               // as `const arity = parameters.length` (`real-elixir-analyzer.ts:2552`) and
               // `parameters` IS on the wire (`pool-worker.ts` symbol mapping). So this reads
               // the crossed field instead of widening the allowlist — no new wire key, no new
               // annotation payload. It is inert for any lane that does not use arity-qualified
               // identities, because such a lane never emits a `Scope.name/N` source for the
               // alias to answer.
               //
               // SCOPE, stated: it covers function/method symbols, where that identity holds. A
               // `@callback` symbol carries no `parameters` array, so it derives nothing — the
               // same `undefined` production had before, and no relationship is sourced from a
               // callback (a callback has no body).
               const metaArity = s.metadata?.arity
               const sKind = String(s.type || s.kind || "")
               const sArity =
                 typeof metaArity === "number"
                   ? metaArity
                   : (sKind === "function" || sKind === "method") && Array.isArray(s.parameters)
                     ? s.parameters.length
                     : undefined
               if (typeof sArity === "number" && !nameToSymbol.has(`${q}/${sArity}`)) nameToSymbol.set(`${q}/${sArity}`, s)
               // JAVA-R-A-018 (review 2026-12-26): a Java method-sourced edge spells its
               // source `Owner.method(paramType,...)` (the analyzer's `localOwnerPrefix` for
               // endpoint/config/mapped_column edges). The leaf reduction turns that into
               // `method(...)` which no symbol name carries, so the row persisted with
               // source_symbol_id NULL. Register the SAME spelling as an alias, built from
               // the analyzer's own signature rule (`param.type || "unknown"`, comma-joined).
               // Inert for any lane that does not emit a signature-qualified source.
               if ((sKind === "function" || sKind === "method") && Array.isArray(s.parameters)) {
                 const sig = s.parameters.map((p: any) => String(p?.type ?? "unknown")).join(",")
                 const sigKey = `${q}(${sig})`
                 if (!nameToSymbol.has(sigKey)) nameToSymbol.set(sigKey, s)
               }
             }
             const k = s.type || s.kind || "unknown"
             if (CONTAINER_TYPES_LOOKUP.has(k)) {
               const cStart = s.startLine ?? s.range?.startLine ?? 0
               const cEnd = s.endLine ?? s.range?.endLine ?? cStart
               containersByStart.push({ name: nm, start: cStart, end: cEnd })
             }
           }
           containersByStart.sort((a, b) => a.start - b.start || b.end - a.end)

           // M59/#855: build the storeable-interval index used by the
           // relationship-source fallback below. Sorted by start ascending, so a
           // backwards scan returns the INNERMOST enclosing span first.
           // THE BUILD IS HOISTED, INCLUDING ITS SORT. `storeableName` is passed IN as the predicate
           // rather than read from module scope — see the note below: it is PER-CALL MUTABLE STATE and
           // a module-level denylist would leak the fallback entries across files.
           storeableSpans.push(...buildStoreableSpans(result.symbols, fileId, storeableName, fileLang === "php" ? symbolStorageId : undefined))
           // First container-kind symbol in sorted order (used for this/self resolution)
           const INTRA_CONTAINER_KINDS = new Set(["class", "interface", "struct", "trait", "enum", "object", "actor", "impl"])
           firstContainerSymbol = result.symbols.find((s: any) => INTRA_CONTAINER_KINDS.has(s.type || s.kind || "unknown"))
 
           // Pre-build contains-pair set for O(1) dedupe of auto-generated contains
           // relationships (replaces per-symbol O(rels) scan).
           const containsPairs = new Set<string>()
           if (result.relationships) {
             for (const r of result.relationships) {
               if ((r.type || r.relationshipType || "") !== "contains") continue
               const rSrc = r.source || r.sourceId || r.fromSymbol || r.from || ""
               const rTgt = r.target || r.targetId || r.toSymbol || r.to || ""
               // L-4: THE LEAF KEY IS NOT ENOUGH, AND THE FAILURE IS MEASURED.
               //
               // The leaf reduction below is right for what it was built for (colon-bearing
               // xml names, proven 1.0x on two repositories). But it keys on the LEAF of a
               // name the analyzer may have emitted QUALIFIED. A Dart `contains` from
               // `Drawable` to `draw` arrives here with rTgt = `Drawable.draw`, whose leaf
               // is `Drawable.draw`, not `draw` — while the guard at the writer probes
               // `symbol.name` = `draw`. The keys differ by construction, the guard never
               // fires, and the SAME containment fact is stored twice under two ids:
               //
               //   ...inherit.dart:Drawable:1:draw:contains:2:<symbolId>
               //   ...inherit.dart:Drawable:1:Drawable.draw:contains:2
               //
               // Measured on a 4-line Dart fixture: 3 duplicate groups from 1 file. On the
               // live store: 5,126 groups / 5,392 excess rows, `contains` 4,166 of them.
               //
               // This is the fix the note below already prescribes: "a shape-appropriate leaf
               // (strip `:<digits>` from ids, then take the last colon segment) OR A KEY OVER
               // RESOLVED IDS is what the guard actually needs". Take the last colon segment
               // of the qualified spelling too, so `Drawable.draw` and `draw` agree.
               const srcLeaf = rSrc.replace(/^.*:([^:]+):?\d*$/, "$1")
               const tgtLeafRaw = rTgt.replace(/^.*:([^:]+):?\d*$/, "$1")
               // The QUALIFIED tail: `A.b.c` -> `c`. Applied to the target only, so the
               // owner half keeps the behaviour the xml measurement validated.
               //
               // AB-2: THE SOURCE NEEDS IT TOO, AND ONLY FOR PATH-SHAPED SOURCES. The JSON lane
               // emits BOTH endpoints as qualified paths (`libs.Clean 2.4[0]` -> `libs.Clean
               // 2.4[0].name`), while the writer below probes leaf names (`4[0]` -> `name`). With
               // the reduction applied to one half only, every JSON containment is stored TWICE —
               // once by the analyzer with `endpoints: "qualified_path"` and once by the
               // synthesized owner pass with `endpoints: null`. Measured: lodash 0 -> 52 groups,
               // cloogle.org 37 -> 160 (131 in one `libs.json`), both exactly the pairs whose
               // source carries a dot. The xml evidence above is untouched: an xml source is
               // colon-shaped and contains no dot, so this reduction is the identity for it.
               const srcLeafTail = srcLeaf.includes(".") ? srcLeaf.split(".").pop()! : srcLeaf
               const tgtLeaf = tgtLeafRaw.includes(".") ? tgtLeafRaw.split(".").pop() : tgtLeafRaw
               if (srcLeaf && tgtLeaf) {
                 // Space separator (deliberate): must match the has() lookup
                 // below. Symbol names containing spaces (e.g. F# backtick
                 // names) can only cause a benign false-positive dedupe that
                 // skips a redundant edge — never a missing relationship.
                 containsPairs.add(`${srcLeaf} ${tgtLeaf}`)
                 containsPairs.add(`${tgtLeaf} ${srcLeaf}`)
                 // AB-2: ALSO register the SHORT source leaf. This is ADDITIVE ON PURPOSE — it can
                 // only make the guard fire MORE often, never less, so no edge that deduped before
                 // can start duplicating.
                 //
                 // The JSON lane emits BOTH endpoints as qualified paths (`libs.Clean 2.4[0]` ->
                 // `libs.Clean 2.4[0].name`) while the writer probes the owner leaf and
                 // `symbol.name`. Keyed on the long source spelling the guard never matched, so
                 // every JSON containment was stored twice — once by the analyzer with
                 // `endpoints: "qualified_path"`, once synthesized with `endpoints: null`.
                 // Measured: lodash 0 -> 52 groups, cloogle.org 37 -> 160 (131 in one `libs.json`).
                 //
                 // Registering the short form ALONGSIDE the long one is what keeps the YAML lane
                 // intact: a YAML owner's id embeds its DOTTED name (`.github.workflows.ci-bun`),
                 // so the writer legitimately probes the long spelling and needs that key present.
                 // Replacing instead of adding fixed JSON and broke YAML (0 -> 26 groups).
                 if (srcLeafTail && srcLeafTail !== srcLeaf) {
                   containsPairs.add(`${srcLeafTail} ${tgtLeaf}`)
                   containsPairs.add(`${tgtLeaf} ${srcLeafTail}`)
                 }
               }
             }
           }
 
           for (const symbol of result.symbols) {
             // Skip symbols that would cause SQL insert failures
             const symbolKind = symbol.type || symbol.kind || "unknown"
             const symbolName = symbol.name || ""
             // Denylist: filter language keywords and scope artifacts regardless of kind
             if (SYMBOL_NAME_DENYLIST.has(symbolName)) continue
             // Skip symbols with empty or extremely long names
             if (!symbolName || symbolName.length > 500) continue
             // Skip symbols with invalid start lines
             const ssLine = symbol.startLine ?? symbol.range?.startLine ?? 0
             if (ssLine < 0) continue
             const symbolStartLine = symbol.startLine ?? symbol.range?.startLine ?? 0
             const symbolEndLine = symbol.endLine ?? symbol.range?.endLine ?? symbolStartLine
             // Skip import-only symbols — external type references extracted from
             // import statements. These have line 0, no owner, and are never
             // project-declared classes. Examples: Boolean, File, PsiModifier, etc.
             // Top-level declarations (class/interface/enum/trait/struct) with
             // explicit kind are kept even at line 0 (e.g., Kotlin top-level classes).
             const TOP_LEVEL_CONTAINER_KINDS = new Set([
               "class", "interface", "enum", "trait", "struct", "module", "namespace", "type"
             ])
             const ownerName = symbol.ownerName || symbol.scope || ""
             if (symbolStartLine === 0 && !ownerName && !TOP_LEVEL_CONTAINER_KINDS.has(symbolKind)) continue
             const symbolStartIndex = symbol.startIndex ?? symbol.range?.startIndex ?? null
             const symbolEndIndex = symbol.endIndex ?? symbol.range?.endIndex ?? null
 
             // EVERY SYMBOL GETS AN EMBEDDING (AB-1's other half, found by verify-embedding-coverage).
             //
             // This used to be `if (symbol.snippet && symbol.snippet.length > 0)`, so a symbol whose
             // analyzer did not attach a snippet was silently never queued — not deferred, not
             // retried, never mentioned. Measured on the gate fixture: 11 of 14 symbols covered and
             // the three missing ones were exactly the members that carry no body (a property, a
             // getter, a constant). On the live 420k store the same shape is AB-1: bodyless symbols
             // were 1,546 of 3,576 and every one of them was absent from the vector layer.
             //
             // The snippet is an OPTIMISATION of the text, not a precondition for having a vector. A
             // symbol always has a name, so it always has something to embed. `buildEmbeddingText`
             // is TOTAL — it cannot return an empty string — which is what makes coverage 100% by
             // construction rather than by the data happening to carry bodies.
             //
             // THE TEXT IS NOW IDENTITY-SHAPED (validation/ab/EMBEDDING-CURE.md): the body used to
             // be the whole 4,000-char snippet, and 64% of those characters belonged to JSON/YAML/
             // Markdown keys whose bodies are other keys. `fileLang` is the stored detection result
             // for THIS file, so the policy is chosen from the same language value the row will
             // carry in `brain_file.language`.
             const symbolId = symbolStorageId(symbol)
             semanticBatch.push({
               symbolId,
               fileId,
               name: symbol.name,
               kind: symbolKind,
               snippet: buildEmbeddingText({
                 name: symbol.name,
                 qualified_name: (symbol as any).qualifiedName,
                 symbol_type: symbolKind,
                 docstring: (symbol as any).docstring,
                 source_text: symbol.snippet,
                 language: fileLang,
               }),
             })

             let ownerSymbolId: string | null = null
             const _ownerName = symbol.ownerName || symbol.scope
             if (_ownerName) {
               const parentSymbol = nameToSymbol.get(_ownerName)
               const ownSymbolId = symbolId
               // #612 (the structural twin of the containment source rule): the
               // lookup above is FIRST-WINS, so a file that repeats a container
               // name assigns this symbol's owner to whichever declaration the
               // analyzer emitted first — and the store then emits its OWN
               // `contains` edge from that owner, which asserts ENCLOSURE. An
               // owner whose extent does not cover the child's own naming line
               // therefore contradicts the edge it just emitted. Prefer the
               // innermost same-name candidate whose extent COVERS that line; a
               // name whose candidates all fail the enclosure test keeps the
               // historical choice rather than inventing one. MEASURED before
               // landing over the ten pinned heavy repos — owned symbols with a
               // line / owner name not unique in its file / owner does NOT enclose
               // its child / of those, a covering candidate of the same name
               // exists (records:
               // validation/m14/measurements/containment-owner-span-612.before.json and
               // validation/m14/measurements/containment-owner-span-612.json, probe
               // contains-owner-span-612):
               //   nlohmann-json cpp  5,621 / 2,024 /  1,661 / 1,156
               //   fmt cpp            1,968 /   840 /    535 /   532
               //   jq c                 521 /   228 /      0 /     0
               //   sqlite c           4,946 /   142 /     11 /    11
               //   ripgrep rust       3,773 / 2,888 /  2,135 / 2,135
               //   cargo rust         6,914 / 5,021 /  3,064 / 3,064
               //   go-tools go        9,354 / 1,068 /  3,290 /    51
               //   terraform go      20,312 / 1,444 / 10,450 /    10
               //   zls zig            1,706 /   196 /     24 /    24
               //   zig zig           71,957 / 12,421 / 8,097 / 7,153
               // The go rows are why the test is ENCLOSURE, not the name alone:
               // Go's owner contract is a receiver TYPE, and the language allows
               // that type in another file, so go-tools' 3,290 contradicted owners
               // (terraform's 10,450) are not name collisions at all — only 51
               // (resp. 10) have a covering same-name candidate to prefer, and the
               // rest keep the analyzer's owner rather than a nearer name that is
               // not it. Where the current owner DOES enclose but a deeper
               // same-name candidate also does, the innermost still wins — the
               // reading the edge-source rule uses (nlohmann-json: 1,170 rows
               // change owner, 1,156 of them contradicted).
               // Owner spellings reach here qualified in several languages
               // (`ns.Class`, cpp's `Class::member` scope, rust's impl-target
               // path). Try the exact spelling first — a same-file symbol really
               // can be named with dots — then its leaf, the same order the
               // edge-source rule uses.
               const ownerLeaf = String(_ownerName).split(/[:.]/).filter(Boolean).pop() ?? String(_ownerName)
               const coveringOwnerId =
                 enclosingStoreableIdByName(String(_ownerName), symbolStartLine) ??
                 (ownerLeaf !== String(_ownerName) ? enclosingStoreableIdByName(ownerLeaf, symbolStartLine) : null)
               if (coveringOwnerId && coveringOwnerId !== ownSymbolId && String(_ownerName) !== String(symbol.name)) {
                 ownerSymbolId = coveringOwnerId
               }
               // M51.A1: the old unconditional `${ownerName}:0` module fallback
               // wrote ids that can never resolve (no stored row can have line
               // 0 with an owner), and a same-named parent would self-own. If
               // the named parent is not a storeable row, leave the owner NULL.
               if (!ownerSymbolId && parentSymbol && parentSymbol.name !== symbol.name) {
                 const parentStartLine = parentSymbol.startLine ?? parentSymbol.range?.startLine ?? 0
                 // IX-T1: `parentSymbol` came from `nameToSymbol.get(_ownerName)`, a FIRST-WINS map
                 // over bare NAMES. Nothing above checked that it actually CONTAINS the child, so a
                 // repeated name made an unrelated declaration the owner. The branch above
                 // (`enclosingStoreableIdByName`) does exactly that containment test; this fallback
                 // was the one path that skipped it.
                 //
                 // Concretely: the typescript analyzer publishes `scope` as the module leaf name, so
                 // every top-level function in `fingerprint.ts` carries scope="fingerprint". The file
                 // also declares an interface PROPERTY named `fingerprint` (line 208), so the bare-name
                 // lookup returned that property, and all 8 top-level functions plus the interface
                 // itself became its children — an owner at line 208 owning a function at line 25.
                 // Measured before: 15,293 of 104,842 owned symbols (14.6%) named an owner that does
                 // not contain them; 222 had the owner START after the child, collapsing onto 28
                 // owners with common names (`fingerprint`, `run`, `handler`, `server`).
                 //
                 // Tested on the child's naming line, matching the branch above; a parent that does
                 // not cover it leaves the owner NULL, and M51.A1 below already prefers that to an
                 // invented owner.
                 if (storeableName(parentSymbol.name, parentStartLine)) {
                   const parentEndLine = typeof parentSymbol.endLine === "number" ? parentSymbol.endLine : null
                   const covers = parentStartLine > 0 && symbolStartLine >= parentStartLine &&
                     (parentEndLine === null || symbolStartLine <= parentEndLine)
                   if (covers) ownerSymbolId = symbolStorageId(parentSymbol)
                 }
               }
             } else {
               // No ownerName/scope — derive from line-range containment.
               // Only assign owners to symbols that are typically contained
               // (methods, functions, constructors, fields). Top-level declarations
               // like classes, interfaces, enums should NOT get fallback owners.
               const OWNABLE_TYPES = new Set([
                 "method", "function", "constructor", "field", "property",
                 "variable", "prop", "rune", "reactive",
               ])
               const symbolType = symbol.type || symbol.kind || "unknown"
               if (OWNABLE_TYPES.has(symbolType)) {
                 // Tier 1: Exact line-range containment (tree-sitter parsed results).
                 // containersByStart is sorted ascending by start; the first
                 // container whose [start,end] encloses the symbol wins (widest
                 // container first on equal starts), preserving original scan order.
                 for (const c of containersByStart) {
                   if (c.start >= symbolStartLine) break // sorted: no later container starts earlier
                   if (c.name === symbol.name) continue
                   // M51.A1: a container the insert filters will skip is not an
                   // owner — keep searching for an outer storeable container.
                   if (!storeableName(c.name, c.start)) continue
                   // #612: containment must be STATED, not assumed. The loop
                   // guard above (`c.start >= symbolStartLine → break`) means
                   // every container reachable here starts BEFORE the symbol, so
                   // `c.end >= symbolEndLine` is the only test that can be
                   // satisfied by a container that actually encloses it. A
                   // degenerate container (`c.end === c.start`) used to be
                   // accepted outright — and it CANNOT be a container here: its
                   // whole extent is one line that begins before the symbol's
                   // first line, so the tree has already said it does not contain
                   // the symbol. Measured 2026-09-25 over five real systems
                   // corpora (go-tools 5,937 · nlohmann-json 1,575 · zls 606 ·
                   // fmt 322 · jq 39 = 8,479 assignments): every analyzer-path one
                   // was cross-line with respect to the symbol, and the only
                   // 5 fallback-path ones are handled by Tier 2 below. Not one
                   // was same-line containment, which is the case the clause
                   // would have had to serve to be truthful. It was handing
                   // every go package-clause symbol (`main:1-1`) ownership of
                   // every file-scope function below it, and every cpp type alias
                   // or one-line forward declaration (`json:32-32`) ownership of
                   // the functions that followed.
                   if (c.start > 0 && c.end >= symbolEndLine) {
                     ownerSymbolId = `${fileId}:${c.name}:${c.start}`
                     break
                   }
                 }
                 // Tier 2: Nearest preceding container.
                 //
                 // #612: this rule is gated on the REGEX FALLBACK path, which is
                 // the only path it was ever truthful for — and its own comment
                 // said so. The fallback emits flat single-line symbols with no
                 // containment information (`extractBasicSymbols` writes
                 // `startLine: i + 1, endLine: i + 1`), so nearest-preceding is
                 // the only available approximation. On the ANALYZER path the
                 // tree gives every container a real extent, and a container
                 // whose recorded `end` is before the symbol's `start` is a
                 // contradicted fact, not an approximation: the analysis says it
                 // does not contain the symbol. Assigning it anyway is how this
                 // lane fabricated ownership — measured 2026-09-25 across five
                 // real systems corpora (nlohmann-json 125, zls 78, fmt 84, jq 6,
                 // go-tools 2 = 295 assignments): EVERY one was analyzer-path and
                 // ended-before, and ZERO came from the fallback this rule was
                 // written for. The reported defect was `cpp engine.cpp
                 // run_engine` — a file-scope function owned by `Engine` merely
                 // because the class precedes it (`go Sqrt@main`, `zig
                 // render@Palette` had the same shape). Tier 1 above already
                 // accepts a degenerate single-line container (`c.end ===
                 // c.start`), so nothing the analyzer path could place is lost
                 // here; it is confined to the path whose ranges it was meant
                 // for. Unlike the earlier M59/#879 additive rule (which runs
                 // only when an owner is still NULL), this is corrected in place:
                 // the fabricated owners simply stop being written.
                 if (!ownerSymbolId && isFallbackResult) {
                   for (let ci = containersByStart.length - 1; ci >= 0; ci--) {
                     const c = containersByStart[ci]
                     if (c.start >= symbolStartLine) continue
                     if (c.name === symbol.name) continue
                     if (!storeableName(c.name, c.start)) continue
                     ownerSymbolId = `${fileId}:${c.name}:${c.start}`
                     break
                   }
                 }
               }
             }
 
             // M59 #879: a symbol every derivation above left OWNERLESS, whose
             // span sits inside a storeable NON-container symbol, gains that
             // symbol as its owner. #866 made an anonymous body's `val` member a
             // real symbol and attributed the initialiser's call to it, but the
             // member was stored with `owner_symbol_id = NULL` — so bb_graph's
             // answer named `a` and no owner chain connected it to the method the
             // agent asked about (the M59 "unrecognisable subject" defect).
             //
             // STRICTLY ADDITIVE, by construction: it runs only when ownerSymbolId
             // is still null, so NO existing owner can change — and it prefers the
             // innermost container-free holder over the container, so a member of a
             // body is owned by the body's enclosing method, not by an outer class.
             // Additions measured on the 150-file corpus slices before landing:
             // scala 514, java 128, kotlin 32, typescript 11, groovy 0 — dominated
             // by nested methods (388) and constants inside a method body (101).
             if (!ownerSymbolId && !CONTAINER_TYPES_LOOKUP.has(symbol.type || symbol.kind || "unknown")) {
               const enclosingNonContainer = enclosingNonContainerSpanId(symbolStartLine, symbolEndLine, symbolId)
               if (enclosingNonContainer) ownerSymbolId = enclosingNonContainer
             }

             // Verified analyzer output gets the narrow (hard-artifact) name
             // filter only — soft rules (quotes, parentheses, whitespace,
             // numeric prefixes, punctuation) are legitimate symbol contracts
             // (CSS selectors, Markdown headings, F# active patterns, YAML
             // merge keys). The regex fallback path gets the strict filter.
             if (fileLang === "php" && _ownerName && typeof symbolStartIndex === "number") {
               const owners = result.symbols.filter((candidate: any) => {
                 const start = candidate.startIndex ?? candidate.range?.startIndex
                 const end = candidate.endIndex ?? candidate.range?.endIndex
                 return candidate !== symbol && candidate.name === _ownerName &&
                   CONTAINER_TYPES_LOOKUP.has(candidate.kind ?? candidate.type) &&
                   typeof start === "number" && typeof end === "number" &&
                   start <= symbolStartIndex && end >= (symbolEndIndex ?? symbolStartIndex)
               }).sort((a: any, b: any) => (b.startIndex ?? b.range?.startIndex) - (a.startIndex ?? a.range?.startIndex))
               if (owners.length) ownerSymbolId = symbolStorageId(owners[0])
             }
             // LANGUAGE-SCOPED: `arguments` is a JavaScript implicit binding and an ordinary
             // Kotlin/Java/C/Rust declaration. The blanket list dropped every real declaration of
             // it at store time — measured 0 symbols named `arguments` in kotlin/java/c/rust/swift/
             // typescript stores while the Kotlin corpus declares 27 of them, which cost 17
             // bindable `overrides` rows plus 50 further Kotlin rows.
             const nameIsArtifact = isFallbackResult
               ? isIndexArtifactNameStrict(symbol.name, fileLang)
               : isIndexArtifactName(symbol.name, fileLang)
             if (symbolStartLine < 1 || nameIsArtifact) continue
             stmt.insertSymbol.run(
               symbolId,
               projectId,
               fileId,
               symbol.name,
               symbol.qualifiedName || symbol.name,
               symbolKind,
               symbolStartLine,
               symbolEndLine,
               symbolStartIndex,
               symbolEndIndex,
               // SC-16: NEVER FABRICATE A VISIBILITY. This was `symbol.visibility || "public"`,
               // which turned "the analyzer did not report visibility" into the positive claim
               // "this symbol is publicly exported". Measured consequence: 80,781 non-code
               // symbols (json 46,339, markdown 29,437, graphql 4,203, yaml 741, toml 61) carried
               // visibility='public' with no analyzer behind it, and `doc-engine.ts:1313` reads
               // exactly that value to decide a symbol is an EXPORT — so every data symbol became
               // a documentation export.
               //
               // An absent fact is absent. NULL lets a consumer distinguish "declared public"
               // from "not declared", which is the distinction the column exists to carry.
               symbol.visibility || null,
               symbol.parameters ? JSON.stringify(symbol.parameters) : null,
               symbol.returnType || null,
               symbol.qualifiedCalls ? JSON.stringify(symbol.qualifiedCalls) : null,
               symbol.complexity || 1,
               symbol.apiContractPath || null,
               symbol.gravityScore ||
                 (symbol.complexity || 1) *
                   (symbol.visibility === "public" || symbol.visibility === "export" ? 1.5 : 1.0),
               symbol.layer || fileLayer,
               ownerSymbolId,
               // Use metadata in annotations if present, otherwise decorators
               symbol.metadata
                 ? JSON.stringify(symbol.metadata)
                 : symbol.decorators
                   ? JSON.stringify(symbol.decorators)
                   : null,
               symbol.isAsync ? 1 : 0,
               symbol.isStatic ? 1 : 0,
               symbol.isAbstract ? 1 : 0,
               // DB-T1: these three were DECLARED in the DDL, carried across the
               // worker hop (`pool-worker.ts` sets `out.isOverride`/`isGetter`/
               // `isSetter`), and then dropped here — the INSERT named 31 of the
               // table's 34 columns and these were the three it omitted. Measured
               // before this binding: NULL on 215,849 of 215,849 rows while the
               // control columns in the SAME statement (`is_async`, `is_static`,
               // `is_abstract`) were populated on 215,849 each, which is why the
               // empty columns read as a schema problem when they were a seam
               // problem. The comment at `pool-worker.ts:2121` asserted the INSERT
               // "names is_override, is_getter, is_setter" — it did not, and that
               // prose is why three lanes read the code as already fixed.
               // `true` writes 1; absent or explicitly false writes NULL, which is
               // exactly the tri-state `is_declaration` beside it already uses and
               // the rule `pool-worker.ts:2128-2135` states ("false and ABSENT are
               // one fact downstream; NULL means never classified").
               symbol.isOverride === true ? 1 : null,
               symbol.isGetter === true ? 1 : null,
               symbol.isSetter === true ? 1 : null,
               symbol.genericParameters ? JSON.stringify(symbol.genericParameters) : null,
               // M35 pre-work: persist the analyzer-extracted docstring. The
               // column existed in the schema but was never bound here, so
               // every brain_symbol.docstring was NULL — silently disabling
               // docstring-based evidence matching in bb_doc (feature/api
               // lexical SQL) and degrading symbol-mode doc facts.
               symbol.docstring || null,
               // The symbol's own source text, bounded. Content search selects
               // name/qualified_name/docstring, so without this a word that
               // appears ONLY inside a function was unreachable by every
               // retrieval path — 27% of body-only words on rake, 38% on
               // ripgrep. The body was in the database only as a
               // 50-dimensional hash, which cannot be queried by word.
               boundSourceText(symbol.snippet, symbolStartLine, symbolEndLine),
               // #837: the DDL column (scope_kind) and the typed schema
               // existed for years while this INSERT silently omitted them —
               // every scope value every analyzer emitted died at the store
               // seam. Bound by the M60.P1 enumeration; the payload-seam
               // matrix's rot-check fails the moment this binding disappears.
               symbol.scope || null,
               // #612: the declaration/definition fact, the same seam class as
               // docstring (M35) and scope_kind (#837) — the analyzers publish
               // it, the worker carries it, and the resolver reads it. Unlike
               // those two this column is NEW, so the binding is the only
               // writer and a NULL means "definition or undistinguishing
               // language".
               symbol.isDeclaration ? 1 : null,
               // M60/SDJ-8: the type hierarchy, published by every analyzer on
               // symbol.metadata.superTypes and discarded here. Without it the
               // cross-file `overrides` retarget cannot run: brain_symbol held no
               // heritage data, so the post-index pass could only resolve an
               // override's target by NAME, which resolves the wrong parent
               // perfectly happily. Measured on scala3: 45.5% of low-confidence
               // override rows pointed at a supertype that does not declare the
               // overridden method. NULL means "declares no supertypes", which is
               // also the honest reading of a symbol with no heritage.
               Array.isArray(symbol.metadata?.superTypes) && symbol.metadata.superTypes.length > 0
                 ? JSON.stringify(symbol.metadata.superTypes)
                 : null,
               now,
               now,
             )
             batchSymbols++
             insertedSymbolIds.add(symbolId)
             // M72: persist the spec engine's leads for this symbol into
             // brain_security_flow. The file-scoped delete for this file already
             // ran earlier in the per-file sequence (before brain_symbol was
             // deleted), so this insert only adds the leads the NEW parse emitted.
             // `securityFlows` is attached by pool-worker; the stored symbol id is
             // computed HERE, which is why the worker cannot persist them itself.
             {
               const rawSecurityFlows = (symbol as any).securityFlows
               if (Array.isArray(rawSecurityFlows) && rawSecurityFlows.length > 0) {
                 const securityFlows = rawSecurityFlows.filter((lead: any) => {
                   const relativeSinkLine = Number(lead?.evidence?.sink?.line ?? 0)
                   const absoluteSinkLine =
                     symbolStartLine + (Number.isFinite(relativeSinkLine) && relativeSinkLine > 0 ? relativeSinkLine - 1 : 0)
                   const key = `${String(lead?.ruleId ?? "?")}|${absoluteSinkLine}|${String(lead?.vulnerability ?? "?")}`
                   if (securityLeadKeys.has(key)) return false
                   securityLeadKeys.add(key)
                   return true
                 })
                 if (securityFlows.length > 0) {
                   // Through the `stmt` map, not the raw prepared handle: #737
                   // swaps these entries with capturing wrappers when a batch
                   // rolls back, so a security-row failure gets the same
                   // file/statement diagnosis as every other write.
                   const persisted = persistSecurityLeads(
                     { deleteForFile: stmt.deleteFileSecurityFlows, insert: stmt.insertSecurityFlow },
                     {
                       projectId,
                       fileId,
                       relativePath,
                       symbolId,
                       symbolStartLine,
                       language: fileLang,
                       isTestFile: isTestFile === 1,
                     },
                     securityFlows,
                     now,
                   )
                   batchSecurityLeads += persisted.inserted
                 }
               }
             }
             // Universal contains relationship — owner→owned containment even
             // when analyzers have scope tracking bugs or when WASM fallback
             // skips the analyzer.
             // M51.A1 (#716): the storeable-replica guard above already proves
             // the owner id will exist as a row, so the old
             // insertedSymbolIds.has() check is gone — it also silently dropped
             // the edge for forward-declared containers (declared after their
             // members in the analyzer output). Both endpoints now resolve by
             // construction: owner via storeableName, child via the insert above.
             // An `Instance` symbol is named after the type it instantiates, so
            // containing it would assert the module DECLARES that type. The
            // relationship is already carried by `implements`; the containment is
            // not a fact about this module. Haskell publishes these; the KIND,
            // not the language, decides.
            if (ownerSymbolId && symbol.kind !== ASTEngine.SymbolKind.Instance) {
               // Dedup: skip if the engine already generated a contains for this (owner, child) pair
               //
               // THE KEYS DID NOT AGREE, and only on the CHILD half — found by xml-lane (2026-10-10,
               // `b92ea6fda`), repaired here with the fix it measured (`f0b9b15c9`). The set is built
               // with BOTH ends leaf-reduced (`${srcLeaf} ${tgtLeaf}`, `:3652-3659`) while this lookup
               // reduced only the owner and probed the child RAW. For any child name bearing a colon
               // the keys differ by construction, the guard never fires, and a containment edge the
               // analyzer already emitted is written a SECOND time. Proven exactly on one file:
               // analyzer 294 + synthesized 217 = store 511, and replaying the indexer's own two
               // regexes over the symbol table predicts 217, all colon-named.
               //
               // THE OWNER REGEX IS DELIBERATELY LEFT ALONE, and that is the whole of what a first,
               // "symmetric" repair got wrong. Applying the BUILD-SITE regex
               // (`/^.*:([^:]+):?\d*$/`) to an `ownerSymbolId` — which always ends `:<line>` —
               // captures the LINE NUMBER as the leaf: `.*:` is greedy to the last colon and `\d*$`
               // then matches empty, so `proj:…:xsl:stylesheet:1` yields `1`, not `stylesheet`. This
               // site's `:\d+$` anchors the digit run into a REQUIRED suffix, so it captures the NAME.
               // Measured on xml's own probe, same 300-file draw, `emitted` 4,375 in every arm:
               //     HEAD (the defect)                  stored  7,649   ratio  1.748x
               //     symmetric repair (both ends)       stored 55,734   ratio 12.74x   <- 7.3x WORSE
               //     CHILD-ONLY, owner untouched        stored  4,369   ratio  0.999x   <- this
               // and reproduced on a second repository (dbeaver, 300 files): emitted 23,742 = stored
               // 23,742, exactly 1.0.
               //
               // SO `containsPairs` IS NOT A LEAF-KEYED SET in the way its build site suggests: the
               // same regex yields a usable leaf from a NAME and a LINE NUMBER from an ID. No future
               // repair may reuse one regex on both sides; a shape-appropriate leaf (strip `:<digits>`
               // from ids, then take the last colon segment) or a key over resolved ids is what the
               // guard actually needs if it is ever generalised.
               const ownerLeaf = ownerSymbolId.replace(/^.*:([^:]+):\d+$/, "$1")
               const childLeaf = String(symbol.name).replace(/^.*:([^:]+):?\d*$/, "$1")
               const alreadyHasContains = containsPairs.has(`${ownerLeaf} ${childLeaf}`)
               if (!alreadyHasContains) {
                 const fileCount = (fileRelCounters.get(fileId) || 0) + 1
                 fileRelCounters.set(fileId, fileCount)
                 // #756: BUFFER, do not insert here. This loop may reference a
                 // container symbol whose row has not been inserted yet (same
                 // CONTAINER_PRIORITY class, raw analyzer order) — an immediate
                 // insert is an intra-transaction forward FK reference that
                 // rolls back the whole batch under FK-ON (22 diagnosed
                 // rollbacks on a cold repo index; years of FK-OFF hid this).
                 // All buffered edges flush AFTER the full symbol loop below,
                 // when every referenced row exists.
                 // ── K16/K17: THE ID MUST NAME THE SAME LINE THE ROW STORES ──────
                 //
                 // This id used a per-file ORDINAL (`fileCount`), while the row's
                 // `line_number` is the member's real declaration line. So `id` and
                 // `line_number` encoded two different things under one `:<type>:<line>`
                 // suffix, and any consumer recovering the line from the id got a counter.
                 // Measured: 4,136 of 200,000 sampled edges (2.07%) disagreed, and they
                 // were ALL `contains` — the shape was id-tails 1,2,3,4 against stored lines
                 // 10,11,15,16.
                 //
                 // The ordinal was not decoration: it made the id unique per file, because
                 // one owner can contain several same-named members and `(owner, name, line)`
                 // alone would collide. The uniqueness is kept by appending the member's own
                 // SYMBOL ID, which is already unique, rather than a counter — so the line
                 // segment of the id becomes truthful while the id stays unique.
                 bufferedContains.push([
                   `${projectId}:rel:${ownerSymbolId}:${symbol.name}:contains:${symbolStartLine ?? fileCount}:${symbolId}`,
                   projectId,
                   ownerSymbolId,
                   symbolId,
                   null,          // source_external
                   symbol.name,   // target_external
                   "contains",
                   isFallbackResult ? 0.5 : 1.0,
                   null,
                   // M59/#821: this auto-generated containment edge has no call
                   // site, but it does have a NAVIGABLE site — the member's own
                   // declaration line, which is exactly what the symbol row above
                   // got. It was a hardcoded 0, so 62 real rows (markdown
                   // headings, YAML keys, scala members) landed in the DB
                   // claiming line 0: a number that silently means "unknown" and
                   // that graph-engine's `row.lineNumber || node.line` turned into
                   // an unrelated line. Never 0 — the analyzer's line or NULL.
                   //
                   // M59/#825: a SYNTHESISED member carries no line at all. Its
                   // "range" is the enclosing declaration's (kotlin data-class
                   // copy/equals/hashCode/toString all carried the CLASS's line;
                   // measured as 16 rows of a small kotlin lane whose target name
                   // appears nowhere on the claimed line). NULL is the honest
                   // value: unknown is a state, not a placeholder.
                   symbol.metadata?.isPhantom === true ? null : symbolStartLine,
                   0,
                   0,
                   null,
                   // EN-4 (third write path): this containment edge is RESOLVED AT WRITE TIME —
                   // both ends are declarations the loop already holds — so no resolution pass ever
                   // visits it and none stamps a basis. MEASURED: kotlin 152,336 `contains` rows and
                   // elixir 1,155 had no basis, which makes any basis-derived reader sort key fall to
                   // its ELSE arm for the largest single population in a store. The mechanism is not
                   // a guess: containment is structural, both ends came from the same symbol loop.
                   JSON.stringify({
                     ...(fallbackEvidence ?? {}),
                     bindingBasis: "contains-eager",
                   }),
                   now,
                   now,
                 ])
               }
             }
 
             // ── LEGACY (rollback only): BB_SECURITY_LEGACY=1 ─────────────────────
             // The token cross-product (every source x every sink in the symbol,
             // severity hardcoded critical for sql/command) is what M72 replaces.
             // It writes ONLY the archived brain_taint_flow table, and only when the
             // env gate is set: the default pipeline writes brain_security_flow rows
             // from the spec engine instead. Kept for one release so an operator can
             // compare/diff results without a code revert.
             if (securityLegacyEnabled() && (symbol.taintSources || symbol.taintSinks)) {
               const sources = symbol.taintSources || []
               const sinks = symbol.taintSinks || []
 
               // 1. Intra-symbol flows (Both exist)
               if (sources.length > 0 && sinks.length > 0) {
                 for (const source of sources) {
                   for (const sink of sinks) {
                     const taintId = `taint:${projectId}:${symbolId}:${source.type}:${sink.type}`
                     const severity =
                       sink.vulnerability_type === "sql_injection" || sink.vulnerability_type === "command_injection"
                         ? "critical"
                         : "high"
 
                     stmt.insertTaintSource.run(
                       taintId,
                       projectId,
                       symbolId, // source_symbol_id
                       symbolId, // sink_symbol_id
                       source.type,
                       sink.type,
                       sink.vulnerability_type,
                       severity,
                       0, // is_mitigated
                       JSON.stringify([symbolId]), // flow_path
                       0, // cross_language_boundaries
                       now,
                       now,
                     )
                   }
                 }
               }
               // 2. Isolated Sources
               else if (sources.length > 0) {
                 for (let i: any = 0; i < sources.length; i++) {
                   const source = sources[i]
                   const taintId = `taint_src:${projectId}:${symbolId}:${source.type}:${i}`
                   stmt.insertTaintSource.run(
                     taintId,
                     projectId,
                     symbolId, // source_symbol_id
                     null, // sink_symbol_id is NULL
                     source.type,
                     "unresolved", // sink_type
                     "unresolved", // vulnerability_type
                     "unknown", // severity
                     0,
                     JSON.stringify([symbolId]),
                     0,
                     now,
                     now,
                   )
                 }
               }
               // 3. Isolated Sinks
               else if (sinks.length > 0) {
                 for (let i: any = 0; i < sinks.length; i++) {
                   const sink = sinks[i]
                   const taintId = `taint_snk:${projectId}:${symbolId}:${sink.type}:${i}`
                   const severity =
                     sink.vulnerability_type === "sql_injection" || sink.vulnerability_type === "command_injection"
                       ? "critical"
                       : "high"
 
                   stmt.insertTaintSource.run(
                     taintId,
                     projectId,
                     null, // source_symbol_id is NULL
                     symbolId, // sink_symbol_id
                     "unresolved", // source_type
                     sink.type,
                     sink.vulnerability_type,
                     severity,
                     0,
                     JSON.stringify([symbolId]),
                     0,
                     now,
                     now,
                   )
                 }
               }
             }
 
             // BUG 6 FIX: Heuristic taint detection for languages without explicit taintSources/taintSinks
             // Only applied to languages that actually have SQL/command/HTML APIs.
             // XML, HTML, CSS, JSON, YAML, and config languages are excluded.
             const LANGUAGES_WITH_SQL = new Set([
               "java", "python", "go", "php", "ruby", "csharp", "kotlin", "scala",
               "typescript", "javascript", "tsx", "jsx", "rust", "swift", "dart",
             ])
             // LEGACY (rollback only): the BUG 6 heuristic wrote isolated-sink rows
             // from string concatenation + a sink word for languages with no explicit
             // taint extraction. Same gate as the cross-product above.
             if (securityLegacyEnabled() && !symbol.taintSources && !symbol.taintSinks && symbolKind === "function" && LANGUAGES_WITH_SQL.has(fileLang)) {
               const snippet = symbol.snippet || ""
               const qualifiedCalls = symbol.qualifiedCalls || []
               const hasStringConcat = snippet.includes("+ ") || snippet.includes("concat")
               const callsPattern = [...qualifiedCalls, snippet].join(" ")
 
               if (hasStringConcat && /execute|query|find|insert|update|delete.*where|cursor/i.test(callsPattern)) {
                 const taintId = `taint_h:${projectId}:${symbolId}:sql_injection:0`
                 stmt.insertTaintSource.run(taintId, projectId, null, symbolId, "unresolved", "sql_query",
                   "sql_injection", "high", 0, JSON.stringify([symbolId]), 0, now, now)
               }
               if (/innerHTML|dangerouslySetInnerHTML|document\.write|eval\(/.test(callsPattern)) {
                 const taintId = `taint_h:${projectId}:${symbolId}:xss:0`
                 stmt.insertTaintSource.run(taintId, projectId, null, symbolId, "unresolved",
                   callsPattern.includes("innerHTML") ? "innerHTML" : "eval",
                   "xss", "high", 0, JSON.stringify([symbolId]), 0, now, now)
               }
               if (/exec\(|spawn\(|system\(|popen\(|subprocess/i.test(callsPattern)) {
                 const taintId = `taint_h:${projectId}:${symbolId}:cmd_injection:0`
                 stmt.insertTaintSource.run(taintId, projectId, null, symbolId, "unresolved", "command_exec",
                   "command_injection", "critical", 0, JSON.stringify([symbolId]), 0, now, now)
               }
             }
           }
         }
 
         if (result.imports) {
           // ROUND 18 — ONE ROW PER ITEM, because the row id used to be one row per STATEMENT.
           //
           // The projection above is per ITEM by construction (`{name, path, alias?, type,
           // isExternal, line}`, one entry per name the statement binds) and its own comment calls
           // that granularity the thing that "directly determines audit precision". This loop then
           // gave every one of those rows the SAME id — `${fileId}:import:${moduleName}:${impLine}`,
           // module and line, both of which a multi-item statement shares — and wrote them with
           // `INSERT OR REPLACE`, so all but the LAST item were replaced by the next one and the file's
           // import surface could not be read as a set. Measured on the real projection over 2,000
           // stride-sampled corpus files (`.tmp-py/probe-import-rows-sample.mts`, python 800 /
           // typescript 600 / javascript 600, <=1MiB, every repo): **11,903 item rows projected,
           // 8,903 distinct ids written — 3,000 rows lost, 785 files affected, +33.70%** and a largest
           // single statement of 45 items. The `ast` arm cross-checks it (`python3
           // .tmp-py/price-import-rows-ast.py --list .tmp-py/round18-sample.files.txt`) and the two agree
           // per file on 796 of 800; the four that differ are ANALYZER drops, not this loop's, and each
           // is named in `.tmp-py/round18-instrument-diff.log` (see `extractImport` in
           // `real-python-analyzer.ts` for both).
           //
           // The suffix is an OCCURRENCE COUNTER inside one (module, line) group, not the item name: a
           // statement may legally bind the same name twice (`from m import a, a`), and an id that can
           // collide is the defect this is fixing. The first row of each group keeps its HISTORICAL id
           // byte for byte, so nothing that already reads an id sees a new value and only the rows that
           // were previously destroyed are new. Ids are per FILE and this loop runs per file, and the
           // file's rows are deleted and rewritten together (`deleteFileImports`), so the counter is
           // deterministic for a given source and no stale id survives a reindex.
           const importIdSeq = new Map<string, number>()
           for (const imp of result.imports) {
             // ImportInfo canonical fields are module/importType — analyzers
             // never set name/path/type, so those reads silently produced
             // undefined bindings and imports were never persisted for ANY
             // language. Map the real shape (M14.1 fix).
             const moduleName = imp.module ?? imp.path ?? imp.localName ?? ""
             if (!moduleName) continue
             // ROUND 17 — WHAT WAS IMPORTED IS NOT WHICH MODULE IT CAME FROM, and the column only ever
             // held the module. `imp.name` is the field the worker's per-item rows carry
             // (`{name, path, type, isExternal, line}`, one row per item — its own comment calls them
             // "the analyzer's per-file granularity ... so fidelity here directly determines audit
             // precision"), and it was NEVER READ here: the M14.1 fix mapped the ANALYZER shape
             // (`module`/`items`) into this variable and the worker's `name` was dropped with it.
             // Measured through the real pipeline on a four-file project: `from models import
             // ProductVariant as PV` stored `imported_name = "models"` (the module) with the item
             // nowhere in `brain_import`, and the same for typescript's `import { C } from "./a"`
             // (stored `"./a"`) — while java's `import java.util.List` is right by accident, because
             // there the imported name and the module ARE the same string.
             //
             // The correct value is the one M60's OWN verifier already asserts
             // (`script/m14/verify-import-alias.ts` writes `String(i.name)` into `imported_name` and
             // then looks up a row named `Cygdb`, the ITEM) — that check stayed green only because it
             // RE-IMPLEMENTS this insert instead of exercising it, which is the gap that let this
             // survive. `patterns.ts` is the production consumer: it searches the file for
             // `usedName = imported_as || imported_name`, so with the module stored it searched for
             // `models` and reported `ProductVariant` imports unused (or found the module by
             // accident) — the mirror of the aliasing defect M60 fixed one column over.
             //
             // NARROW BY CONSTRUCTION, in three named cases where `name` is NOT the imported name:
             //   `*`                 a star/namespace import asks for the MODULE itself (the rule the
             //                       star-import axis and `exporter` lanes already state), so the
             //                       module stays the imported name — this keeps `import os` at `os`
             //                       instead of inventing `*`.
             //   name === moduleName  nothing to distinguish (java, c includes): unchanged.
             //   name === boundName   the row states one spelling for both roles — the projection used
             //                       to do this for `X as Y` and no longer does (see pool-worker), so
             //                       this arm now only catches a producer that still conflates them.
             const boundName = imp.alias ?? imp.localName ?? null
             const impName = typeof imp.name === "string" ? imp.name : ""
             const importedName =
               impName && impName !== "*" && impName !== moduleName && impName !== boundName
                 ? impName
                 : moduleName
             // The worker projection carries its classification on `type` (BasicImport), not
             // `importType`; reading only `importType` silently classified every namespaced JS
             // import as `named` (JA-051/B16). Prefer the analyzer's own importType, then a
             // namespace/default flag, then the projection's `type`.
             const importType =
               imp.importType ??
               (imp.isDefault || imp.isDefaultImport ? "default"
                 : imp.isNamespace || imp.isNamespaceImport ? "namespace"
                 : imp.type === "namespace" || imp.type === "default" ? String(imp.type)
                 : "named")
             // M60/#910: `is_external` was HARDCODED 0, so every analyzer that
             // sql (`isExternal`), c/cpp (`metadata.isSystemInclude`: `<stdio.h>`
             // vs `"util.h"`) — had its declaration silently discarded, and
             // the one consumer that reads the flag (the file-dependency
             // engine, which keeps external packages out of internal
             // resolution and honours `includeExternal: false`) treated a
             // system header as a project-internal dependency candidate.
             // The analyzer's own classification is the evidence; an
             // undeclared dependency stays 0 (unknown ≠ external).
             const impMeta = (imp.metadata ?? {}) as Record<string, any>
             // P1-1 PHASE 2: Go decides its own identity. The analyzer publishes
             // `isExternal` from the threaded module path (false = the project's own
             // package). This store-side rule covers every producer (a direct `analyze()`
             // call, or a context that carried no module path) using the SAME pure rule, so
             // the JS/TS bare-specifier idiom can never decide a Go row again.
             // `goImportExternality` answers `null` for an undecidable specifier
             // (domain-shaped with no module path) — then the historical rule below stands,
             // byte for byte, exactly as for every non-Go language.
             const declaredGoExternal =
               fileLang === "go"
                 ? goImportExternality(String(imp.path || moduleName), projectGoModule?.modulePath ?? null)
                 : null
             // TSCONFIG PATH ALIAS: `@/lib/util` names a file in THIS project, so
             // calling it external is wrong twice over. It is the DEFAULT import form
             // in Next.js, Vite and CRA, and a bare `@/...` specifier reads as a
             // package scope to every rule below — which is why 74.1% of internal
             // imports on a real Next.js app were stored external and unresolvable.
             // `aliasInternalPaths` is the set of real project paths an alias can name.
             let impViaAliasIsInternal = false
             {
               const spec = String(imp.path || moduleName || "")
               if (spec) impViaAliasIsInternal = aliasSpecIsInternal(spec)
             }
             const impIsExternal =
               declaredGoExternal !== null
                 ? declaredGoExternal
                   ? 1
                   : 0
                 : impViaAliasIsInternal
                   ? 0
                   : imp.isExternal === true || impMeta.isExternal === true || impMeta.isSystemInclude === true
                     ? 1
                     : 0
             // M60/#910: the row's LINE was always 0 for every import that
             // arrived in the worker's BasicImport shape (`{name, path, type,
             // isExternal, line}`) — the worker carried the line, this read
             // looked only at the analyzer's `range.startLine`, so the column
             // was written as 0 for c's includes while the value sat one field
             // away. Read every shape the two producers use; an import whose
             // line is genuinely unknown stays 0 (never invented).
             const impLine =
               (typeof imp.range?.startLine === "number" && imp.range.startLine > 0 ? imp.range.startLine : 0) ||
               (typeof (imp.range as any)?.start?.line === "number" && (imp.range as any).start.line > 0 ? (imp.range as any).start.line : 0) ||
               (typeof imp.line === "number" && imp.line > 0 ? imp.line : 0)
             const importIdBase = `${fileId}:import:${moduleName}:${impLine}`
             const importIdSeqN = (importIdSeq.get(importIdBase) ?? 0) + 1
             importIdSeq.set(importIdBase, importIdSeqN)
             const importId = importIdSeqN === 1 ? importIdBase : `${importIdBase}:${importIdSeqN}`
             stmt.insertImport.run(
               importId,
               projectId,
               fileId,
               importedName,
               // M60: the alias the analyzers already publish on ImportInfo.alias /
               // ImportInfo.localName, and which brain_import.imported_as has carried
               // in the DDL and the TS type since before either had a writer. Three
               // consumers read it — patterns.ts computes unused imports from
               // `usedName = imp.imported_as || imp.imported_name`, so with the column
               // always NULL it silently fell back to the IMPORTED name and searched
               // for a name the file never writes. Measured: 35.9% of python import
               // specifiers and 14.6% of javascript's are aliased, so
               // `from x import Cygdb as cygdb` searched for `Cygdb` and reported a
               // used import as unused. NULL stays correct for a plain import.
               imp.alias ?? imp.localName ?? null,
               imp.path || moduleName,
               importType,
               impIsExternal,
               impLine,
               now,
               now,
             )
             batchImports++
           }
         }
 
         // #756: flush auto-generated contains edges NOW — every symbol row of
         // this file already exists (the symbol loop above completed), so no
         // edge can forward-reference a row that is not yet stored. INSERT OR
         // IGNORE keeps the historical dedup semantics for engine-provided
         // duplicates.
         if (bufferedContains.length > 0) {
           for (const args of bufferedContains) {
             stmt.insertRelationship.run(...args)
             batchRelationships++
           }
           bufferedContains.length = 0
         }

         if (result.relationships) {
           let fileRelCount = 0
           for (const rel of result.relationships) {
             const sourceName = rel.source || rel.sourceId || rel.fromSymbol || rel.from || "unknown"
             const targetName = rel.targetExternal || rel.targetId || rel.target || rel.toSymbol || rel.to || "unknown"
             const relType = rel.type || rel.relationshipType || "references"
 
             // Extract the leaf name: "file:scope:name:line" → "name", "a.b.c" → "c"
             const extractLeaf = (name: string) => {
               // Remove line number suffix ":123"
               const noLine = name.replace(/:\d+$/, "")
               // #17: elixir scope spellings end with "/N" (the arity-qualified
               // fnId) — strip it so the leaf fallbacks below see `Mod.fn`, not
               // `fn/0`. Exact spellings already hit via the nameToSymbol
               // aliases; this keeps the fallback path honest too.
               const noArity = noLine.replace(/\/\d+$/, "")
               // Split by ":" and take last (handles "file:scope:name")
               const byColon = noArity.split(":")
               const lastColon = byColon[byColon.length - 1]
               // Split by "." and take last (handles "a.b.c")
               // A PATH IS NOT A MEMBER CHAIN. `a.b.c` is member access and its leaf is `c`, but
               // `synthetic/main.zig` is a FILE PATH and splitting it on "." yields the EXTENSION:
               // the leaf becomes `zig`, `resolveTargetStmt` matches `s.name = 'zig'` LIMIT 1, and the
               // edge binds to whatever symbol is named after the extension.
               //
               // MEASURED (json-lane, c38defed6, ghostty, one run): of 4,579 bound file-shaped edges,
               // 4,490 (98.1%) bound to a symbol named after the EXTENSION and only 89 to the target
               // spelling — `references synthetic/main.zig -> name='zig' qname='Allocator.zig'`.
               //
               // THIRD APPEARANCE OF ONE DEFECT: hcl measured 30,194 of 33,297 bound references (90.7%)
               // binding only after LEAF REDUCTION; the `contains` dedup (140be2f01) built its key set
               // with both ends leaf-reduced while the lookup left the child raw, and the symmetric
               // repair measured 7.3x worse. Leaf reduction applied to something that is NOT A NAME is
               // the programme's central defect.
               //
               // THE FIX IS THE SEPARATOR TEST, deliberately narrow: a name carrying a path separator is
               // a path and is returned whole; everything else keeps the member behaviour that is correct
               // for `a.b.c`. `InitOpts.c` (a FIELD named `c`) still reduces to `c` — that reduction is
               // right, and the extension-based classifier over-counted by calling it a file.
               //
               // EXPECTED EFFECT, to be read the right way: these edges move from MIS-BOUND to UNBOUND, so
               // **`unresolved` will RISE** on lanes with path-shaped targets — and that is the fix
               // working. A file reference should be bound by a file claim (`fileClaimForTarget`), not by
               // a symbol named after its extension.
               if (lastColon.includes("/") || lastColon.includes("\\")) return lastColon
               const byDot = lastColon.split(".")
               return byDot[byDot.length - 1]
             }
             const sourceLeaf = extractLeaf(sourceName)
             const targetLeaf = extractLeaf(targetName)

             // #612 follow-up (the SOURCE half of the containment rule): a
             // `contains` edge carries the CHILD's naming line — a point INSIDE
             // the container it belongs to — so for a container name that repeats
             // in this file (cpp's synthetic `anonymous` namespaces, rust's
             // `impl Foo` beside `struct Foo`, zig's `Group`) the edge itself says
             // which candidate it means, while the name lookups below are
             // FIRST-WINS and land on whichever declaration the analyzer happened
             // to emit first. Pre-landing measurement, nlohmann-json (cpp), on the
             // 5,625 same-file containment edges: source name not unique in its
             // file 2,027; of those, exactly one candidate's extent covers the
             // child's line 2,004 (98.9%); stored source for which the enclosure
             // the edge asserts is FALSE (its span does not cover the child's
             // line) 1,161 of the ambiguous ones — the shape in which the current
             // choice cannot be right. A `contains` edge asserts ENCLOSURE, the
             // same reasoning that removed the degenerate-container owner clause
             // in #612. Where no candidate of that name covers the line, nothing
             // is invented: the existing choice stands (residual 2 of the 2,027
             // here, plus the unique-name cases no name rule can place). The two
             // corpus arms of this rule — the same gauges over all ten repos,
             // before and after — are
             // validation/m14/measurements/containment-612.before.json and
             // validation/m14/measurements/containment-612.json (probes
             // contains-source-hint-612 and contains-source-span-delta-612).
             const relLine =
               typeof rel.line_number === "number" && rel.line_number > 0 ? rel.line_number : null
             const declaredSource = ["php", "typescript", "tsx"].includes(fileLang) && typeof rel.metadata?.sourceStartIndex === "number"
               ? sourceDeclarationsByOffset.get(rel.metadata.sourceStartIndex) : undefined
             const sourceIdFromSpan = declaredSource ? symbolStorageId(declaredSource) :
               // PHP type, function and member facts name their declaring source. A
               // property or enum case on the same line must not steal it via
               // the generic innermost-span fallback.
               (relType === "contains" || (fileLang === "php" && (rel.metadata?.phpTypeReference === true || rel.metadata?.phpFunctionReference === true || rel.metadata?.phpMemberReference === true))) && relLine !== null
                 ? (enclosingStoreableIdByName(String(sourceLeaf), relLine) ??
                    enclosingStoreableIdByName(String(sourceName), relLine))
                 : null

             // Find source symbol: O(1) name match first, then ends-with/qualified
             // fallbacks over a pre-built list (avoids Array.find closure per rel).
             let sourceSymbol: any = undefined
             if (sourceName && sourceName !== "unknown") {
               sourceSymbol = nameToSymbol.get(sourceName) ?? nameToSymbol.get(sourceLeaf)
               if (!sourceSymbol) {
                 for (const s of result.symbols) {
                   if (sourceName.endsWith(`:${s.name}`)) { sourceSymbol = s; break }
                   if (sourceName.endsWith(`.${s.name}`)) { sourceSymbol = s; break }
                   if (s.qualifiedName && sourceName === s.qualifiedName) { sourceSymbol = s; break }
                   if (s.qualifiedName && sourceName.endsWith(`:${s.qualifiedName}`)) { sourceSymbol = s; break }
                   if (s.qualifiedName && s.qualifiedName.endsWith(`.${sourceLeaf}`)) { sourceSymbol = s; break }
                 }
               }
             }
             // P1-1 PHASE 2 (Go lane) — A REPEATED NAME IS A CONTAINMENT QUESTION.
             //
             // `nameToSymbol` is FIRST-WINS by construction (see its note above), and Go's
             // `package main` module symbol is emitted before `func main` — so every `calls`
             // row written inside func main was stored against the 12-byte module symbol
             // (bettercap measured 44/44 on `main.go:main:1`, 0 on `func main:20`; RED proof
             // in docs/bb-bettercap-fix/evidence/go-imports/RED-probe-phase1.txt).
             //
             // The edge carries its own site line, and a name that repeats in one file is
             // only ambiguous to an ORDERING rule. Among the candidates of that exact name,
             // the symbol whose declared extent covers the site is the one the row can be
             // about; the innermost such candidate wins (nested declarations). No candidate
             // covers the site ⇒ keep the historical choice (never invent an owner).
             // Narrow by construction: Go only — every other lane's first-wins behaviour is
             // byte-identical — and never `contains`, which already has its own span rule.
             // ── GENERALISED: THE CONTAINMENT FACT IS NOT A GO FACT ──────────────────────────
             //
             // This was Go-only, deliberately, because the Go lane found it first (bettercap
             // 44/44 on `main.go:main:1`). But the mechanism is language-independent: a name
             // that repeats inside one file is only ambiguous to an ORDERING rule, and the
             // edge carries its own site line.
             //
             // Measured by the python lane on real corpus code: two `setUp` methods in
             // different classes of one file (line 32 and line 335), and a call at line 339 was
             // stored against the FIRST — a class the call cannot be executing in. Project-wide
             // population: **286 rows whose source symbol's extent does not contain the edge's
             // own line number, and 286 of 286 have a same-named candidate in the SAME FILE that
             // DOES contain it.** So this is not a heuristic being widened; it is a correction
             // that applies to every affected row with no candidate left over.
             //
             // The 'never contains' exclusion stays: `contains` already has its own span rule.
             // The 'no candidate covers the site' branch keeps the historical choice, so a row
             // this cannot prove is left exactly as it was.
             if (sourceSymbol && relType !== "contains" && relLine !== null) {
               const named = result.symbols.filter((s: any) => s.name === sourceName || s.name === sourceLeaf)
               if (named.length > 1) {
                 let best: any = null
                 for (const cand of named) {
                   const start = typeof cand.startLine === "number" ? cand.startLine : null
                   const end = typeof cand.endLine === "number" ? cand.endLine : null
                   if (start === null || end === null || start > relLine || relLine > end) continue
                   if (!best || start > best.startLine) best = cand
                 }
                 if (best) sourceSymbol = best
               }
             }
 
             let sourceId: string | null
             let sourceExternal: string | null = null
             if (sourceIdFromSpan) {
               // #612 source half: the edge's own line placed its container, and
               // that placement is the one the enclosure asserts. `sourceExternal`
               // stays null — the source IS resolved.
               sourceId = sourceIdFromSpan
             } else if (sourceSymbol) {
               // Defensive export filter: reject exports of non-public or package-decl symbols
               if (relType === "exports") {
                 const vis = sourceSymbol.visibility || sourceSymbol.modifiers
                 if (vis === "private" || vis === "protected") continue
                 const name = sourceSymbol.name || ""
                 if (/^[a-z][a-z0-9_.]*$/.test(name) && name.includes(".")) continue
                 if (sourceSymbol.type === "package" || sourceSymbol.kind === "package") continue
               }
               // JAVA-R-A-018 (review 2026-12-26): the analyzer's symbols can carry
               // `range.startLine` without a top-level `startLine`; the id was built from
               // `startLine || 0`, so a method-sourced edge resolved to a symbol id that
               // did not exist (`getX:0`) and fell back to the enclosing class. Use the same
               // accessor the symbol store uses (`startLine ?? range?.startLine ?? 0`).
               const _srcLine = sourceSymbol.startLine ?? sourceSymbol.range?.startLine ?? 0
               sourceId = fileLang === "php" ? symbolStorageId(sourceSymbol) : `${fileId}:${sourceSymbol.name}:${_srcLine}`
             } else {
               // Phase 4: No dummy symbols. Use source_external for relationships
               // where the source symbol isn't in the same file (top-level calls,
               // cross-file refs). source_symbol_id is nullable.
               if (relType === "exports") {
                 const dummyName = sourceLeaf || sourceName.replace(/[:.]/g, "_").replace(/:?\d+$/, "")
                 if (/^[a-z][a-z0-9_.]*$/.test(dummyName) && dummyName.includes(".")) continue
                 if (/^[a-z][a-z0-9_.]*$/.test(targetName) && targetName.includes(".")) continue
               }               sourceId = null
               sourceExternal = sourceName
             }

             // M60/#910: a FILE-LEVEL dependency is a module -> module edge, so
             // when its source did not resolve to a symbol it is the IMPORTING
             // FILE that is the importer — not the file-scope placeholder scope
             // name the analyzer had to spell (`global`). Without this the
             // stored row named no importer at all, which is why no surface
             // could answer "what does this file include": the row existed, the
             // dependency existed, and the only thing missing was who declared
             // it. The analyzer's own spelling is kept in metadata.scopeName
             // (nothing is discarded), and the row's `source_external` now
             // holds the project-relative path every reader keys on.
             // Java's import-declaration source can be rewritten to the
             // primary type's name during parse normalization. That name may
             // resolve to a class in this file, but a fileLevel dependency is
             // intentionally NOT a class-to-module relationship. Preserve the
             // per-file graph identity regardless of name coincidence.
             if (rel.metadata?.fileLevel === true && (!sourceSymbol || fileLang === "java")) {
               rel.metadata = rel.metadata || {}
               rel.metadata.scopeName = rel.metadata.scopeName ?? sourceName
               sourceId = null
               sourceExternal = relativePath
             }

             // (the analyzer's own line — `relLine` — is declared far above: it
             // feeds the #612 source half, the #612 containment target rule
             // immediately below, and the source-attribution fallback further
             // down. NULL when the analyzer could not derive one — never a
             // fabricated 0.)
             // RESOLVE target_symbol_id at insert time — avoid expensive global UPDATE later.
             // #612 follow-up: a `contains` edge is resolved with the line it
             // carries (see resolveContainsTargetStmt), which is the only anchor
             // that distinguishes the many same-named members a C-family file
             // declares. Every other relationship type keeps line_number as a
             // SITE (where the call/read happened) and must NOT be resolved by it.
             // MEASUREMENT SWITCH, off by default: with BB_TEST_SKIP_EDGE_RESOLVE=1 the
             // per-edge resolve is skipped entirely, so the store phase can be measured
             // with and without it. It exists because the per-edge SELECT was believed
             // to dominate the store ("C did not disappear, it moved into the store"),
             // and a belief about where time goes is worth one experiment. Used by
             // script/perf/probe-store-phases.ts; it leaves target_symbol_id NULL, so the
             // graph is NOT correct in this mode and nothing but a measurement may use it.
             // MEASUREMENT SWITCH, off by default: with BB_TEST_SKIP_EDGE_RESOLVE=1 the
             // per-edge resolve is skipped entirely, so the store phase can be measured
             // with and without it. It leaves target_symbol_id NULL, so the graph is NOT
             // correct in this mode and nothing but a measurement may use it.
             //
             // Why it exists, and why it is only a switch: the per-edge SELECT was
             // believed to dominate the store ("C did not disappear, it moved into the
             // store"). Measured on n200 (62,085 relationships), it costs 2.7-9.8 s of a
             // 24-44 s store phase — real, but not dominant. Attempting to REMOVE it by
             // deferring to the resolution pass was tried and reverted twice, because the
             // resolution fingerprint showed the final graph changing:
             //   skip every non-contains edge   1,171 edges lost their target (dotted and
             //                                  qualified names have no other resolver in
             //                                  the pool path)
             //   skip only _i13_pick's rows       249 edges bound differently, because the
             //                                  pass's ranking is not this statement's
             // So removing it safely needs a dotted/qualified resolver in the pass AND a
             // reconciliation of those 249 bindings. Until then this switch measures the
             // cost and the eager resolve stays.
             const skipEdgeResolve =
               process.env.BB_TEST_SKIP_EDGE_RESOLVE === "1" ||
               // `skipResolution` means "a resolution pass will follow" — what the flag has
               // always meant to its CALLERS (the worker pool stores every chunk with it;
               // the in-process path clears it only on the final batch). It used to skip
               // only the block after this loop, so the eager SELECT ran anyway.
               //
               // It can be skipped now because the pass covers every shape a non-`contains`
               // edge can have: bare names by `_i13_pick`, dotted names by strategy 3 (added
               // for exactly this), `<module>:<item>` by the import resolver. The pass reads
               // the COMPLETE symbol set, so its answer does not depend on which worker
               // finished first — which is what makes the graph reproducible at all.
               //
               // `contains` keeps its eager resolve: strategy checks in the pass exclude it
               // and it has no other resolver.
               // BB_TEST_FORCE_EDGE_RESOLVE=1 is the A/B arm: it restores the old behaviour
               // so the store phase can be measured both ways in one session, on one machine,
               // interleaved. It changes nothing about the final graph (the pass resolves these
               // rows either way) — it only decides WHERE they are resolved.
               // `contains` IS NO LONGER EXCLUDED. It was the ONE TYPE THAT RESOLVED AT INSERT
               // TIME IN ALL THREE ARMS, so `resolveTargetStmt ... LIMIT 1` saw whatever the table
               // held when the edge was inserted: arm A inserts sorted, arm B reversed, and the
               // same edge met a DIFFERENT PARTIAL TABLE and took a different row. MEASURED
               // (r-lane, `e17595f9b`): `contains` A_vs_B 117 bound->bound in DIFFERENT FILES,
               // against A_vs_C 5 — ORDER, not eagerness, and 5 is the evidence because forcing the
               // eager arm changes nothing for a type that is already always eager.
               //
               // THE `:4438` COMMENT THAT JUSTIFIED THE EXCLUSION OVERSTATES IT. Strategy 1
               // (`:4741-4759`) is `WHERE target_external = _res_qname.qualified_name AND
               // target_symbol_id IS NULL AND project_id = ?` — THERE IS NO TYPE FILTER. The pass
               // skipped a contains row for exactly one reason: the eager select had already given
               // it a `target_symbol_id`. Stop resolving eagerly and Strategy 1 binds it against the
               // COMPLETE table, deterministically — `_res_qname` is built with `MIN(id)` and its
               // own header says why: "Deterministic winner for duplicate qualified names so
               // parallel indexing order can't change resolution results."
               //
               // The only contains exclusions in the pass are `:5590`/`:5632`, both inside
               // `_i13_pick` — the BARE-NAME strategy, which requires `instr(target_external,'.') = 0
               // AND instr(target_external,':') = 0`. A dotted target like `terraform.backend.s3`
               // NEVER REACHES IT, so the exclusion the comment described was never load-bearing.
               //
               // WHY THE `exports` FIX DOES NOT TRANSFER: that symbol is published as
               // `name="backend.s3"` / `qualifiedName="terraform.backend.s3"`, and `resolveTargetStmt`
               // matches `s.name` — so the full target matches no row and the leaf `s3` matches
               // OTHER FILES' `s3`. Strategy 1 matches `qualified_name`, WHICH IS THE FULL TARGET.
               //
               // RISK, STATED: `contains` now depends on the pass, and a miss UNBINDS rather than
               // mis-binds. The falsifier's completeness clause (`bound A/B/C >= 9,790`) is what
               // catches that — every other clause is a between-arms count, which a fix that merely
               // unbound the rows would satisfy.
               (process.env.BB_TEST_FORCE_EDGE_RESOLVE !== "1" &&
                 options.skipResolution === true)
             const resolvedRow = skipEdgeResolve
               ? null
               : relType === "contains" && relLine !== null
                 ? (resolveContainsTargetStmt.get(projectId, targetLeaf, fileId, relLine, fileLang) as any)
                 // KEY SELECTION, not key REDUCTION. `:4294` derives `targetLeaf` and this line
                 // USED it, so the eager select asked for `main` while the deferred pass asked for
                 // `aws_lambda_function.main`: `resolveTargetStmt` orders `(s.file_id = ?) DESC`
                 // over `WHERE s.name = ?`, so THE KEY IS THE QUESTION ASKED OF `s.name`.
                 // MEASURED (r-lane, 1c2aea5a4): `exports` differing rows are ZERO under file-order
                 // reversal and 100 under eager-vs-deferred, bound->bound — A binds the declaration
                 // in the edge's OWN file, C binds a bare `main` in ANOTHER file.
                 // The same-file preference cannot save a leaf-keyed lookup unless that file
                 // declares a symbol named exactly the key asked for; here it declares
                 // `aws_lambda_function.main`, so ASKING THE FULL NAME MAKES THE PREFERENCE DO ITS JOB.
                 // FULL NAME FIRST, LEAF ONLY AS A FALLBACK — never a replacement. Reversing the
                 // order reinstates the defect for every colliding leaf. `get()` returns undefined
                 // on no row, so `??` is the right operator. DO NOT FOLD `contains` IN: it is
                 // excluded from the skip, always eager, and its 113-116 order rows are a different
                 // mechanism with a different fix.
                 : ((resolveTargetStmt.get(projectId, targetName, fileId, fileLang) ??
                     resolveTargetStmt.get(projectId, targetLeaf, fileId, fileLang)) as any)
             const targetId = resolvedRow?.id || null
 
             // is_cross_file must be honest: 1 only when the resolved target
             // lives in a DIFFERENT file than the source (fileId is the current
             // file's id). Same-file edges must stay 0 — the resolution passes
             // below recompute this flag only for rows they resolve, so rows
             // resolved here would otherwise carry the wrong value forever.
             //
             // IDX-017: `sourceId !== null` was WRONG as the guard, and it is one of the
             // two directions the store got this wrong in. `sourceId` is the SOURCE
             // SYMBOL's id; a FILE-LEVEL row (the shape an analyzer writes when its actor
             // is a module — `exports`, file-level `uses`/`calls`/`imports`) has NO source
             // symbol, so the guard collapsed to 0 and a genuinely cross-file file-level
             // edge was stored claiming "same file". The source FILE is known either way:
             // `fileId` IS the current file's id, which is exactly the `source_external`
             // identity a file-level row records. So the question is answerable without a
             // source symbol at all — and only the target side needs resolving.
             const relIsCrossFile = !!resolvedRow?.file_id && resolvedRow.file_id !== fileId ? 1 : 0
             // Cross-language: target resolved to a symbol whose file language
             // differs from the source file's. Previously this flag was only set
             // when analyzers self-declared it in metadata (only r did), so real
             // cross-language edges (groovy extends java etc.) stored 0.
             const targetLang = String(resolvedRow?.language ?? "").toLowerCase()
             const relIsCrossLanguage =
               relIsCrossFile && !!targetLang && !!fileLang && targetLang !== fileLang ? 1 : 0
 
             const MAX_SYMBOL_NAME_LENGTH = 255
             const GENERIC_SOURCE_NAMES = new Set([
               "unknown", "SCSS_FILE_SCOPE",
               "window", "exports", "default", "GlobalScope",
             ])
             // Intra-class receiver names that should be resolved to the enclosing class
             const INTRA_CLASS_RECEIVERS = new Set(["self", "this", "me", "Self"])
             // Check just the leaf name (after last : and .) for filtering
             const leafForCheck = extractLeaf(sourceName)
             const isBlockScopeName = /^[\w]+\.block_\d+/.test(leafForCheck) || /^block_\d+/.test(leafForCheck)
 
             // BUG 4 FIX: Resolve intra-class receivers (this/self/me) to the enclosing class
             if (INTRA_CLASS_RECEIVERS.has(leafForCheck)) {
               // First container-kind symbol in the sorted array — matches original find().
               const enclosingSymbol = firstContainerSymbol
               if (enclosingSymbol) {
                 const enclosingStartLine = enclosingSymbol.startLine ?? enclosingSymbol.range?.startLine ?? 0
                 sourceId = `${fileId}:${enclosingSymbol.name}:${enclosingStartLine}`
                 // Also update the relationship source metadata
                 rel.metadata = rel.metadata || {}
                 rel.metadata.resolvedReceiver = true
                 rel.metadata.originalSource = leafForCheck
               }
               // If no enclosing class found, fall through — this becomes a regular relationship
             }
 
             // M51.A3 (#718): a same-file endpoint that names a symbol this file
             // will NOT store must become an external edge (NULL id + name),
             // never a dangling id. Previously the id was written because the
             // raw symbol existed — but insert-time filters (artifact name,
             // startLine < 1, denylist) could skip the row, leaving dead edges
             // (observed: 32 anonymous-symbol edges in m14 fixtures). A source
             // that fails the storeable replica degrades to source_external.
             const sameFileIdOk = (cand: string | null): boolean => {
               if (cand === null) return true
               if (!cand.startsWith(`${fileId}:`)) return true
               const m = /:(\d+)$/.exec(cand)
               if (!m) return false
               const line = Number(m[1])
               // The symbol's NAME, recovered by removing the fileId prefix and
               // the trailing `:<line>` — NOT the last colon-segment.
               //
               // The distinction is load-bearing and was a real defect. A symbol
               // id is `${fileId}:${name}:${line}`, and a NAME MAY CONTAIN A
               // COLON: the CSS selector `:root` has id `…:a.css::root:1`. The
               // old `/^.*:([^:]+):\d+$/` took the last colon-segment, so it read
               // that name as `root` — and `"root"` is in SYMBOL_NAME_DENYLIST
               // ("root-level nodes that are always noise"). The check therefore
               // concluded the `:root` row would not be stored, and UN-BOUND
               // every `contains :root -> --x` edge to an external reference.
               // The row IS stored, because the insert-time guard tests the FULL
               // name (`:root`), which is not on the list.
               //
               // So this was a third implementation of the storeable test that
               // was not an exact mirror of the insert-time guards — the exact
               // failure M51.A1/A3 documents ("the storeable-row replica used by
               // BOTH the owner-assignment path and the relationship-source path
               // must stay an exact mirror"). It hit CSS hardest because `:root`
               // is the single most common custom-property scope in the language,
               // and it was invisible because the lane had no store-scale check.
               //
               // Any language with a symbol whose leaf is a denylisted scope word
               // was affected the same way — a class named `Root` in Java or
               // C#, a `global` in JavaScript.
               const name = cand.slice(fileId.length + 1, cand.length - m[0].length)
               return storeableName(name, line)
             }
             // (the analyzer's own line is hoisted far above — see the `relLine`
             // declaration next to the target resolution; it feeds both the
             // #612 containment target rule and the M59/#855 source fallback)
             // M59/#855: an edge whose analyzer source is a synthetic scope this
             // file will not store (anonymous_*/block_N/lambda_N/object_N) used to
             // be stored with a NULL source id — FK-legal, but UNATTRIBUTABLE, so
             // every symbol-joined consumer (bb_graph callers, impact, coupling)
             // silently lost the CALL SITE. Measured on cats-effect: TimeT.scala
             // line 148 sits in an anonymous Fiber body, so bb_graph answered 3 of
             // that file's 4 real `liftF` call sites and #855 was filed as an
             // analyzer emission gap — the analyzer DID emit the edge; the index
             // dropped the attribution.
             //
             // Attribute such an edge to the innermost STOREABLE symbol enclosing
             // its own call-site line: the lexical owner the call actually
             // executes under (for TimeT: the anonymous body's enclosing method
             // `fiberize`). The analyzer's synthetic spelling goes to
             // metadata.syntheticSource rather than source_external, so
             // `source_external IS NOT NULL` keeps meaning "unresolved caller".
             // #865, re-measured 2026-10-31: the note here used to say the
             // enrichment pass REPLACES the whole metadata object and these keys
             // therefore did not survive a full index. That was wrong, and the
             // merge is deliberate: `mergeMetadata` in brain-relationship-enrichment
             // spreads the STORED metadata and deletes only `ENRICHMENT_OWNED_KEYS`
             // (role, pattern, layerFlow, criticality, frequency, isTestCode,
             // isGeneratedCode, isFrameworkContract, isDependencyInjection,
             // inferredAt) before writing its own. Nothing else is dropped, so an
             // analyzer key survives an index the way any other does.
             //
             // Measured, not argued: `script/m59/probe-865-metadata-survival.ts`
             // indexes a two-file java fixture through the REAL pipeline and
             // reports `evidenceClass: 6` — an analyzer-emitted key, not an
             // enrichment key, on all 6 stored rows — alongside the enrichment
             // keys in the same objects (`layerFlow`, `criticality`, `frequency`).
             // The two sets coexist, which is the whole claim. `syntheticSource`
             // and `attributedToEnclosing` are in neither set, so they take the
             // same path; the resolved source id remains the durable attribution,
             // and these two keys stay as the explanation of how it was reached.
             // Falls back to the historical NULL-id external edge when the line
             // is unknown or no storeable symbol encloses it.
             if (!sameFileIdOk(sourceId)) {
               const enclosingId = enclosingStoreableId(relLine)
               if (enclosingId) {
                 sourceId = enclosingId
                 rel.metadata = rel.metadata || {}
                 rel.metadata.syntheticSource = sourceName
                 rel.metadata.attributedToEnclosing = true
               } else {
                 sourceExternal = sourceExternal ?? sourceName
                 sourceId = null
               }
             }
 
             if (
               leafForCheck.length > MAX_SYMBOL_NAME_LENGTH ||
               // A concrete declaration can legitimately be named `unknown`.
               // Placeholder spellings without declaration evidence remain filtered.
               (GENERIC_SOURCE_NAMES.has(leafForCheck) && !declaredSource) ||
               isBlockScopeName
             ) {
               continue
             }              // Deterministic relId. INSERT OR IGNORE skips duplicates, so the
              // identity decides what "a duplicate" even means.
              //
              // M59/#822: identity includes the call-site line WHEN the analyzer
              // derived one. The old `${projectId}:rel:${sourceId}:${targetName}:${relType}`
              // collapsed every genuine call site of one callee onto one row —
              // measured on a fixture with exactly 4 calls: 1 row survived, so
              // bb_graph could only ever report "one caller" for a method
              // invoked four times, and the agent had to fall back to grep for
              // the sites it could not see (script/m59/verify-rel-multiplicity.ts).
              // Line-less edges keep the previous identity exactly, so languages
              // whose analyzer emits no line are unchanged (their per-site rows
              // are unprovable until #825 lands — never fabricated here).
              //
              // M65/D2 (bb_graph review) — A ROW WHOSE SOURCE DID NOT RESOLVE
              // CARRIES ITS OWN FILE IN THE IDENTITY. It did not: `sourceId` is
              // null for every unattributed row, so the identity was
              // `${projectId}:rel:null:<target>:<type>:<line>` — NO FILE COMPONENT.
              // Two DIFFERENT files emitting the same edge on the same line then
              // produced ONE id, and `INSERT OR IGNORE` kept whichever file the
              // worker pool stored first. Measured on this repository's own index:
              // 69,177 of 631,159 rows carry the `:rel:null:` shape. Three
              // independent lanes measured what that costs, and every one of them
              // named the same cause:
              //   · the java store round-trip lost 2 `imports` rows to it, printed
              //     as "collide ACROSS files under the store's id (no file
              //     component)" (script/m14/lanes/java-store-roundtrip.ts);
              //   · the vue round-trip documents the same collision class;
              //   · script/m65/verify-refresh-resolution.ts reported cpp and
              //     objective-c `refresh-parity` failures that ALTERNATED between
              //     runs — both files include the same header on line 1, so the
              //     refreshed world and a full index of the same source kept
              //     different winners. That one is the D2 property itself (a
              //     bounded refresh storing the same edges as a full index)
              //     failing a race, not a lane losing its reach.
              //
              // The row's own file is the ONE fact that makes it unique, and the
              // store already documents the spelling for exactly this case: the
              // `:rel:file:<path>:` anchor. Two readers expect it and neither
              // could ever match, because no writer wrote it —
              // `src/ast/import-resolution.ts` (`anchors`, the ownership clause
              // that exists so a bounded run may re-decide a FILE-LEVEL row of a
              // file it re-stored) and
              // `script/m14/js-ontology/js-source-classification.ts` (`ownFileOf`,
              // whose gate script/m14/verify-js-source-attribution.ts asserts B3
              // "the row's OWN file is recoverable from the id (the `file:`
              // anchor)"). Writing it here is what makes those two live.
              //
              // `relativePath` is this file's project-relative path — the same
              // value written to `source_external` for a file-level row two
              // blocks above, so the id and the column agree. An ATTRIBUTED row
              // is untouched: its identity already names its source symbol.
              const sourceIdentity = sourceId ?? `file:${relativePath}`
              // TypeScript calls carry an exact syntax offset. Two calls on one line
              // are separate graph facts even when their source and target names agree.
              const callSite = ((fileLang === "typescript" || fileLang === "tsx") || fileLang === "java") && relType === "calls" &&
                Number.isSafeInteger(rel.metadata?.callSiteStartIndex) && rel.metadata.callSiteStartIndex >= 0
                  ? rel.metadata.callSiteStartIndex : null
              const siteIdentity = callSite === null ? "" : `:site:${callSite}`
              // Java intentionally emits a declaration-evidence import and
              // a fileLevel dependency for the SAME source import statement.
              // Their source/target/line identifiers can coincide after
              // source attribution; without a semantic key, INSERT OR IGNORE
              // discards whichever channel loses the insertion race.
              // Only distinguish the fileLevel member of the pair; existing
              // non-fileLevel relationship identities stay backwards-compatible.
              const importChannelIdentity =
                fileLang === "java" && relType === "imports" && rel.metadata?.fileLevel === true
                  ? ":channel:file-level" : ""
              const relId = `${projectId}:rel:${sourceIdentity}:${targetName}:${relType}:${relLine ?? "?"}${siteIdentity}${importChannelIdentity}`

 
             stmt.insertRelationship.run(
               relId,
               projectId,
               sourceId,
               targetId,
               sourceExternal,  // source_external — non-null when source not found in file
               targetName,       // target_external
               relType,
               rel.confidence || 1.0,
               rel.context || null,
               // M59.O2: the analyzer's own call-site line — never a fabricated
               // 0. NULL when the analyzer could not derive one, so every
               // reader must handle "unknown" instead of a number that silently
               // meant "unknown" (graph-engine's `row.lineNumber || node.line`
               // turned that 0 into the caller symbol's declaration line).
               relLine,
               relIsCrossFile,
               // A CROSS-LANGUAGE EDGE IS ONLY STORED AS SUCH WHEN THE EVIDENCE EXISTS.
               //
               // `name-resolution` means the two symbols merely share a spelling — there
               // is no import, no call site and no bridge. Measured on 0.1.9: 110 of 122
               // cross-language edges were Go test `uses` rows into minified `openlayers/
               // ol.js` identifiers (`N`, `to`, `r`) matched by name at confidence 0.5.
               // The 0.1.9 fix filtered them out of `bb_cross_language`, but the flag is
               // STORED, so every other reader — bb_graph, bb_impact, bb_visualize — kept
               // reporting them: "bb_graph N still exposes 85".
               //
               // So the refusal is moved to the WRITE, where all readers agree. The row is
               // still stored as a relationship and still records `name-resolution` in its
               // bridge, so the guess is visible in metadata — what is withheld is only the
               // cross-language CLAIM. Analyzer-asserted edges (C# `decorates`, Go module
               // identity, explicit bridge mechanisms) are untouched.
               crossLanguageStorable(rel.metadata, relIsCrossLanguage) ? 1 : 0,
               rel.metadata?.bridgeMechanism || (relIsCrossLanguage ? "name-resolution" : null),
               // ── THE EAGER BIND MUST RECORD HOW IT BOUND (EN-4, third write path) ──────────────
              //
              // This insert can write a row ALREADY RESOLVED (`targetId` above comes from
              // `resolveTargetStmt` / `resolveContainsTargetStmt`). The deferred resolution passes
              // all carry `WHERE target_symbol_id IS NULL`, so a row bound HERE is never visited by
              // them — and therefore never receives their `bindingBasis`. MEASURED on kotlin:
              // 201,304 of 275,956 resolved rows (73%) have no basis, dominated by `contains`
              // 152,336 and `uses` 40,918, all at the analyzer's confidence literal.
              //
              // Consequence: any reader sort key built from `bindingBasis` (the EN-4 tiebreak) falls
              // to its ELSE arm for three quarters of a large store and stops discriminating. The
              // basis is the only evidence of WHICH strategy bound a row, so a row that does not
              // record it cannot be audited per strategy at all.
              //
              // The names state the mechanism, not a guess: `contains` came from the containment
              // statement, everything else from the same-file-then-leaf target lookup.
              JSON.stringify(
                targetId !== null && rel.metadata?.bindingBasis === undefined
                  ? {
                      ...recordAnalyzerExternalAssertion(rel),
                      bindingBasis: relType === "contains" ? "contains-eager" : "eager-target-lookup",
                    }
                  : fallbackEvidence
                    ? { ...recordAnalyzerExternalAssertion(rel), ...fallbackEvidence }
                    : (recordAnalyzerExternalAssertion(rel) ?? {}),
              ),
               now,
               now,
             )
             totalRelationships++
             fileRelCount++
           }
             if (fileRelCount === 0 && result.relationships.length > 5) {
               process.stderr.write(`[REL-LOSS] ${relativePath}: engine=${result.relationships.length} rels, stored=0\n`)
             }
         }

         // A file-level target (`./tool.py`, `../web/api.ts`, a sibling header) is stored
         // project-relative when it resolves against this file's directory; an absolute path
         // is made project-relative when under the project root. The pairing/read layer keys
         // on project-relative paths (the same spelling `brain_file.relative_path` uses), so
         // the same script is one endpoint however the spawn wrote it.
         const normalizeBridgeFilePath = (p: unknown): string => {
           const raw = String(p ?? "").replace(/\\/g, "/")
           if (raw === "") return ""
           if (raw.startsWith("./") || raw.startsWith("../")) {
             const base = relativePath.includes("/") ? relativePath.slice(0, relativePath.lastIndexOf("/")) : ""
             const norm = path.posix.normalize(base === "" ? raw : `${base}/${raw}`)
             return norm.startsWith("..") ? raw : norm
           }
           if (raw.startsWith("/")) {
             const root = String(projectPath ?? "").replace(/\\/g, "/").replace(/\/+$/, "")
             if (root !== "" && raw.startsWith(root + "/")) return raw.slice(root.length + 1)
           }
           return raw
         }

         // ── CROSS-LANGUAGE BRIDGE FACTS (two-plane model) ───────────────────
         //
         // The analyzer emitted `bridgeFacts` on its ParseResult (AST-derived by
         // bridge-extract / the lane's own emitter). They are stored in their own
         // table, never as synthetic `uses` rows: a route definition, a channel
         // invoke, an FFI declaration, a spawn, a generated artifact is a CONTRACT
         // fact, not a resolved call. The pairing pass in `bridge-pairing.ts` joins
         // them by contract key AFTER every batch is stored, so the join sees the
         // whole project and cardinality (1:1 / 1:N / M:N) falls out of the data.
         {
           const facts: any[] = Array.isArray((result as any).bridgeFacts) ? (result as any).bridgeFacts : []
           if (facts.length > 0) {
             const delBridge = rawDb.prepare(`DELETE FROM brain_bridge_fact WHERE project_id = ? AND source_file = ?`)
             delBridge.run(projectId, relativePath)
             const insBridge = rawDb.prepare(`
               INSERT OR IGNORE INTO brain_bridge_fact (
                 id, project_id, mechanism, role, evidence_kind, certainty, contract_key,
                 from_kind, from_name, from_file, from_line, from_method,
                 to_kind, to_name, to_file, to_line, to_method,
                 witness, line, source_file, source_language, target_language,
                 derived_at, time_created, time_updated
               ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
             `)
             for (const f of facts) {
               const refusal = bridgeFactRefusal(f)
               if (refusal) {
                 batchBridgeFactsRefused++
                 batchBridgeRefusalReasons.set(refusal, (batchBridgeRefusalReasons.get(refusal) ?? 0) + 1)
                 continue
               }
               const id = `${projectId}:bridge:${relativePath}:${f.mechanism}:${f.role}:${f.from?.name ?? ""}:${f.to?.name ?? ""}:${f.contractKey ?? ""}:${f.line ?? 0}`
               insBridge.run(
                 id, projectId, f.mechanism, f.role, f.evidenceKind, f.certainty, f.contractKey ?? null,
                 f.from?.kind ?? "symbol", f.from?.name ?? "", f.from?.file ? normalizeBridgeFilePath(f.from.file) : relativePath, f.from?.line ?? null, f.from?.method ?? null,
                 f.to?.kind ?? "external", f.to?.name ?? "", f.to?.file ? normalizeBridgeFilePath(f.to.file) : null, f.to?.line ?? null, f.to?.method ?? null,
                 f.witness ?? null, f.line ?? null, relativePath, result.language ?? null, f.targetLanguage ?? null,
                 now, now, now,
               )
             }
           }
         }
       }
     })
     // #737: per-batch diagnose closure bound to THIS batch's tx. On an FK
     // failure it re-runs the batch file-by-file under capturing wrappers
     // inside a transaction that ALWAYS rolls back (pure diagnostics), then
     // names the exact offending file + statements on stderr.
     const diagnoseBatchFailure = createStoreDiagnostics({
       rawDb,
       tx: (b: any[]) => tx(b),
       stmt,
       stmtOriginal,
       write: (s: string) => process.stderr.write(s),
       warn: (m: string, ctx: Record<string, unknown>) => log.warn(m, ctx),
     })
     try {
       // Injected failure for the verification gate (see failOnce above): the batch
       // rolls back exactly as a constraint violation or a full disk would.
       if (injectFailure()) {
         throw new Error(
           `injected store failure (BB_TEST_FAIL_STORE_${failAlways ? "ALWAYS" : "ONCE"}=1)`,
         )
       }
       tx(batch)
       totalSymbols += batchSymbols
       totalRelationships += batchRelationships
       totalImports += batchImports
       // M72: security leads are written inside the SAME batch transaction, so a
       // rolled-back batch must not leave its leads in this run's total.
       totalSecurityLeads += batchSecurityLeads
       totalBridgeFactsRefused += batchBridgeFactsRefused
       for (const [reason, n] of batchBridgeRefusalReasons) {
         totalBridgeRefusalReasons.set(reason, (totalBridgeRefusalReasons.get(reason) ?? 0) + n)
       }
     } catch (error) {
       rolledBackBatches++
       rolledBackFiles += batch.length
       // #737: before skipping, re-run the batch file-by-file under capturing
       // wrappers to identify the exact violating row (previous behavior printed
       // only the driver message, leaving the rollback undiagnosable).
       diagnoseBatchFailure(error, batch)
       process.stderr.write(`[storeResults] batch ${i}-${i+batchSize} ROLLED BACK: ${error instanceof Error ? error.message : String(error)}\n`)
       log.error("batch insert failed", {
         error: error instanceof Error ? error.message : String(error),
         batchStart: i,
         batchSize,
       })
       // Transaction rolled back — the counter increments inside it are invalid.
       // Skip to next batch; don't count these as stored.
     }
 
     await new Promise((r) => setTimeout(r, 1))
   }
 
   // ========================================================================
   // ASYNC SEMANTIC EMBEDDINGS (BACKGROUND QUEUE)
   // Embeddings are non-blocking for indexing: they are queued on a shared,
   // serialized background drainer and processed after the main indexing
   // completes, so users get usable code intelligence immediately while
   // semantic vectors populate lazily. See queueBackgroundEmbeddings above.
   // ========================================================================
   if (semanticBatch.length > 0) {
     // Copy, never reference: semanticBatch is cleared below and must not
     // take the queued items down with it.
     const items = [...semanticBatch]
     semanticBatch.length = 0 // Clear to prevent double-processing
     queueBackgroundEmbeddings(projectId, projectPath, items)
   }
 
   // ========================================================================
   // MULTI-STRATEGY RELATIONSHIP RESOLUTION (optimized with temp table)
   // Build a lookup table once, then UPDATE via JOIN — avoids O(N*M)
   // correlated subqueries that kill performance on 100K+ relationships.
   // ========================================================================
   if (!options.skipResolution) {
     const symbolCount = rawDb
       .prepare(`SELECT count(*) as c FROM brain_symbol WHERE project_id = ?`)
       .get(projectId) as any
     if (symbolCount && symbolCount.c > 0) { // Always run — now fast since most relationships resolved at insert time
       log.info("resolving external symbol references", { symbolCount: symbolCount.c })
       try {
         // Build lookup tables — use individual run() calls (compiled Bun doesn't support exec())
         rawDb.run(`CREATE TEMP TABLE IF NOT EXISTS _res_qname (qualified_name TEXT PRIMARY KEY, symbol_id TEXT NOT NULL, file_id TEXT)`)
         rawDb.run(`CREATE TEMP TABLE IF NOT EXISTS _res_name_unique (name TEXT PRIMARY KEY, symbol_id TEXT NOT NULL, file_id TEXT)`)
         rawDb.run(`DELETE FROM _res_qname`)
         rawDb.run(`DELETE FROM _res_name_unique`)
         // Dedup on insert: duplicate qualified names across files must not
         // abort the whole resolution pass (PK conflict).
         // Deterministic winner for duplicate qualified names (MIN(id)) so
         // parallel indexing order can't change resolution results.
         rawDb.run(`INSERT OR IGNORE INTO _res_qname (qualified_name, symbol_id, file_id) SELECT qualified_name, MIN(id), MIN(file_id) FROM brain_symbol WHERE project_id = '${projectId}' AND qualified_name IS NOT NULL GROUP BY qualified_name`)
         rawDb.run(`INSERT OR IGNORE INTO _res_name_unique (name, symbol_id, file_id) SELECT name, MIN(id), MIN(file_id) FROM brain_symbol WHERE project_id = '${projectId}' GROUP BY name HAVING COUNT(*) = 1`)
 
         // Strategy 1: Qualified name exact match
         rawDb.run(`
           UPDATE brain_relationship
           SET target_symbol_id = _res_qname.symbol_id,
               -- EN-4: THIS PASS IS THE ONE THAT SILENTLY DROPPED THE BASIS. There are two
               -- resolution passes; this earlier arm was written before bindingBasis existed and
               -- never learned to stamp it. It runs FIRST, so it claims the rows the later
               -- instrumented pass would have handled - measured 1,094 of elixir's 1,155 contains
               -- rows ended with no basis even after the insert-time stamp was added.
               metadata = json_set(COALESCE(metadata, '{}'), '$.bindingBasis', 'r1-qualified-name'),
               is_cross_file = CASE
                 WHEN ${sourceFileIdSql()} IS NULL OR _res_qname.file_id IS NULL THEN brain_relationship.is_cross_file
                 WHEN ${sourceFileIdSql()} <> _res_qname.file_id THEN 1 ELSE 0 END
           FROM _res_qname
           WHERE brain_relationship.target_external = _res_qname.qualified_name
             AND brain_relationship.target_symbol_id IS NULL
             AND brain_relationship.target_external IS NOT NULL
             AND brain_relationship.project_id = '${projectId}'
         `)
 
         // Strategy 2: Name-only match with uniqueness
         rawDb.run(`
           UPDATE brain_relationship
           SET target_symbol_id = _res_name_unique.symbol_id,
               metadata = json_set(COALESCE(metadata, '{}'), '$.bindingBasis', 'r2-bare-name'),
               is_cross_file = CASE
                 WHEN ${sourceFileIdSql()} IS NULL OR _res_name_unique.file_id IS NULL THEN brain_relationship.is_cross_file
                 WHEN ${sourceFileIdSql()} <> _res_name_unique.file_id THEN 1 ELSE 0 END
           FROM _res_name_unique
           WHERE brain_relationship.target_external = _res_name_unique.name
             AND brain_relationship.target_symbol_id IS NULL
             AND brain_relationship.target_external IS NOT NULL
             AND brain_relationship.project_id = '${projectId}'
         `)
 
         // Strategy 3: Qualified name partial match for dotted names.
         //
         // MIN(sym.id), not `LIMIT 1`. Strategies 1 and 2 above both take MIN(id)
         // and say why: "Deterministic winner for duplicate names so parallel
         // indexing order can't change resolution results". Strategy 3 was the
         // one that did not, and `LIMIT 1` with no ORDER BY lets SQLite return
         // any matching row — so when a bare name matched several symbols the
         // winner was arbitrary.
         //
         // Measured on zod/src (324 real TypeScript files, 9,950 symbols),
         // indexing the SAME code into two separate roots:
         //
         //   43,347 relationships in each — identical COUNTS
         //   38,297 identical identity AND identical resolved target
         //        5,050 same identity, DIFFERENT resolved target
         //            calls 4,315 of 25,672 | references 550 | instantiates 107
         //        0 identities present in one index and not the other
         //
         // so no edge was found or lost — the same edges were found, and 12% of
         // them were attached to a different symbol depending on which run you
         // had. `bb_graph` and `bb_analyze callers/callees` therefore answered
         // differently for two people with identical code, and no cache key, diff
         // or audit trail was possible. The unattached count moved too: 14,359 vs
         // 14,450.
         //
         // `contains`, `overrides` and `implements` were stable, because they
         // resolve structurally (strategy 4 / explicit ids) rather than by name.
         // `calls`, the type real code produces most of, was the least stable.
         rawDb.run(`
           UPDATE brain_relationship
           SET target_symbol_id = (
               SELECT MIN(sym.id) FROM brain_symbol sym
               WHERE sym.name = SUBSTR(brain_relationship.target_external, INSTR(brain_relationship.target_external, '.') + 1)
                 AND sym.project_id = '${projectId}'
           )
           WHERE brain_relationship.target_symbol_id IS NULL
             AND brain_relationship.target_external IS NOT NULL
             AND brain_relationship.project_id = '${projectId}'
             AND INSTR(brain_relationship.target_external, '.') > 0
             -- A PATH IS NOT A MEMBER CHAIN, and this is the SECOND SITE of the same defect.
             -- extractLeaf (above) carried it in TypeScript: synthetic/main.zig split on '.'
             -- yields the EXTENSION zig, so a file reference binds to whatever symbol is named
             -- after its extension. json-lane measured 4,490 of 4,579 bound file-shaped edges
             -- (98.1%) bound to an extension-named symbol. The TypeScript separator test closed
             -- that rung AND THIS SQL RUNG RE-OPENED IT one step later: the SUBSTR below fires
             -- exactly where the repaired path now leaves NULL. Measured on the new store:
             -- 83,335 edges bound by this expression, 702 of them PATH-SHAPED.
             --
             -- The fix was CORRECT AND INSUFFICIENT, and the acceptance arms said so:
             --   ARM 1 FAILS  extension-named bindings 4,490 -> 4,490 (no movement)
             --   ARM 4 FAILS  bound/unbound            4,579/10 -> 4,579/10
             --   ARM 2 PASSES member paths still bind (not too wide)
             --   ARM 3 PASSES 2,259 member chains still reduce to their leaf (not too narrow)
             -- The guards mirror the TypeScript test exactly: a target carrying a path separator
             -- is left for a FILE CLAIM, never reduced to its extension.
             AND INSTR(brain_relationship.target_external, '/') = 0
         `)
 
         // Strategy 4 (M60, review JD2): the `<module>:<item>` import form.
         // See the standalone resolver for the full note. SAME shared
         // implementation as site 2 — the decision logic is unit tested in
         // src/ast/import-resolution.ts, so this is a call rather than a third
         // copy of the rules. Before the cross-language pass on purpose, for
         // the reason spelled out there.
         {
           const imp4 = resolveImportTargets(rawDb as any, projectId)
           if (imp4.resolved > 0) log.debug("import-target resolution (M60 JD2, inline)", { scanned: imp4.scanned, resolved: imp4.resolved })
         }

         // The OWNER CHANNEL's claim over the rows that state their own receiver.
         //
         // Placed here, immediately before the cross-language pass and after every
         // name-based strategy, for one reason: it RE-BINDS rows, so every pass below
         // has to see the final target rather than the ranking's guess. A member read
         // whose receiver the analyzer could name is a row a rule exists for, and the
         // ranking's answer for it is chosen by `s.id` TEXT order, which is a tie-break
         // and not a fact about PHP — see `claimOwnerCarryingTargets` for the full note,
         // the measurement on php's whole population, and the trade it makes.
         {
           const ownerClaim = claimOwnerCarryingTargets(rawDb as any, projectId)
           if (ownerClaim.withdrawn > 0) {
             log.debug("member owner resolution (owner channel authoritative)", {
               withdrawn: ownerClaim.withdrawn,
               scanned: ownerClaim.scanned,
               resolved: ownerClaim.resolved,
               inheritedResolved: ownerClaim.inheritedResolved,
               declined: ownerClaim.ownerAmbiguous + ownerClaim.ambiguousInChain + ownerClaim.notDeclared,
             })
           }
         }

         // Macro binding through the INCLUDE GRAPH (ledger J1-J4).
         //
         // Placed here, after every name-based strategy and BEFORE the P0-2 gates
         // and the cross-language evidence pass, because it RE-BINDS rows: a macro
         // whose name repeats in the project must be resolved to the header the
         // calling translation unit actually includes, and everything downstream
         // has to see that target. Before this pass the name resolver picked
         // `MIN(id)` among same-named macros, so `a.c` (which includes util.h)
         // bound to decoy.h's CHECK purely because `decoy` sorts first — and
         // stored it at confidence 1.0.
         {
           const macroBind = applyMacroIncludeBinding(rawDb as any, projectId)
           if (macroBind.scanned > 0) {
             log.debug("macro include-graph binding", {
               scanned: macroBind.scanned,
               reboundDirect: macroBind.reboundDirect,
               reboundTransitive: macroBind.reboundTransitive,
               reboundByOrder: macroBind.reboundByOrder,
               unresolvedNotReachable: macroBind.unresolvedNotReachable,
               noIncludeRecord: macroBind.noIncludeRecord,
             })
           }
         }

         // XL-4 — THE EVIDENCE MUST BE COMPUTED BEFORE THE GATE THAT JUDGES IT.
         //
         // The order here used to be: package-scope, THEN P0-2 binding gates, THEN
         // cross-language evidence. The gate's rule #4 asks "is this language pair a
         // declared interop pair?" and, for a pair that is NOT declared, refuses the
         // binding as a name coincidence — but the fact that decides whether it is a
         // coincidence (`bridge_mechanism`, written by the evidence pass) did not exist
         // yet, because the evidence pass ran after. So the gate could only answer with
         // the PAIR LIST, and a genuinely bridged row outside that list (a
         // `typescript -> bash` subprocess hand-off, a `python -> csharp` HTTP contract)
         // was judged by the wrong test. Measured live: 16 such rows survived, i.e. two
         // writers with different admission policies owned the same two columns.
         //
         // Running the evidence pass FIRST makes the gate's question answerable: a row
         // carries a mechanism or it does not. It is safe to hoist because the evidence
         // pass does not consume any binding the gates produce — it reads the source
         // file's own import/include records, the stored mechanism vocabulary and the
         // endpoint languages, none of which the gates modify.
         applyCrossLanguageEvidence(rawDb as any, projectId)

         // P0-2 (triage L-1/L-2, ISSUE-02): refuse name-coincidence bindings
         // BEFORE the marker certifies them. This is the insert-time resolve
         // arm; the deferred arm gets the same call in resolveRelationships.
         applyP02PackageScopedBinding(rawDb as any, projectId)
         // R4: the gate's refusals are a MEASUREMENT, not a side effect. It returns how
         // many bindings it removed, and both call sites used to throw that away — so a
         // pass that withdrew thousands of name-coincidence bindings left no record that
         // it had run, and "the resolver is less precise than it looks" was unobservable
         // from every log and every stored statistic.
         // GO PACKAGE LOCALITY runs BEFORE the shared binding gates: a bare callee proven to
      // belong to the calling package is a REBIND (a correction with evidence), and the gates
      // below would otherwise see the mis-bound row and refuse it, discarding the right answer.
      try {
        // CONTAINMENT FIRST: `contains` states both ends as declarations, so it needs no
        // resolution argument and must not be left to the name pass. See applyContainmentRepair.
        // r1 SCOPING IS NOT HERE. It selects on `bindingBasis = r1-qualified-name`, which strategy
        // 1 writes inside `resolveRelationships` - and that runs AFTER this function. Calling it
        // here scanned a population that did not exist yet and withdrew 0 on every run for weeks
        // while its own unit tests passed (see commit 58fdbac39). It now lives in
        // `runPostProcessing`, immediately after cross-file resolution. Do not move it back.
        const contain = applyContainmentRepair(rawDb as any, projectId)
        if (contain.repaired > 0) {
          log.info("containment repair", { scanned: contain.scanned, repaired: contain.repaired })
        }

        // GO PACKAGE LOCALITY stays HERE and is correct here: it REBINDS by the source file's own
        // import table rather than selecting on an existing target, so an unbound row is exactly
        // its input. It is the one pass in this block that belongs before resolution.
        const goLoc = applyGoPackageLocality(rawDb as any, projectId)
        if (goLoc.rebound > 0 || goLoc.unbound > 0) {
          log.info("go package locality", { scanned: goLoc.scanned, rebound: goLoc.rebound, unbound: goLoc.unbound })
        }
      } catch (e: any) {
        log.warn("go package locality skipped", { error: e?.message ?? String(e) })
      }
      const gateStats = applyP02BindingGates(rawDb as any, projectId)
      if (gateStats.unbound > 0) {
        log.info("binding gates withdrew name-coincidence bindings", { unbound: gateStats.unbound })
      }
      // A `strict-absent` NAMESPACE CLAIM MAY NOT OVERRULE A NAME THE PROJECT DECLARES.
      //
      // RUNS IMMEDIATELY AFTER `applyP02BindingGates`, DELIBERATELY, AND BEFORE RESOLUTION.
      // That refusal is what refuses these rows, and it runs in `storeResults` - before
      // `resolveRelationships` has a chance to bind anything. Restoring the marker later (in
      // `runPostProcessing`) would leave the rows unresolved forever, because resolution would
      // already have passed. MEASURED: wired late, the guard restored 4,535 rows and 0 of them bound.
      //
      // The policy is defined twice in the gate and both readers agree: `incoming-rule.ts:2145`
      // ("with decls > 0 the row keeps its declaration answer and the claim falls through") and
      // `incoming-gate.ts:2752` ("strict-absent namespace claim displaced a declaration-answered
      // target (must fall through)"). The STORE WRITER never implemented it, so a claim whose
      // stated precondition is "the project declares NOTHING with this name" was applied to rows
      // whose name the project declares. The row contradicted the marker that refused it.
      //
      // MEASURED on clojure-clojurescript: 13,114 strict-absent refused rows, 4,535 of which name
      // a symbol this project declares - verified at source (clojure.string and cljs.analyzer are
      // `module` symbols whose files exist in the corpus). 8,579 stay refused because the project
      // genuinely declares nothing (cljs.nodejs/require and friends), which is the claim working.
      //
      // The affected population is NOT Clojure-specific: the same marker governs rust, r, scala
      // and cpp rows, so this is one fix for a shared inference defect.
      try {
        const saRestore = applyStrictAbsentContradictionRestore(rawDb as any, projectId)
        if (saRestore.restored > 0) {
          log.info("strict-absent contradiction restored", {
            restored: saRestore.restored,
            scanned: saRestore.scanned,
            leftRefused: saRestore.leftRefused,
          })
        }
      } catch (saErr: any) {
        log.warn("strict-absent contradiction restore failed", { error: saErr?.message })
      }

        // JAVA GUARDS 1 AND 2 ARE NOT HERE. They inspect `target_symbol_id`, which is still NULL
        // at this point - `storeResults` runs BEFORE `resolveRelationships` populates it - so they
        // scanned an unbound table and withdrew ZERO on every run while their unit tests passed.
        // Guard 1 had `importedFrom` with nothing to compare against; guard 2 saw no self-edges at
        // all. Measured on the java lane's clean 807,197-row rebuild: only guard 3 (already in
        // runPostProcessing) fired. They now live there, after resolution.
        //
        // This is the third instance of the same defect in this file (see Hazard 6). Do not move
        // them back: any pass selecting on `target_symbol_id` must run AFTER resolution.
    // generated-code) and CLEARS anything else. It is idempotent and it is
         // the only writer of the two columns. The stamp was deleted rather than
         // kept as a fallback: a fallback is how the collision population would
         // grow back.
         //
         // XL-4: the CALL moved ABOVE the P0-2 gates, so the gate can read the
         // mechanism it judges by. An idempotent pass can safely run once, earlier.

         // M60/SDJ-8: cross-file `overrides` retarget.
         //
         // The strategies above resolve a relationship's target_symbol_id BY NAME,
         // which is right for `calls` and `uses` — a name identifies the thing. It
         // is wrong for `overrides`, where the target is a DECLARING ANCESTOR rather
         // than the name the source mentions: an analyzer that cannot see past its
         // own file publishes its best guess (the first supertype), and name
         // resolution then resolves that guess perfectly happily. Measured on
         // scala3: 677 low-confidence `overrides` rows in a 400-file draw, of which
         // 308 (45.5%) pointed at a supertype that does NOT declare the overridden
         // method, and 0 of 677 were fixable from one file. With the project-wide
         // hierarchy persisted (brain_symbol.super_types), 486 of 656 (74.1%)
         // resolve to an ancestor that verifiably declares it and 329 rows move.
         //
         // This runs HERE, after every symbol is stored, because that is the first
         // point at which the hierarchy is complete — the alternative is a second
         // parse pass, which the measurement says is unnecessary (this step costs
         // ~0.02% of index time).
         //
         // It only ever re-points a row at an ancestor that provably DECLARES the
         // method, so it cannot invent an edge; a row whose method no ancestor
         // declares is left exactly as it was, which keeps it visible as declared
         // low-confidence suspicion rather than silently deleting a real override.
         retargetCrossFileOverrides(rawDb as any, projectId)
         reconcilePhpProjectOverrides(rawDb as any, projectId)
         reconcilePhpTypeTargets(rawDb as any, projectId)
         reconcilePhpFunctionTargets(rawDb as any, projectId)

         // JULIA'S METHOD TABLE, the second landing site for the gate rule
         // (`script/m14/incoming-gate.ts --binding-collapse`, measured there as 1,489 edges moving
         // `amb -> resolved` with `unresolved` unchanged). The name strategies above bind a bare name
         // only when its count in the project is exactly 1, so every edge naming a multi-method
         // binding stays unbound — and the gate MODELS that rule, which is why the model and this pass
         // have to move together or the measurement and the store diverge silently.
         //
         // It is a NO-OP FOR EVERY OTHER LANGUAGE BY CONSTRUCTION: the language guard is a join on
         // `brain_file.language = 'julia'` inside the pass's own SQL, for the rows it may bind and for
         // the declarations that may form a binding, so a project of another language matches nothing.
         // It never re-points a row that already has a target and never rewrites a target's spelling.
         const juliaBind = retargetJuliaMethodTableBindings(rawDb as any, projectId)
         if (juliaBind.bound > 0 || juliaBind.foreignRowsSeen > 0) {
           log.info(
             `julia method-table bindings: ${juliaBind.bound} row(s) bound of ${juliaBind.scanned} ` +
             `unbound julia row(s) scanned, from ${juliaBind.keys} one-binding key(s) over ` +
             `${juliaBind.declarations} declaration(s); ${juliaBind.boundOwnFile} bound to a declaration ` +
             `in the row's own file; ${juliaBind.foreignRowsSeen} non-julia row(s) seen and untouched`,
           )
         }

         // Cleanup temp tables
         rawDb.run(`DROP TABLE IF EXISTS _res_qname`)
         rawDb.run(`DROP TABLE IF EXISTS _res_name_unique`)
       } catch (err) {
         log.warn("relationship resolution pass failed", { error: err })
       }
     } else {
       log.debug("skipping 2nd-pass relationship resolution for large dataset", { symbolCount: symbolCount?.c })
     }
 
     // B4: `brain_query_cache` is not written or read anywhere in this codebase — it
     // has DDL and two indexes and NO producer and NO consumer (verified by grepping
     // for INTO/FROM brain_query_cache across src/, script/ and validation/). The only
     // statements that ever touch it are these three DELETEs, which clear a cache that
     // nothing fills.
     //
     // The retry wrapper around it was therefore retrying an operation whose target can
     // never be non-empty: five attempts, a lock-contention backoff and a warning
     // channel, all for zero rows. Removed rather than kept "for safety" — a cache
     // clear that cannot clear anything is dead work inside the hot index path, and it
     // is also a lie in the log if it ever warns.
     const maxRetries = 1
     for (let attempt = 1; attempt <= maxRetries; attempt++) {
       try {
         break
       } catch (err: any) {
         if (attempt === maxRetries) {
           log.warn("post-index cache clear failed after retries", { error: err })
         } else {
           const delay = 50 * attempt
           await new Promise((resolve) => setTimeout(resolve, delay))
         }
       }
     }
   } // Close the if (!options.skipResolution) block
 
   if (totalBridgeFactsRefused > 0) {
     const reasons = [...totalBridgeRefusalReasons.entries()].map(([r, n]) => `${n}× ${r}`).join("; ")
     log.warn("bridge facts refused by the store (not stored in brain_bridge_fact)", {
       refused: totalBridgeFactsRefused,
       reasons,
     })
   }
   return {
     symbols: totalSymbols,
     relationships: totalRelationships,
     imports: totalImports,
     rolledBackBatches,
     rolledBackFiles,
     securityLeads: totalSecurityLeads,
     bridgeFactsRefused: totalBridgeFactsRefused,
     bridgeFactRefusalReasons: Object.fromEntries(totalBridgeRefusalReasons),
   }
  } finally {
    // M54.P1: restore the open-time FK policy on EVERY exit path (success,
    // throw, early return). The connection is process-cached and shared —
    // leaving it FK-OFF here would silently disable enforcement everywhere.
    if (process.env.BB_FK_ENFORCE === "0") {
      rawDb.run("PRAGMA foreign_keys = OFF")
    } else {
      rawDb.run("PRAGMA foreign_keys = ON")
    }
  }
}

// ============================================================================
// RELATIONSHIP RESOLUTION (run once at the end of indexing)
// ============================================================================

/**
 * What the name-resolution pass DID, in the terms the scaling gate measures.
 *
 * Reported from inside the pass on purpose. `script/perf/verify-scaling-linear.ts`
 * used to count candidates with its own SQL — a replica of the window plan's join —
 * so when the plan changed the gate kept measuring the old shape and the mismatch
 * read as an unexplained red. A gate may not certify a plan that is not the one
 * running; the number now comes from the table the live plan materialised.
 */
export interface ResolvePlanStats {
  /** Which plan the pass executed. */
  plan: "window" | "linear"
  /**
   * Rows in the largest intermediate the plan materialised. For the window plan
   * that is the ranked (relationship × same-named-symbol) relation — the `R × C`
   * fan-out; for the linear plan it is a per-name aggregate, bounded by the symbol
   * table. Comparable across plans by construction, which is what lets one check
   * bound both.
   */
  largestIntermediate: number
}

/**
 * The markdown structural-referent resolver, called from BOTH the full index and the bounded
 * incremental post-pass.
 *
 * IT WAS ONLY IN THE BOUNDED PATH AND THAT WAS A REAL BUG. `runBoundedPostProcessing` runs on
 * INCREMENTAL runs only (see its call site: `options.isIncremental && !skipPostProcessing`). A full
 * `bb index <dir>` calls `resolveRelationships` and never reaches the bounded path — so on a fresh
 * store the resolver was a no-op. Measured by the markdown lane on its own corpora: chartjs 402
 * arm-P bindings under the bounded path, and the fresh store held 0 markdown-file-identity rows.
 *
 * A resolver that only fires on one of the two index paths is the same failure this campaign keeps
 * finding: a correct answer nobody reaches. Both paths now call it.
 */
function applyMarkdownStructuralReferents(
  rawDb: { prepare: (sql: string) => any },
  projectId: ProjectID,
  log_: { log: (m: string) => void },
): void {
  try {
    const out = resolveMarkdownStructuralReferents(rawDb as any, projectId)
    if (out.boundByFileIdentity || out.boundByHeading) {
      log_.log(`  markdown: bound ${out.boundByFileIdentity} link(s) by file identity, ${out.boundByHeading} by same-document heading`)
    }
  } catch (e: any) {
    // A resolver failure must not fail the run — it is an improvement pass, not a required phase.
    log_.log(`  markdown: structural-referent resolution skipped (${e?.message ?? String(e)})`)
  }
}

/**
 * The FILE-CLAIM resolver — the arm that binds an edge to the file its own analyzer statted.
 *
 * Called from BOTH the full index and the bounded incremental post-pass, for the reason
 * `applyMarkdownStructuralReferents` above records at length: a resolver wired to only one of
 * the two paths is a correct answer nobody reaches, and that has already cost this campaign
 * one entire resolver.
 *
 * It runs AFTER `applyP02BindingGates` on both paths, deliberately. Gate 1 withdraws a binding
 * whose target lives in a non-code language, and a document file's identity symbol IS such a
 * target, so running before the gate would have every binding withdrawn on the next pass. The
 * gate's premise is scoped by `_fc_file_identity`'s exact predicate — a `module` symbol, which
 * carries a file's identity and nothing else.
 */
function applyFileClaimResolution(
  rawDb: { prepare: (sql: string) => any },
  projectId: ProjectID,
  log_: { log: (m: string) => void },
): void {
  try {
    const out = resolveFileClaims(rawDb as any, projectId)
    if (out.boundByFileClaim > 0) {
      log_.log(
        `  file claims: bound ${out.boundByFileClaim} of ${out.scanned} claimed edge(s)` +
          (out.multiCandidateClaims > 0 ? ` (${out.multiCandidateClaims} multi-candidate claim(s) left unbound)` : ""),
      )
    }
  } catch (e: any) {
    // An improvement pass must not fail the run. The failure is REPORTED rather than
    // swallowed, because a silent skip is indistinguishable from a zero-binding run.
    log_.log(`  file claims: resolution skipped (${e?.message ?? String(e)})`)
  }
}

async function resolveRelationships(projectId: ProjectID): Promise<ResolvePlanStats | null> {
  const { BrainDatabase } = await import("../brain/database")
  const rawDb = await BrainDatabase.getRawInstance(projectId)

  log.debug("starting final relationship resolution")

  const unresolved = (rawDb.prepare(
    `SELECT count(*) as c FROM brain_relationship WHERE target_symbol_id IS NULL AND target_external IS NOT NULL AND project_id = ?`
  ).get(projectId) as any)?.c || 0

  if (unresolved === 0) {
    // PY-B-015: this early return is every `bb index --post` on a converged store, and the
    // OWNER CHANNEL lives below it — so a stale or wrong receiver-owned binding was never
    // re-examined on the repair-only path, while the bounded refresh re-examines it
    // (`resolveMemberTargetsByOwner({ reconcile: true })`, run below). The owner channel is a
    // reconcile pass, not a NULL-only name arm: it writes only targets that actually changed and
    // is idempotent, so running it here is the repair-only counterpart of the bounded call.
    try {
      const ownerReconcile = resolveMemberTargetsByOwner(rawDb as any, projectId, { reconcile: true })
      if ((ownerReconcile.reconciledChanges ?? 0) > 0) {
        log.info("member owner reconcile changed receiver-owned rows on a converged store", {
          changed: ownerReconcile.reconciledChanges,
          scanned: ownerReconcile.scanned,
          resolved: ownerReconcile.resolved,
        })
      }
    } catch (ownerErr: any) {
      log.warn("member owner reconcile failed", { error: ownerErr?.message })
    }
    // `null`, not a zero: a pass that did not run must not report the best
    // possible measurement, and the gate throws on an absent one.
    log.debug("no unresolved relationships to resolve")
    return null
  }

  let stats: ResolvePlanStats | null = null

  try {
    // Build temp lookup tables once — avoids O(n*m) correlated subqueries
    rawDb.run(`CREATE TEMP TABLE IF NOT EXISTS _res_qname (qualified_name TEXT PRIMARY KEY, symbol_id TEXT NOT NULL, file_id TEXT)`)
    rawDb.run(`CREATE TEMP TABLE IF NOT EXISTS _res_name (name TEXT, symbol_id TEXT NOT NULL, file_id TEXT, cnt INTEGER)`)
    rawDb.run(`DELETE FROM _res_qname`)
    rawDb.run(`DELETE FROM _res_name`)

    // Populate qualified names (exact matches)
    rawDb.prepare(
      `INSERT OR IGNORE INTO _res_qname (qualified_name, symbol_id, file_id)
       SELECT qualified_name, MIN(id), MIN(file_id) FROM brain_symbol
       WHERE project_id = ? AND qualified_name IS NOT NULL GROUP BY qualified_name`
    ).run(projectId)

    // Populate names with uniqueness count
    rawDb.prepare(
      `INSERT OR IGNORE INTO _res_name (name, symbol_id, file_id, cnt)
       SELECT name, id, file_id, COUNT(*) OVER (PARTITION BY name)
       FROM brain_symbol WHERE project_id = ?`
    ).run(projectId)

    // Create indexes on temp tables
    rawDb.run(`CREATE INDEX IF NOT EXISTS _res_name_idx ON _res_name(name)`)
    rawDb.run(`CREATE INDEX IF NOT EXISTS _res_name_uniq_idx ON _res_name(name, cnt)`)
    // ── IMPORT-TARGET RESOLUTION RUNS FIRST, BEFORE ANY NAME PASS ────────────────────────────
    //
    // It used to run after every name strategy, and that made 730 of its rows invisible: a name
    // pass always produces an ANSWER (it picks by ranking), so by the time the import resolver
    // ran, the import rows it exists to decide were already bound - by coincidence - and it is
    // written to fill only `target_symbol_id IS NULL`.
    //
    // MEASURED on a fresh index of the python corpus: the resolver saw 794 rows in the pipeline
    // but 1,524 when called directly on the very same store, and `imports bound` stayed at 3,459
    // instead of 4,140. The 681 rows it resolves were not missing evidence; they were already
    // claimed by a weaker one.
    //
    // An import specifier is STRONGER evidence than a name match: it names the file AND the
    // binding. So it must decide before any ranking rule sees the row. The cross-language
    // normalization still runs after all of this, which is the constraint that made the original
    // placement - and this keeps it.
    {
      const imp = resolveImportTargets(rawDb as any, projectId)
      if (imp.resolved > 0) {
        log.debug("import-target resolution (M60 JD2)", {
          scanned: imp.scanned, resolved: imp.resolved, remaining: imp.byReason,
        })
      }
    }


    // ── CONTAINS LINE-HINT PASS (#612 follow-up; measured by the M14 systems e2e).
    //
    // A `contains` edge takes the CHILD's own naming line as `line_number` (#921), and among
    // same-file, same-name candidates the one written on that line is the intended target — the
    // eager insert-time statement (`resolveContainsTargetStmt`, above) orders by exactly that hint.
    // But a worker-pool index sets `skipResolution` and defers EVERY row to this pass, and the
    // own-file NAME pass below picks `MIN(id)` per (name, file): ids are
    // `${projectId}:${path}:${name}:${line}`, compared as TEXT, so `…:width:11` beats `…:width:6`
    // and BOTH same-named members land on the lexicographically smaller line, not on their own.
    //
    // MEASURED (script/m14/verify-systems-cluster-e2e.ts, the polyglot systems project): RED at
    // HEAD with `contains target resolved on the edge's own line (Engine contains width: edge line
    // 6, resolved target line 11)` and `the two same-named members resolved to DIFFERENT symbols
    // (got lines 11,11)`, GREEN with eager resolution forced (`BB_TEST_FORCE_EDGE_RESOLVE=1`) —
    // i.e. the eager statement is right and the deferred pass was the defect. So the hint is
    // applied HERE too, before the name passes can claim a contains row by id order.
    // Bounded resolution (scaling defect fix). The previous form materialized
    // `_res_contains_targets` with `ROW_NUMBER() OVER (PARTITION BY r.id ...)` over EVERY
    // same-named symbol in the project — 20,991,769 candidate rows on the bettercap specimen —
    // and failed the whole index with SQLITE_FULL. SQLite also refuses correlated references
    // to the UPDATE target inside a scalar subquery's ORDER BY ("no such column"), so the
    // ordering is applied here with the row context passed as BOUND PARAMETERS: the same
    // ordering as the eager path (same file, then own line, then declaration, then id), with
    // the project-wide fallback only when the edge's own file declares no such name.
    applyContainsLineHint(rawDb as any, projectId)

    // ── THE `importedFrom` SEAM (JAVA-W3-L-017, 2026-12-29) ──────────────────────────────────
    //
    // The Java analyzer publishes `metadata.importedFrom` on type-shaped reference edges whose
    // target's first segment is a single-type import of the file (`import org.a.Log;` +
    // `Log log;` -> `importedFrom: "org.a.Log"`), and has done since task-17. NOTHING in the
    // store consumed it: with two classes named `Log` (org.a and org.b) the row stayed
    // unresolved even though the file's own import names the exact qualified name, and the
    // symbol table already carries `qualified_name = "org.a.Log"`. Measured in a two-class
    // probe: `Log` bound by luck when the eager lookup chose org.a and stayed NULL when it
    // chose org.b — the import was never consulted.
    //
    // An import is STRONGER evidence than any name ranking, so it runs before the own-file
    // name passes (the same placement rule as `resolveImportTargets` above). It binds ONLY via
    // the exact qualified name (`_res_qname.qualified_name = importedFrom`), so an import of a
    // name the project does not declare (an external library) binds nothing and stays NULL.
    // `bindingBasis` is `r1-imported-from` so a reader can audit which rows the seam decided.
    try {
      const impFrom = rawDb.run(`
        UPDATE brain_relationship
        SET target_symbol_id = _res_qname.symbol_id,
            metadata = json_set(COALESCE(metadata, '{}'), '$.bindingBasis', 'r1-imported-from'),
            is_cross_file = CASE
              WHEN ${sourceFileIdSql()} IS NULL OR _res_qname.file_id IS NULL THEN brain_relationship.is_cross_file
              WHEN ${sourceFileIdSql()} <> _res_qname.file_id THEN 1 ELSE 0 END
        FROM _res_qname
        WHERE brain_relationship.target_external IS NOT NULL
          AND brain_relationship.project_id = '${projectId}'
          AND json_extract(brain_relationship.metadata, '$.importedFrom') = _res_qname.qualified_name
          AND (
            brain_relationship.target_symbol_id IS NULL
            -- EVIDENCE PRECEDENCE: the eager lookup / name passes pick by NAME, and the file's own
            -- import statement is stronger evidence than any name ranking. A row bound by a name
            -- basis to a declaration whose qualified name is NOT the imported one is re-bound to
            -- the imported class here; the static-import precedence guard (applyJavaStaticImportPrecedence-
            -- Guard) would otherwise only WITHDRAW it, leaving a resolvable row unresolved
            -- (probe deco3: import org.b.Property; @Property bound to org.a.Property by r2-bare-name,
            -- then withdrawn -> NULL).
            OR json_extract(brain_relationship.metadata, '$.bindingBasis') IN
               ('eager-target-lookup', 'r2-bare-name', 'r2-bare-name-same-file', 'r1-qualified-name')
          )
      `)
      if (Number(impFrom?.changes ?? 0) > 0) {
        log.debug("importedFrom resolution bound rows", { count: Number(impFrom?.changes ?? 0) })
      }
    } catch (e: any) {
      // A store whose metadata is not JSON, or an older schema without the column, simply
      // binds nothing here — the name passes still run.
      log.warn("importedFrom resolution failed (resolution continues without it)", { error: e?.message })
    }

    // P1-3 completion: bind Go selector calls whose RECEIVER type is declared in
    // the calling file (project types only). Runs BEFORE the name passes so a
    // genuine project receiver is decided by its declared type, not by the leaf
    // name; external receivers stay unresolved and are rejected read-side.
    try {
      const receiverBound = bindGoReceiverCalls(rawDb, projectId)
      if (receiverBound > 0) log.debug("bound Go receiver-typed calls", { count: receiverBound })
    } catch (e: any) {
      log.warn("Go receiver binding failed (resolution continues without it)", { error: e?.message })
    }

    // ── OWN-FILE PREFERENCE (M14 clause 4). Both lookup tables below collapse every name
    // and every dotted suffix to ONE global winner via `MIN(id)` — the lexicographically
    // smallest symbol id in the PROJECT. File paths sort, so an edge written in
    // `tests/docbook/html/admon.xsl` binds to the same-named template declared in the
    // PARALLEL tree `tests/docbook/fo/admon.xsl`: measured on libxslt, 138 of 388 `calls`
    // edges did exactly that, every one of them classified `in-document` by the analyzer
    // (i.e. the declaration IS in the edge's own file). The two statements below run FIRST
    // and bind only edges whose target is declared in the edge's OWN file; the project-wide
    // statements that follow are untouched and still fire for every row they fired for
    // before, because they require `target_symbol_id IS NULL`.
    rawDb.run(`CREATE TEMP TABLE IF NOT EXISTS _res_qname_own (qualified_name TEXT, file_id TEXT, symbol_id TEXT NOT NULL)`)
    rawDb.run(`DELETE FROM _res_qname_own`)
    rawDb.prepare(
      `INSERT INTO _res_qname_own (qualified_name, file_id, symbol_id)
       SELECT qualified_name, file_id, MIN(id) FROM brain_symbol
       WHERE project_id = ? AND qualified_name IS NOT NULL GROUP BY qualified_name, file_id`
    ).run(projectId)
    rawDb.run(`CREATE INDEX IF NOT EXISTS _res_qname_own_idx ON _res_qname_own(qualified_name, file_id)`)
    const r0own = rawDb.run(`
      UPDATE brain_relationship
      SET target_symbol_id = _res_qname_own.symbol_id,
          is_cross_file = 0
      FROM _res_qname_own
      WHERE brain_relationship.target_external = _res_qname_own.qualified_name
        AND _res_qname_own.file_id = (SELECT file_id FROM brain_symbol WHERE brain_symbol.id = brain_relationship.source_symbol_id LIMIT 1)
        AND brain_relationship.target_symbol_id IS NULL
        AND brain_relationship.target_external IS NOT NULL
        AND brain_relationship.project_id = '${projectId}'
    `)

    // ── OWN-FILE NAME PREFERENCE (arm B). The 15 `calls` rows arm A could not reach are bound by
    // strategy 1's PROJECT-WIDE qualified-name match to a symbol in another file whose qualified
    // name happens to equal the edge's target — measured shape: `colspec.colnum` binds to an
    // attribute symbol in `tests/docbook/test/article2.xml` (qualified_name exactly
    // `colspec.colnum`) while the edge's own file declares `colspec.colnum` as a template. The
    // analyzer's class for those edges is `in-document`, i.e. the declaration IS in the own file,
    // so the own file's NAME match is the intended target and the cross-file qualified-name match
    // is a coincidence. This runs after the own-file qualified-name pass (a stronger signal within
    // the same file) and before the project-wide statements.
    rawDb.run(`DROP TABLE IF EXISTS _res_name_own_scoped`)
    rawDb.run(`CREATE TEMP TABLE _res_name_own_scoped (name TEXT, file_id TEXT, symbol_id TEXT NOT NULL, line_start INTEGER)`)
    rawDb.run(`DELETE FROM _res_name_own_scoped`)
    // ── R2: THE PASS THAT ACTUALLY DECIDES THIS CASE, AND IT COMPARED TEXT ──────
    //
    // This is the own-file bare-name pass, and it is what binds a call to a same-named
    // declaration in its OWN file. `MIN(id)` over an id that ENDS IN A LINE NUMBER is a text
    // comparison, so it prefers line 100 over line 9 — proven: lexical MIN(":9",":100") =
    // ":100". Measured consequence on a two-declaration fixture (`dup` at line 9 and line
    // 100 in one file, called from line 2): the call bound to the declaration at line 100,
    // and it STILL bound to 100 after the `_i13_*` and `_res_bf` tables were corrected,
    // because this pass runs before them and this row never reached them.
    //
    // The ranking now uses the declaration line as a NUMBER, with the id kept as the
    // deterministic tiebreak for two rows that genuinely share a line.
    //
    // RV-B-2 IS STILL OPEN AND NOT FIXED HERE. Bounding by SCOPE (nearest preceding
    // declaration) was implemented and REVERTED: it left a previously bound call unbound and
    // failed `verify-xl-admission`'s include-chain arm, a row an independent verifier had
    // CONFIRMED. A fix that breaks proven-working behaviour is not a fix, and shipping one
    // while the row reads FIXED is the exact failure this campaign removes. The diagnosis is
    // recorded on the board instead: two same-named locals in one file bind to whichever
    // declaration sorts first, e.g. `fsharpKindResolver`'s `visit` (1002) resolving to the
    // `visit` at 1391.
    rawDb.prepare(
      `INSERT INTO _res_name_own_scoped (name, file_id, symbol_id, line_start)
       SELECT name, file_id, id, COALESCE(line_start, 0)
         FROM brain_symbol WHERE project_id = ?`
    ).run(projectId)
    rawDb.run(`CREATE INDEX IF NOT EXISTS _res_name_own_scoped_idx ON _res_name_own_scoped(name, file_id)`)
    // RV-B-2: A SAME-FILE NAME MATCH IS NOT A VISIBILITY PROOF.
    //
    // This pass kept ONE symbol per (name, file) — whichever declaration sorted first — and
    // bound EVERY same-file reference to it. Measured on `src/ast/project-index.ts`:
    // `fsharpKindResolver` declares `const visit` at 1002 and calls `visit(node)` at 1020, but
    // the store bound that call to the OTHER `visit` at 1391 — a forward reference 389 lines
    // away, from a function that has never heard of it.
    //
    // A reference resolves to the NEAREST PRECEDING declaration; a following one is used only
    // when nothing precedes it, because declarations hoist and dropping that case would lose
    // real bindings. Keeping every candidate also fixes the older text-comparison defect: the
    // ranking used to pick `MIN(id)` over an id ending in a line number, so it preferred line
    // 100 over line 9.
    //
    // THE SHAPE MATTERS. A first attempt put `brain_relationship.source_symbol_id` directly in
    // the SET subquery's WHERE clause, which SQLite REFUSES — "no such column" — and the throw
    // silently disabled this whole resolver, include-chain included. The source position is
    // materialised in a CTE and joined by row id instead.
    const r0ownName = rawDb.run(`
      WITH src AS (
        SELECT r.id AS rid,
               (SELECT file_id FROM brain_symbol WHERE id = r.source_symbol_id)   AS fid,
               (SELECT line_start FROM brain_symbol WHERE id = r.source_symbol_id) AS sl
          FROM brain_relationship r
         WHERE r.target_symbol_id IS NULL AND r.target_external IS NOT NULL
           AND r.project_id = '${projectId}'
      )
      UPDATE brain_relationship
      SET target_symbol_id = (
            SELECT c.symbol_id
              FROM _res_name_own_scoped c, src
             WHERE src.rid = brain_relationship.id
               AND c.name = brain_relationship.target_external
               AND c.file_id = src.fid
             ORDER BY
               CASE WHEN c.line_start <= src.sl THEN 0 ELSE 1 END,
               CASE WHEN c.line_start <= src.sl THEN -c.line_start ELSE c.line_start END,
               c.symbol_id
             LIMIT 1
          ),
          is_cross_file = 0,
          metadata = json_set(COALESCE(metadata,'{}'), '$.bindingBasis', 'r2-bare-name-same-file')
      WHERE brain_relationship.target_symbol_id IS NULL
        AND brain_relationship.target_external IS NOT NULL
        AND brain_relationship.project_id = '${projectId}'
        AND EXISTS (
              SELECT 1 FROM _res_name_own_scoped c, src
               WHERE src.rid = brain_relationship.id
                 AND c.name = brain_relationship.target_external
                 AND c.file_id = src.fid
            )
    `)

    // Strategy 1: Qualified name exact match (fast JOIN)
    const r1 = rawDb.run(`
      UPDATE brain_relationship
      SET target_symbol_id = _res_qname.symbol_id,
          metadata = json_set(COALESCE(metadata,'{}'), '$.bindingBasis', 'r1-qualified-name'),
          is_cross_file = CASE
            WHEN ${sourceFileIdSql()} IS NULL OR _res_qname.file_id IS NULL THEN brain_relationship.is_cross_file
            WHEN ${sourceFileIdSql()} <> _res_qname.file_id THEN 1 ELSE 0 END
      FROM _res_qname
      WHERE brain_relationship.target_external = _res_qname.qualified_name
        AND brain_relationship.target_symbol_id IS NULL
        AND brain_relationship.target_external IS NOT NULL
        AND brain_relationship.project_id = '${projectId}'
    `)

    // Strategy 2: Unambiguous name match (only if unique)
    const r2 = rawDb.run(`
      UPDATE brain_relationship
      SET target_symbol_id = _res_name.symbol_id,
          metadata = json_set(COALESCE(metadata,'{}'), '$.bindingBasis', 'r2-bare-name'),
          is_cross_file = CASE
            WHEN ${sourceFileIdSql()} IS NULL OR _res_name.file_id IS NULL THEN brain_relationship.is_cross_file
            WHEN ${sourceFileIdSql()} <> _res_name.file_id THEN 1 ELSE 0 END
      FROM _res_name
      WHERE brain_relationship.target_external = _res_name.name
        AND _res_name.cnt = 1
        AND brain_relationship.target_symbol_id IS NULL
        AND brain_relationship.target_external IS NOT NULL
        AND brain_relationship.project_id = '${projectId}'
    `)

    const resolvedBeforeDotted = (r0own?.changes || 0) + (r0ownName?.changes || 0) + (r1?.changes || 0) + (r2?.changes || 0)

    // Strategy 3 (M60 determinism fix): a DOTTED target, by SUFFIX on qualified_name.
    //
    // An edge written `ASTEngine.LanguageAnalyzer` could not be matched by strategy 1,
    // because a stored `qualified_name` is prefixed with the file stem:
    //
    //     edge says      ASTEngine.LanguageAnalyzer
    //     symbol holds   t0128_engine.ASTEngine.LanguageAnalyzer
    //
    // so the exact comparison can never be true for those rows, and the `_i13_*` plan
    // excludes dots and colons by construction. The ONLY resolver for a dotted target was
    // therefore the eager one at INSERT time, which reads a partially-populated database
    // and binds whatever file happened to be stored first. Measured on n200 before this
    // strategy: 1,200 dotted edges unattached and 322 of 62,085 bindings differing between
    // two identical runs, every one of them this shape.
    //
    // The lookup table is built the same way strategies 1 and 2 build theirs — one pass over
    // the symbols, indexed once — rather than a correlated `substr()` per relationship. The
    // correlated form was tried first and worked (dotted unattached 1,200 -> 424) but cost
    // 68 s of post-processing (13 s -> 82 s on n200), because a function on the column cannot
    // use an index. MIN(id) keeps the tie-break deterministic, as in strategies 1 and 2.
    rawDb.run(`CREATE TEMP TABLE IF NOT EXISTS _res_qsuffix (suffix TEXT, symbol_id TEXT NOT NULL, file_id TEXT)`)
    rawDb.run(`DELETE FROM _res_qsuffix`)
    rawDb.run(
      `
      WITH RECURSIVE suffixes(suffix, rest, id, file_id) AS (
        SELECT qualified_name, qualified_name, id, file_id
        FROM brain_symbol
        WHERE project_id = ? AND qualified_name IS NOT NULL
        UNION ALL
        SELECT substr(rest, instr(rest, '.') + 1), substr(rest, instr(rest, '.') + 1), id, file_id
        FROM suffixes WHERE instr(rest, '.') > 0
      )
      INSERT INTO _res_qsuffix (suffix, symbol_id, file_id)
      SELECT suffix, MIN(id), MIN(file_id) FROM suffixes WHERE instr(suffix, '.') > 0 GROUP BY suffix
    `,
      projectId,
    )
    rawDb.run(`CREATE INDEX IF NOT EXISTS _res_qsuffix_idx ON _res_qsuffix(suffix)`)

    // ── OWN-FILE PREFERENCE for the suffix table (see the note above strategy 1): the table
    // above keeps ONE symbol per suffix for the whole project, so a caller in `html/` gets the
    // `fo/` declaration. This per-(suffix, file) table keeps the own-file candidate reachable,
    // and binds it first; the global statement below is unchanged.
    rawDb.run(`CREATE TEMP TABLE IF NOT EXISTS _res_qsuffix_own (suffix TEXT, file_id TEXT, symbol_id TEXT NOT NULL)`)
    rawDb.run(`DELETE FROM _res_qsuffix_own`)
    rawDb.run(
      `
      WITH RECURSIVE suffixes(suffix, rest, id, file_id) AS (
        SELECT qualified_name, qualified_name, id, file_id
        FROM brain_symbol
        WHERE project_id = ? AND qualified_name IS NOT NULL
        UNION ALL
        SELECT substr(rest, instr(rest, '.') + 1), substr(rest, instr(rest, '.') + 1), id, file_id
        FROM suffixes WHERE instr(rest, '.') > 0
      )
      INSERT INTO _res_qsuffix_own (suffix, file_id, symbol_id)
      SELECT suffix, file_id, MIN(id) FROM suffixes WHERE instr(suffix, '.') > 0 GROUP BY suffix, file_id
    `,
      projectId,
    )
    rawDb.run(`CREATE INDEX IF NOT EXISTS _res_qsuffix_own_idx ON _res_qsuffix_own(suffix, file_id)`)
    const r3own = rawDb.run(`
      UPDATE brain_relationship
      SET target_symbol_id = _res_qsuffix_own.symbol_id,
          metadata = json_set(COALESCE(metadata,'{}'), '$.bindingBasis', 'r3-suffix-own'),
          is_cross_file = 0
      FROM _res_qsuffix_own
      WHERE brain_relationship.target_external = _res_qsuffix_own.suffix
        AND _res_qsuffix_own.file_id = (SELECT file_id FROM brain_symbol WHERE brain_symbol.id = brain_relationship.source_symbol_id LIMIT 1)
        AND brain_relationship.target_symbol_id IS NULL
        AND brain_relationship.target_external IS NOT NULL
        AND instr(brain_relationship.target_external, '.') > 0
        AND brain_relationship.project_id = '${projectId}'
    `)

    const r3 = rawDb.run(`
      UPDATE brain_relationship
      SET target_symbol_id = _res_qsuffix.symbol_id,
          metadata = json_set(COALESCE(metadata,'{}'), '$.bindingBasis', 'r3-suffix-global'),
          is_cross_file = CASE
            WHEN ${sourceFileIdSql()} IS NULL OR _res_qsuffix.file_id IS NULL THEN brain_relationship.is_cross_file
            WHEN ${sourceFileIdSql()} <> _res_qsuffix.file_id THEN 1 ELSE 0 END
      FROM _res_qsuffix
      WHERE brain_relationship.target_external = _res_qsuffix.suffix
        AND brain_relationship.target_symbol_id IS NULL
        AND brain_relationship.target_external IS NOT NULL
        AND instr(brain_relationship.target_external, '.') > 0
        AND brain_relationship.project_id = '${projectId}'
    `)
    // Strategy 3b: the LEAF of a dotted or qualified target, when that leaf is unique
    // in the project.
    //
    // Strategy 3 matches the dot-path, which is precise but fails whenever the referring
    // analyzer writes a module the symbol's `qualified_name` does not carry — measured: a
    // target `ASTEngine.SymbolKind` whose symbol is stored as `t0172_types.SymbolKind`.
    // The eager resolve used to catch those by matching the leaf name (with a proximity
    // ranking that depended on which file was stored first). This restores the coverage
    // without the ordering dependence, and it keeps strategy 2's contract: bind only when
    // the name is UNAMBIGUOUS (`cnt = 1`), so a qualified reference never silently lands
    // on one of several same-named symbols elsewhere in the project.
    //
    // The leaf is computed in JS over the DISTINCT unresolved target names (a few hundred),
    // not per row: SQLite has no "substring after the last occurrence" function, and a
    // correlated expression here is precisely the shape that made the first version of
    // strategy 3 cost 68 s of post-processing.
    const leafUpdate = rawDb.prepare(`
      UPDATE brain_relationship
      SET target_symbol_id = _res_name.symbol_id,
          is_cross_file = CASE
            WHEN ${sourceFileIdSql()} IS NULL OR _res_name.file_id IS NULL THEN brain_relationship.is_cross_file
            WHEN ${sourceFileIdSql()} <> _res_name.file_id THEN 1 ELSE 0 END
      FROM _res_name
      WHERE _res_name.name = ?
        AND _res_name.cnt = 1
        AND brain_relationship.target_external = ?
        AND brain_relationship.target_symbol_id IS NULL
        AND brain_relationship.project_id = '${projectId}'
    `)
    const dottedStillNull = rawDb.prepare(`
      SELECT DISTINCT target_external AS t FROM brain_relationship
      WHERE target_symbol_id IS NULL AND target_external IS NOT NULL AND project_id = ?
        AND (instr(target_external, '.') > 0 OR instr(target_external, ':') > 0)
    `).all(projectId) as Array<{ t: string }>
    let resolvedByLeaf = 0
    for (const { t } of dottedStillNull) {
      const leaf = t.split(/[.:]/).pop()
      if (!leaf) continue
      const res = leafUpdate.run(leaf, t)
      resolvedByLeaf += res?.changes || 0
    }

    // Strategy 3c: the SAME ranking the eager resolve used, applied in the pass.
    //
    // Strategy 3b binds a leaf only when it is UNAMBIGUOUS (`cnt = 1`), which is right for a
    // bare name but far too strict for a dotted one: in this repository (200,574 symbols)
    // almost no leaf is unique, so 3b barely fires. Measured on a full index: the eager resolve
    // attached 3,257 MORE edges than the pass did (+2,049 dotted, +2,244 colon), because it was
    // RANKING candidates (definition first, then same file, then same language, then lowest id)
    // and taking the best. The pass has to rank the same way, or removing it is a coverage
    // regression — which is exactly what the full-index comparison caught.
    //
    // It can, and deterministically: the eager resolve ranked against the symbols stored SO FAR,
    // so its answer depended on which worker finished first. This runs after the load over the
    // complete symbol set with the same ORDER BY, so the winner is a function of the corpus.
    //
    // The ranking is computed once into a temp table with ROW_NUMBER() (window functions are
    // already used elsewhere in this file — `_res_name` is built with COUNT(*) OVER), keyed by
    // (target name, source symbol). The UPDATE then joins on that key. The obvious form — a
    // correlated ORDER BY ... LIMIT 1 inside the SET — does NOT work here: SQLite answers
    // `no such column: brain_relationship.source_symbol_id` three levels deep, which aborted the
    // whole phase and left 45,037 attachments at 33,464 (measured).
    if (dottedStillNull.length > 0) {
      rawDb.run(`CREATE TEMP TABLE IF NOT EXISTS _res_leafmap (full TEXT PRIMARY KEY, leaf TEXT NOT NULL)`)
      rawDb.run(`DELETE FROM _res_leafmap`)
      const insertLeaf = rawDb.prepare(`INSERT OR IGNORE INTO _res_leafmap (full, leaf) VALUES (?, ?)`)
      for (const { t } of dottedStillNull) {
        // A PATH IS NOT A MEMBER CHAIN — the THIRD site of this defect, and the one that
        // actually bound ghostty's edges. A path-shaped target gets NO leaf entry, so no
        // global name can claim it through the join below. Deliberately narrow: `InitOpts.c`
        // (a field) and `a.b.c` (a member chain) keep the reduction that is CORRECT for them.
        if (t.includes("/") || t.includes("\\")) continue
        const leaf = t.split(/[.:]/).pop()
        if (leaf) insertLeaf.run(t, leaf)
      }
      // ── THE WINDOW FUNCTION IS GONE, AND THE RANKING IS UNCHANGED ──
      //
      // The shape above was `ROW_NUMBER() OVER (PARTITION BY r.target_external,
      // r.source_symbol_id ORDER BY …)` over a join of every unresolved edge to every
      // same-named symbol. SQLite plans that as `USE TEMP B-TREE FOR ORDER BY`, i.e. it
      // MATERIALISES AND SORTS the whole R × C fan-out before keeping R rows. Measured on
      // this repository's own index: 105,168 edges × 42,019,510 candidate pairs, needing
      // ~50 GB of transient /var/tmp and failing the entire run with SQLITE_FULL after
      // 12-14 min — reproducibly, and recoverably (free space returns on failure). The
      // same defect is recorded at the `_res_contains_targets` fix above, where the same
      // statement shape killed an index on the bettercap specimen.
      //
      // Replaced by the same three-lookup plan the I13 pass below already uses, whose
      // equivalence to the window form is measured rather than argued
      // (script/perf/probe-i13-equivalence.mjs). The argument, applied to THIS ordering:
      //
      //   key1 `(s.name = m.full) DESC` — constant FOR A GIVEN NAME, so it decides which
      //        NAME wins, per unresolved `full`: the name `full` when any symbol carries
      //        it, else the name `leaf`. The window computed this per row; it is a
      //        function of the edge's target alone (`_res_pickname`).
      //   key2 `COALESCE(is_declaration,0) ASC` — depends on the NAME, not the edge, so
      //        one GROUP BY gives the winning tier per name (`_res_tier`).
      //   key3 same source FILE DESC — within one file the language key cannot reorder
      //        candidates (a file has one language), so the winner there is the lowest id
      //        at the winning tier (`_res_bf`).
      //   key4 same source LANGUAGE DESC — same argument one level out (`_res_bl`).
      //   key5 `s.id ASC` — the total tiebreak (`_res_ba`).
      //
      // The pick is therefore one of exactly three candidates, each a lookup on a UNIQUE
      // index, and the intermediate is bounded by the SYMBOL table instead of by
      // edges × candidates. Numeric detail that must not drift: key4 compared
      // `f.language = (SELECT …)` where the subquery yields NULL when the source symbol is
      // missing (20,785 such rows here), and NULL matches nothing — so `_res_bl` keeps RAW
      // languages and the join uses `bl.lang = srcf.language`, NOT a COALESCEd bucket. A
      // COALESCE there would let an '' bucket claim rows the window left to key5.
      //
      // VERIFIED EQUIVALENT on a bounded sample of 198 distinct targets (193 after the
      // path-shaped exclusion, 185 keys, including the popular-name groups where the
      // ranking keys actually compete) drawn from this index: ran BOTH the old window
      // statement and this one over the same sample and compared every
      // (full, src_id) -> (symbol_id, symbol_file): 0 disagreements, 0 missing, 0 extra.
      // The proof is bounded because the old plan over the WHOLE population IS the defect.
      rawDb.run(`DROP TABLE IF EXISTS temp._res_best`)
      rawDb.run(`DROP TABLE IF EXISTS temp._res_pickname`)
      rawDb.run(`DROP TABLE IF EXISTS temp._res_tier`)
      rawDb.run(`DROP TABLE IF EXISTS temp._res_bf`)
      rawDb.run(`DROP TABLE IF EXISTS temp._res_bl`)
      rawDb.run(`DROP TABLE IF EXISTS temp._res_ba`)
      rawDb.run(`
        CREATE TEMP TABLE _res_pickname AS
        SELECT m.full AS full,
               CASE WHEN EXISTS (SELECT 1 FROM brain_symbol s
                                  WHERE s.project_id = ? AND s.name = m.full)
                    THEN m.full ELSE m.leaf END AS pick_name
        FROM _res_leafmap m
      `, projectId)
      rawDb.run(`CREATE UNIQUE INDEX temp._res_pickname_key ON _res_pickname(full)`)
      rawDb.run(`
        CREATE TEMP TABLE _res_tier AS
        SELECT name, MIN(COALESCE(is_declaration, 0)) AS tier
        FROM brain_symbol WHERE project_id = ? GROUP BY name
      `, projectId)
      rawDb.run(`CREATE UNIQUE INDEX temp._res_tier_name ON _res_tier(name)`)
      rawDb.run(`
        -- ── R2: MIN(id) IS A TEXT COMPARISON, AND THE ID ENDS IN A LINE NUMBER ──
        --
        -- An id is project:path:name:line, so a lexicographic MIN prefers line 100 over
        -- line 9 — proven: lexical MIN(":9",":100") = ":100". When several
        -- same-named declarations share a file (an overload set, a nested scope, a pair of
        -- test cases), this ranking therefore picked the declaration with the
        -- LEXICOGRAPHICALLY smallest line suffix rather than the earliest or the most
        -- relevant one, and nothing marked the collapse.
        --
        -- The ranking now uses the DECLARATION LINE as a number, with the id only as the
        -- deterministic tiebreak when two rows genuinely share a line.
        CREATE TEMP TABLE _res_bf AS
        SELECT name, file_id, symbol_id FROM (
          SELECT s.name AS name, s.file_id AS file_id, s.id AS symbol_id,
                 ROW_NUMBER() OVER (
                   PARTITION BY s.name, s.file_id
                   ORDER BY COALESCE(s.is_declaration, 0) DESC, COALESCE(s.line_start, 0) ASC, s.id ASC
                 ) AS rn
          FROM brain_symbol s
          JOIN _res_tier t ON t.name = s.name AND t.tier = COALESCE(s.is_declaration, 0)
          WHERE s.project_id = ?
        ) WHERE rn = 1
      `, projectId)
      rawDb.run(`CREATE UNIQUE INDEX temp._res_bf_key ON _res_bf(name, file_id)`)
      rawDb.run(`
        -- R2: same rule as _res_bf above — rank by the real declaration line, not by the
        -- text of an id whose suffix is that line.
        CREATE TEMP TABLE _res_bl AS
        SELECT name, lang, symbol_id FROM (
          SELECT s.name AS name, f.language AS lang, s.id AS symbol_id,
                 ROW_NUMBER() OVER (
                   PARTITION BY s.name, f.language
                   ORDER BY COALESCE(s.is_declaration, 0) DESC, COALESCE(s.line_start, 0) ASC, s.id ASC
                 ) AS rn
          FROM brain_symbol s
          JOIN _res_tier t ON t.name = s.name AND t.tier = COALESCE(s.is_declaration, 0)
          JOIN brain_file f ON f.id = s.file_id
          WHERE s.project_id = ? AND f.language IS NOT NULL
        ) WHERE rn = 1
      `, projectId)
      rawDb.run(`CREATE UNIQUE INDEX temp._res_bl_key ON _res_bl(name, lang)`)
      rawDb.run(`
        -- R2: and here. This is the project-wide fallback, where a name with no same-file or
        -- same-language match is bound to one arbitrary copy across the repo — so the
        -- tiebreak decides which FILE a call reaches, and it was a text comparison of ids.
        CREATE TEMP TABLE _res_ba AS
        SELECT name, symbol_id FROM (
          SELECT s.name AS name, s.id AS symbol_id,
                 ROW_NUMBER() OVER (
                   PARTITION BY s.name
                   ORDER BY COALESCE(s.is_declaration, 0) DESC, COALESCE(s.line_start, 0) ASC, s.id ASC
                 ) AS rn
          FROM brain_symbol s
          JOIN _res_tier t ON t.name = s.name AND t.tier = COALESCE(s.is_declaration, 0)
          WHERE s.project_id = ?
        ) WHERE rn = 1
      `, projectId)
      rawDb.run(`CREATE UNIQUE INDEX temp._res_ba_key ON _res_ba(name)`)
      // The three LEFT JOINs are the plan. `IS NOT NULL` on the pick is load-bearing for
      // the same reason it is in the I13 pass: the apply step is `UPDATE … FROM _res_best`,
      // so a row carrying a NULL target would write NULL over an edge an earlier strategy
      // already resolved and silently un-bind it.
      rawDb.run(`
        CREATE TEMP TABLE _res_best AS
        SELECT r.target_external AS full,
               r.source_symbol_id AS src_id,
               COALESCE(bf.symbol_id, bl.symbol_id, ba.symbol_id) AS symbol_id,
               tgt.file_id AS symbol_file
        FROM brain_relationship r
        JOIN _res_pickname p ON p.full = r.target_external
        LEFT JOIN brain_symbol src ON src.id = r.source_symbol_id
        LEFT JOIN brain_file srcf ON srcf.id = src.file_id
        LEFT JOIN _res_bf bf ON bf.name = p.pick_name AND bf.file_id = src.file_id
        LEFT JOIN _res_bl bl ON bl.name = p.pick_name AND bl.lang = srcf.language
        LEFT JOIN _res_ba ba ON ba.name = p.pick_name
        LEFT JOIN brain_symbol tgt ON tgt.id = COALESCE(bf.symbol_id, bl.symbol_id, ba.symbol_id)
        WHERE r.project_id = ? AND r.target_symbol_id IS NULL AND r.target_external IS NOT NULL
          AND COALESCE(bf.symbol_id, bl.symbol_id, ba.symbol_id) IS NOT NULL
      `, projectId)
      rawDb.run(`DROP TABLE IF EXISTS temp._res_tier`)
      rawDb.run(`DROP TABLE IF EXISTS temp._res_bf`)
      rawDb.run(`DROP TABLE IF EXISTS temp._res_bl`)
      rawDb.run(`DROP TABLE IF EXISTS temp._res_ba`)
      rawDb.run(`CREATE INDEX IF NOT EXISTS _res_best_idx ON _res_best(full, src_id)`)
      const r3c = rawDb.run(`
        UPDATE brain_relationship
        SET target_symbol_id = b.symbol_id,
            metadata = json_set(COALESCE(metadata,'{}'), '$.bindingBasis', 'i13-ranked'),
            is_cross_file = CASE
              WHEN ${sourceFileIdSql()} IS NULL OR b.symbol_file IS NULL THEN brain_relationship.is_cross_file
              WHEN ${sourceFileIdSql()} <> b.symbol_file THEN 1 ELSE 0 END
        FROM _res_best b
        WHERE b.full = brain_relationship.target_external
          AND b.src_id IS brain_relationship.source_symbol_id
          AND brain_relationship.target_symbol_id IS NULL
          AND brain_relationship.target_external IS NOT NULL
          AND brain_relationship.project_id = '${projectId}'
      `)
      resolvedByLeaf += r3c?.changes || 0
    }

    const resolved = resolvedBeforeDotted + (r3?.changes || 0) + (r3own?.changes || 0) + resolvedByLeaf
    log.debug("relationship resolution completed", {
      resolved,
      resolvedByQualifiedExact: r1?.changes || 0,
      resolvedByUniqueName: r2?.changes || 0,
      resolvedByDottedSuffix: r3?.changes || 0,
      resolvedByOwnFilePreference: (r0own?.changes || 0) + (r0ownName?.changes || 0) + (r3own?.changes || 0),
      resolvedByLeafFallback: resolvedByLeaf,
      unresolved,
    })

    // Strategy 4 (M60, review JD2): the `<module>:<item>` import form.
    //
    // Strategies 1-3 match a bare `name`, a `qualified_name` (`Owner.member`),
    // or — for a dotted target — everything after the first `.`. None of them
    // can match `./util.js:helper`, which is what every analyzer emitting the
    // `module:item` convention actually writes: javascript, typescript,
    // python, dart, and vue/svelte by delegation. Measured end to end on a
    // 2-file project: 4 of 4 `imports` edges UNRESOLVED while `exports` edges
    // (a bare name) and cross-file `calls`/`instantiates` all resolved — the
    // `path:item` FORM is what failed, not the targets.
    //
    // The decision logic lives in src/ast/import-resolution.ts and is unit
    // tested there (30 assertions, including every shape it must refuse), so this is a call,
    // not a fourth copy. IT NOW RUNS ABOVE, BEFORE THE NAME PASSES - see the block that moved
    // it. The cross-language normalization still runs after this point, which is the constraint
    // the original placement was written to satisfy and which the new placement keeps.

    // ── The authoritative name-resolution pass (review I13) ──
    //
    // Strategies 1, 2 and 4 above only fill `target_symbol_id IS NULL`, and that is
    // the whole problem. `storeResults` already resolved most edges at INSERT time,
    // and it could not do it correctly: the relationship loop there sits INSIDE
    // `for (const result of batch)`, so a file's edges are matched against only the
    // symbols stored SO FAR — its own, plus earlier files in the same batch. Which
    // of two same-named symbols an edge binds to therefore depended on the order
    // batches happened to be stored, and because every strategy above requires IS
    // NULL, a wrong attachment made at insert time was never revisited. This
    // function is the first point at which the symbol table is complete, so it is
    // the only place a correction can be correct.
    //
    // MEASURED on zod/src (324 real TypeScript files, 9,950 symbols, 43,347
    // relationships), indexing ONE root twice with a fresh store each time so every
    // id is identical by construction:
    //
    //   brain_file / brain_symbol / brain_import   0 differing rows
    //   resolution agreement   6-12% of edges disagree, varying with scheduling
    //   unattached             14,090 vs 14,139 — a different NUMBER resolve each run
    //
    //   run1 v4/classic/compat.ts:getErrorMap:51
    //   run2 v3/errors.ts:getErrorMap:11
    //
    // Two files exporting a same-named function is everyday, and which one an edge
    // binds to was a function of store order. The counts never move, so every
    // count-based check passed while the graph underneath differed: bb_graph and
    // bb_analyze callers/callees answered differently for two people with identical
    // code, and a bug that reproduced locally but not in CI had no explanation.
    //
    // `contains` and `overrides` were EXACTLY stable, and that is the diagnosis
    // rather than a coincidence: they resolve structurally — by explicit id, and by
    // the edge's own line_number inside its own file — so they never consult a name
    // that could have several candidates.
    //
    // The population is read off the data rather than guessed. Measured over one
    // clean index of that corpus, the attached target's `name` EQUALS
    // `target_external` for 100% of calls, exports, uses, extends, instantiates,
    // implements and contains, 69% of references, and 0% of overrides and imports
    // (those resolve structurally and by the `module:item` form). So the guard below
    // — a bare name, i.e. no `.` and no `:`, which is what strategies 1-4 and this
    // pass between them own — is exactly the name-resolved population, and it leaves
    // dotted `module:item` and structural edges to the strategies above.
    //
    // `contains` is excluded because its target is pinned to the edge's own line
    // rather than to a name, so recomputing it by name would discard the pin.
    //
    // SET-BASED, and that is the whole trick. The obvious formulation is a
    // correlated subquery per row; measured, it takes 167 s for these 43,347
    // relationships, of which 164 s is the apply step alone rescanning the pick
    // table once per relationship. A window function over a join resolves every
    // relationship in one pass: 5.3 s total (109 ms source table, 2.6 s pick,
    // 2.6 s apply). The ranking is `resolveTargetStmt`'s, deliberately — a
    // definition ahead of a declaration (#612), then same-file, then
    // same-language — with `s.id` making the choice total.
    //
    // IDEMPOTENCE is the property that makes this a fix rather than another
    // opinion, and it is checked: the pass is a fixed point, so running it twice
    // assigns identical targets (attachment count 32,082 and a content fingerprint
    // of all 43,347 assignments unchanged). An earlier attempt placed this in
    // `storeResults`, where it resolved against a partial table and could not work;
    // an earlier SQL spelling correlated the UPDATE target from a subquery's ORDER
    // BY, which does not resolve and threw SQLITE_ERROR inside a catch that hid it.
    // Both are why the location and the set-based shape are load-bearing.
    // THE SCOPED PORT of this plan lives in `src/ast/import-resolution.ts`
    // (`resolveRankedBareNameTargets`), because the bounded incremental pass has to make
    // the same decision for the rows its own run re-stored and nothing else in the code
    // base could. The two are kept honest by a measurement rather than by this comment:
    // `script/m65/verify-refresh-resolution.ts` compares the refreshed store's whole edge
    // state with a full index of the same source, for every lane of the fleet.
    rawDb.run(`DROP TABLE IF EXISTS temp._i13_src`)
    rawDb.run(`DROP TABLE IF EXISTS temp._i13_tier`)
    rawDb.run(`DROP TABLE IF EXISTS temp._i13_best_file`)
    rawDb.run(`DROP TABLE IF EXISTS temp._i13_best_lang`)
    rawDb.run(`DROP TABLE IF EXISTS temp._i13_best_any`)
    rawDb.run(`DROP TABLE IF EXISTS temp._i13_pick`)
    // ── THIS IS THE LINEAR PLAN: THREE PER-NAME AGGREGATES, THREE LOOKUPS ──
    //
    // Same ranking as the window function it replaces — definition ahead of
    // declaration, then same-file, then same-language, then lowest id. What changed
    // is how it is computed. The window function joined EVERY relationship to EVERY
    // symbol sharing its target name, materialised all R × C pairs and sorted them to
    // keep R of them, and C is not constant in project size: a popular name
    // accumulates one candidate per file (`constructor`: 104 at 200 files, 329 at
    // 800), so the pass was O(rels × N). Measured on nested pools of this
    // repository's own files (script/perf/make-pools.sh), fresh index per tier:
    //
    //   files  relationships  candidate pairs  pairs/rel   resolve ms
    //      47          7,920           8,598         1.09           246
    //     196         61,333         175,869         2.87         4,335
    //     396         90,971         620,821         6.82        10,846
    //     796        121,782       1,518,309        12.47        20,395
    //
    // pairs/relationship is the term that grows, and it is counted from the written
    // index rather than timed, so it is a property of the DATA and not a load
    // artifact. `script/perf/verify-scaling-linear.ts` bounds it, and its before-arm
    // record (validation/m60/results/scaling-linear.before-linux.json) fails at
    // 2.50× over a 4× tier increase.
    //
    // Three observations make the expensive part unnecessary — and they are CHECKED,
    // not argued. script/perf/probe-i13-equivalence.mjs computes both plans on the
    // same index and compares every `(rel_id → target_symbol_id)` assignment at all
    // four tiers: 0 disagreements, same row count, plus a negative control (a plan
    // that drops the tier term) that is CAUGHT rather than reported clean:
    //
    //   1. `COALESCE(s.is_declaration, 0) ASC` depends on the NAME, not on the
    //      relationship: every candidate at a higher tier loses to every candidate at
    //      the minimum tier, so one GROUP BY fixes the tier per name.
    //   2. Within one file the language term is CONSTANT (`f.language` is a column of
    //      brain_file, and brain_file.id is the primary key), so the third key cannot
    //      reorder same-file candidates and the winner among them is the lowest id.
    //   3. Therefore the winner is one of exactly three candidates, in order: lowest
    //      id at the minimum tier in the relationship's own file; failing that, in
    //      the relationship's own language; failing both, lowest id at the minimum
    //      tier anywhere.
    //
    // Each of the three joins below is a lookup on a UNIQUE index, so the cost per
    // relationship is O(log symbols) instead of O(candidates for its name), and the
    // aggregates are O(symbols) to build. Ported from `rescue/perf-index-scaling`,
    // which measured 8.6× at n800 (14,484 → 1,685 ms) with the equivalence digest
    // unchanged.
    //
    // The gate that bounds this reads the number the plan reports about itself (see
    // `ResolvePlanStats` above), cross-checked against the written index. That is a
    // repair, not a preference: the gate used to count candidates with its own SQL —
    // a copy of the window plan's join — which kept returning the window shape after
    // the join was gone, and the mismatch was reported as unexplained.
    //
    // (History that still constrains the shape: a correlated subquery per row took
    // 167 s, of which 164 s was the apply step alone; and an earlier attempt lived in
    // `storeResults`, where it resolved against a partial table. Both are why nothing
    // here is per-row correlated and why the UPDATE stays `FROM _i13_pick`.)
    //
    // The source file and language the ranking depends on, materialised once
    // because they cannot be correlated out of a subquery's ORDER BY here.
    //
    // ── THIS TABLE ONLY NEEDS THE ROWS THE PLAN CAN APPLY TO (K19) ──
    //
    // It used to materialise EVERY relationship in the project — and then a UNIQUE
    // index on it — while `_i13_pick` keeps only the rows whose `target_external` is a
    // BARE name (no '.', no ':') and not a `contains`. So most of the widest temp table
    // in the plan was built, indexed, and thrown away by the very next statement.
    // Measured on the production index:
    //
    //   all relationships ..................... 1,577,443
    //   eligible for _i13_pick ..................   574,161   (36.4%)
    //   rows materialised and never eligible .... 1,003,282   (63.6% dead weight)
    //
    // The predicates below are `_i13_pick`'s OWN `r.`-predicates, copied verbatim so
    // the two statements cannot drift into disagreement: pushing down a filter the
    // consumer does not apply would drop rows that were resolvable, and that would be a
    // correctness change disguised as a performance one. `COALESCE(bf/bl/ba) IS NOT
    // NULL` is deliberately NOT pushed down — it depends on the three candidate tables
    // this statement must not read.
    //
    // This also directly reduces the temp-space pressure that made an earlier version
    // of this phase die with SQLITE_FULL (C1): the biggest intermediate the plan builds
    // is now bounded by the resolvable population instead of by every stored edge.
    rawDb.run(`
      CREATE TEMP TABLE _i13_src AS
      SELECT r.id AS rel_id, src.file_id AS src_file, COALESCE(sf.language, '') AS src_lang
      FROM brain_relationship r
      LEFT JOIN brain_symbol src ON src.id = r.source_symbol_id
      LEFT JOIN brain_file sf ON sf.id = src.file_id
      WHERE r.project_id = '${projectId}'
        AND r.target_external IS NOT NULL
        AND r.relationship_type <> 'contains'
        AND instr(r.target_external, '.') = 0
        AND instr(r.target_external, ':') = 0
    `)
    // ── THE JOIN KEY NEEDS AN INDEX, AND ITS ABSENCE COST 260× ──
    //
    // Without this, the pick's plan depends on whether `sqlite_stat1` exists, and
    // on a FRESH index it does not: the pipeline runs ANALYZE at the END, after
    // resolution. Measured on the n50 pool, no statistics, this exact query:
    //
    //   without this index   `SEARCH r USING INDEX brain_rel_project_idx` then
    //                        `SCAN t` — one full scan of _i13_src per relationship
    //                        row (7,968 × 7,968 here), 15.6 s
    //   with it              `SEARCH t USING INDEX _src_rel (rel_id=?)`, 0.060 s
    //
    // The index is on the join key, so it makes EITHER order cheap rather than
    // forcing one, and it does not depend on statistics that do not exist yet at
    // this point in the pipeline. This is also the likely cause of the "resolve
    // 889,631 ms at n200" that docs/UNMERGED-WORK.md recorded as unexplained while
    // the same branch's own numbers said 712 ms: same SQL, planner chose per
    // statistics that were not there.
    rawDb.run(`CREATE UNIQUE INDEX temp._i13_src_rel ON _i13_src(rel_id)`)
    // ── THE DECLARATION TIER IS GONE BECAUSE IT COULD NOT RANK ANYTHING (K18) ──
    //
    // This plan's FIRST ranking key was `COALESCE(s.is_declaration, 0) ASC` — "a
    // definition beats a declaration" (#612). It was implemented as a per-name
    // `_i13_tier` aggregate plus `AND t.tier = COALESCE(s.is_declaration, 0)` on each
    // of the three candidate lookups. That join is a no-op unless a NAME has
    // candidates at MORE THAN ONE tier, and on this corpus no name does: measured
    // over the production index (566,491 symbols),
    //
    //   SELECT COUNT(*) FROM (SELECT name FROM brain_symbol GROUP BY name
    //     HAVING MIN(COALESCE(is_declaration,0)) = 0
    //        AND MAX(COALESCE(is_declaration,0)) = 1);   -- 0 mixed-tier names
    //
    // and the equivalence of the plan with and without the join is exact, not
    // approximate:
    //
    //   symbols the join excludes ............ 0
    //   _i13_best_any ids with vs without ..... 75,558 vs 75,558 rows, 0 differing
    //
    // The cause is one seam away: `brain_symbol.is_declaration` is NULL on 566,489 of
    // 566,491 rows and 1 on exactly 2, because C function prototypes are not emitted
    // as separate symbols at all (the C analyzer's `declaration` case does not push a
    // Function symbol), so the one language this key was designed for supplies no
    // pairs for it to order. A ranking key that cannot rank is worse than no key: it
    // makes a reader believe a tiebreak exists. Carrying a dead join also cost a
    // 75,558-row aggregate and a UNIQUE index on every index run.
    //
    // DELETING the key is the honest half of K18. POPULATING `is_declaration` is the
    // other half and is NOT done here — it belongs at the analyzer seam (C/cpp/rust/
    // zig publishing `metadata.isDeclaration`, which `pool-worker.ts:1784` already
    // carries when present) and would need its own measurement round. Until then this
    // plan must not claim the ordering, so the claim is withdrawn with the code.
    //
    // The ranking that REMAINS is the one that does discriminate, unchanged:
    // same-file, then same-language, then lowest id. It is written below exactly as
    // before — only the inert tier predicate is removed from each candidate lookup.
    rawDb.run(`
      -- R2: THE RANKING THAT ACTUALLY DECIDES, AND IT COMPARED TEXT.
      --
      -- An id is project:path:name:line, so MIN(s.id) prefers line 100 over line 9 —
      -- proven: lexical MIN(":9",":100") = ":100". This table picks the target among
      -- same-name declarations within one file (an overload set, a nested scope, two test
      -- cases), so a text MIN silently chose by line-number SPELLING order rather than by
      -- declaration order, and nothing recorded that a choice had been made.
      --
      -- The window ranks by the real line as a NUMBER, with the id kept as the
      -- deterministic tiebreak for two rows on the same line.
      CREATE TEMP TABLE _i13_best_file AS
      SELECT name, file_id, symbol_id FROM (
        SELECT s.name AS name, s.file_id AS file_id, s.id AS symbol_id,
               ROW_NUMBER() OVER (
                 PARTITION BY s.name, s.file_id
                 ORDER BY COALESCE(s.line_start, 0) ASC, s.id ASC
               ) AS rn
        FROM brain_symbol s
        WHERE s.project_id = '${projectId}'
      ) WHERE rn = 1
    `)
    rawDb.run(`CREATE UNIQUE INDEX temp._i13_best_file_key ON _i13_best_file(name, file_id)`)
    // (2b) Observation 3b: lowest id within one language. The key is the COALESCEd
    // language, so the '' bucket exists and '' matches '' — the same comparison the
    // window key made.
    rawDb.run(`
      -- R2: same rule — rank by the declaration line as a number.
      CREATE TEMP TABLE _i13_best_lang AS
      SELECT name, lang, symbol_id FROM (
        SELECT s.name AS name, COALESCE(f.language, '') AS lang, s.id AS symbol_id,
               ROW_NUMBER() OVER (
                 PARTITION BY s.name, COALESCE(f.language, '')
                 ORDER BY COALESCE(s.line_start, 0) ASC, s.id ASC
               ) AS rn
        FROM brain_symbol s
        LEFT JOIN brain_file f ON f.id = s.file_id
        WHERE s.project_id = '${projectId}'
      ) WHERE rn = 1
    `)
    rawDb.run(`CREATE UNIQUE INDEX temp._i13_best_lang_key ON _i13_best_lang(name, lang)`)
    // (2c) Observation 3c: lowest id, no further preference.
    rawDb.run(`
      -- R2: and here, where the choice decides WHICH FILE a name resolves to project-wide.
      CREATE TEMP TABLE _i13_best_any AS
      SELECT name, symbol_id FROM (
        SELECT s.name AS name, s.id AS symbol_id,
               ROW_NUMBER() OVER (
                 PARTITION BY s.name
                 ORDER BY COALESCE(s.line_start, 0) ASC, s.id ASC
               ) AS rn
        FROM brain_symbol s
        WHERE s.project_id = '${projectId}'
      ) WHERE rn = 1
    `)
    rawDb.run(`CREATE UNIQUE INDEX temp._i13_best_any_key ON _i13_best_any(name)`)
    // The three LEFT JOINs are the plan, and the `IS NOT NULL` filter on the pick is
    // load-bearing: the window plan emitted a row only when a candidate MATCHED, and
    // the apply step is `UPDATE … FROM _i13_pick`, so a row carrying a NULL target
    // would write NULL over a target strategies 1/2/4 had already resolved and
    // un-bind a live edge. `_i13_best_any` is populated for every name that has at
    // least one symbol, so the COALESCE is NULL exactly when no symbol carries the
    // target name — which is precisely the no-candidate case.
    //
    // `bf.file_id = t.src_file` cannot match when `t.src_file IS NULL` (the source
    // symbol is missing — 26,522 rows on the n800 index), and that is the right
    // answer rather than an accident: the window key compared `s.file_id = NULL`,
    // which is NULL, and SQLite sorts NULL last under DESC, so no candidate claimed
    // the same-file tier there either.
    rawDb.run(`
      CREATE TEMP TABLE _i13_pick AS
      SELECT t.rel_id AS rel_id,
             COALESCE(bf.symbol_id, bl.symbol_id, ba.symbol_id) AS target_symbol_id
      FROM _i13_src t
      JOIN brain_relationship r ON r.id = t.rel_id
      LEFT JOIN _i13_best_file bf ON bf.name = r.target_external AND bf.file_id = t.src_file
      LEFT JOIN _i13_best_lang bl ON bl.name = r.target_external AND bl.lang = t.src_lang
      LEFT JOIN _i13_best_any  ba ON ba.name = r.target_external
      WHERE r.project_id = '${projectId}'
        AND r.target_external IS NOT NULL
        AND r.relationship_type <> 'contains'
        AND instr(r.target_external, '.') = 0
        AND instr(r.target_external, ':') = 0
        AND COALESCE(bf.symbol_id, bl.symbol_id, ba.symbol_id) IS NOT NULL
    `)
    // The number this plan reports: the largest intermediate it materialised, counted
    // from the tables it built rather than from an expression restated in a second
    // query — a restatement is a copy that can drift from the plan it describes.
    // Bounded by the stored-relationship count, which is the linear claim itself.
    const _i13Largest = (rawDb.prepare(`
      SELECT MAX(c) AS m FROM (
        SELECT COUNT(*) AS c FROM _i13_best_file
        UNION ALL SELECT COUNT(*) FROM _i13_best_lang
        UNION ALL SELECT COUNT(*) FROM _i13_best_any
        UNION ALL SELECT COUNT(*) FROM _i13_pick
      )
    `).get() as any).m as number
    stats = { plan: "linear", largestIntermediate: _i13Largest }
    rawDb.run(`DROP TABLE IF EXISTS temp._i13_best_file`)
    rawDb.run(`DROP TABLE IF EXISTS temp._i13_best_lang`)
    rawDb.run(`DROP TABLE IF EXISTS temp._i13_best_any`)
    // Without this the apply step degrades to a scan per row — the 164 s above.
    rawDb.run(`CREATE UNIQUE INDEX temp._i13_pick_rel ON _i13_pick(rel_id)`)
    // ── K8: THE AUTHORITATIVE PASS MUST NOT OVERWRITE A BINDING IT DID NOT MAKE ──
    //
    // Every strategy above this one is guarded `target_symbol_id IS NULL`, so each binds
    // only what is still unbound and the passes compose. This UPDATE was the exception:
    // it joined on `id = p.rel_id` with no such guard, so `_i13` silently REPLACED the
    // bindings strategies r1/r2/r3 had just made.
    //
    // That is a correctness inversion, not a preference: r3 resolves a dotted suffix
    // against the caller's OWN file, and `_i13` was free to re-point the result at a
    // global same-named symbol in another file. The work of the more precise pass was
    // being discarded by the less precise one, and because no strategy stamped its
    // identity (fixed in the preceding commit) the overwrite was invisible.
    //
    // The guard makes the authoritative pass exactly what its name claims for the rows it
    // is authoritative FOR: the ones nothing above it could bind. This can only ever keep
    // a binding, never remove one, so it cannot reduce resolved edges.
    const i13Before = Number(
      (rawDb.prepare(`SELECT COUNT(*) AS c FROM _i13_pick p
         JOIN brain_relationship r ON r.id = p.rel_id
        WHERE r.target_symbol_id IS NOT NULL`).get() as any)?.c ?? 0,
    )
    rawDb.run(`
      UPDATE brain_relationship
      SET target_symbol_id = p.target_symbol_id,
          metadata = json_set(COALESCE(metadata,'{}'), '$.bindingBasis', 'i13-ranked')
      FROM _i13_pick p
      WHERE brain_relationship.id = p.rel_id
        AND brain_relationship.target_symbol_id IS NULL
    `)
    if (i13Before > 0) {
      log.debug("i13 declined to overwrite an existing binding", { rows: i13Before })
    }
    // The target these rows now hold is not necessarily the one insert-time picked,
    // so the cross-FILE flag is recomputed for the same population. Before the
    // cross-language pass below on purpose: that pass is upgrade-only, so it has to
    // see the final target to fill its bridge.
    rawDb.run(`
      UPDATE brain_relationship
      -- IDX-016/017: the ENDPOINTS decide the flag, not whichever Join happened to match.
      -- This arm INNER JOINs both ends, so a FILE-LEVEL row (source_symbol_id IS NULL) is
      -- excluded from the UPDATE and keeps whatever a previous writer stored -- that is how
      -- the store came to hold both directions of the error. Rows whose source is a file
      -- actor have NO symbol join, so they are recomputed here from source_external
      -- through the same shared expression the other arms use.
      SET is_cross_file = CASE
            WHEN ${sourceFileIdSql()} IS NULL THEN brain_relationship.is_cross_file
            WHEN ${sourceFileIdSql()} <> t.file_id THEN 1 ELSE 0 END
      FROM brain_symbol t
      WHERE t.id = brain_relationship.target_symbol_id
        AND brain_relationship.project_id = '${projectId}'
        AND brain_relationship.relationship_type <> 'contains'
        AND instr(brain_relationship.target_external, '.') = 0
        AND instr(brain_relationship.target_external, ':') = 0
    `)
    rawDb.run(`DROP TABLE IF EXISTS temp._i13_src`)
    rawDb.run(`DROP TABLE IF EXISTS temp._i13_pick`)

    // A refuted external claim must be cleared BEFORE the name arms and the owner channel
    // below re-examine the row, otherwise the marker keeps a bindable row out of every pass.
    try {
      const refuted = refuteUnprovableExternalClaims(rawDb as any, projectId)
      if (refuted.refuted > 0) {
        log.debug("refuted analyzer external claims the store disproves", { examined: refuted.examined, refuted: refuted.refuted })
      }
    } catch (e: any) {
      log.warn("external-claim refutation failed", { error: e?.message })
    }

    // ── THE SHARED RESOLVERS, ON THE FULL PASS TOO ───────────────────────────
    //
    // M65's refresh-parity measured the SAME two-file fixture indexed two ways. In
    // ten language lanes the BOUNDED REFRESH bound the cross-file call while a FULL
    // index of the identical source left it unresolved — `python`, `rust`, `ruby`,
    // `clojure`, `dart`, `erlang`, `groovy`, `julia`, `nim`, `r`, `scala`, `zig`,
    // `php`, `objective-c` all measured `before=0, after=2`. The gate's premise is
    // that a refresh converges on the full state; here the full state was the WORSE
    // of the two, so every lane's parity comparison failed for a reason that has
    // nothing to do with refreshing.
    //
    // Cause: the full pipeline resolves through the inline SQL strategies above, and
    // the bounded pass resolves through the SHARED resolvers in
    // `import-resolution.ts`. Two implementations of one question, and they disagree
    // on this shape — the inline arms do not bind a bare callee whose declaration is
    // `target_external` and unique in the project, which `resolveNameTargets` binds
    // correctly (measured directly on a finished store: `scanned:1, resolved:1`).
    //
    // POSITION IS THE CONTRACT, AND THE FIRST TWO ATTEMPTS GOT IT WRONG. Run AFTER
    // the owner channel, these resolvers RE-BOUND rows that channel had just
    // withdrawn — they only ever fill `target_symbol_id IS NULL`, which is exactly
    // what a withdrawal leaves behind — and `xl/verify-resolution-fixes` caught it
    // ("an unproven receiver is NOT bound to a same-named member — bound=1 of 1",
    // plus a dropped withdrawal marker). The owner channel is AUTHORITATIVE over rows
    // that state their own receiver, so a name pass must not be able to win such a
    // row back. Running HERE — after every name strategy and BEFORE the owner channel
    // and the binding gates — means these resolvers only ever see rows that no
    // authoritative decider has claimed, and then the owner channel and the gates get
    // the last word over their own populations, exactly as they do today.
    //
    // This does not replace the inline arms; it finishes what they left. Every shared
    // resolver is `target_symbol_id IS NULL`-only by construction, so no row an inline
    // arm already decided can be re-pointed here. The order matches the bounded arm's
    // (`resolveNameTargets` → dotted → import → ranked), so the two paths converge.
    {
      const namedFull = resolveNameTargets(rawDb as any, projectId)
      const dottedFull = resolveDottedTargets(rawDb as any, projectId)
      const importsFull = resolveImportTargets(rawDb as any, projectId)
      const rankedFull = resolveRankedBareNameTargets(rawDb as any, projectId)
      const fullResolved = namedFull.resolved + dottedFull.resolved + importsFull.resolved + rankedFull.resolved
      if (fullResolved > 0) {
        log.debug("shared resolvers finished rows the inline strategies left", {
          named: namedFull.resolved,
          dotted: dottedFull.resolved,
          imports: importsFull.resolved,
          ranked: rankedFull.resolved,
        })
      }
    }

    // ── `is_cross_file` AFTER THE RESOLVERS, BECAUSE THE FLAG FOLLOWS THE TARGET ──
    //
    // The `_i13` arm above recomputes the flag, but it runs BEFORE the shared resolvers bind
    // anything — so every row those resolvers just gave a target keeps the flag INSERT wrote,
    // and INSERT writes 0. Measured on the python fixture: a file-level `imports` edge from
    // module `b.py` to the symbol in `a.py` stored `is_cross_file = 0` on a FULL index while a
    // bounded refresh of the same source stored `1`. The refresh was right; the full index was
    // the one storing the falsehood, which is why python and protobuf failed parity in the
    // direction that looks backwards.
    //
    // `crossFileSql` is the shared rule (`src/brain/cross-file.ts`), and it is not a blind
    // overwrite: it keeps a row's previous value when either endpoint is unresolved, because
    // "I do not know" must never be written as "same file" — the second half of IDX-016. So
    // this settles exactly the rows whose endpoints are now known and leaves every other row
    // as it was.
    rawDb.run(`
      UPDATE brain_relationship
         SET is_cross_file = ${crossFileSql()}
       WHERE project_id = '${projectId}'
         AND is_cross_file IS NOT ${crossFileSql()}
    `)

    // The OWNER CHANNEL's claim over the rows that state their own receiver, for the
    // same reason and in the same position as the call in `storeResults`: after every
    // name-based strategy (including this pass's own plan, which is the one that binds
    // the deferred population in the worker-pool flow) and before the cross-language
    // pass, so that pass sees the target this channel chose. See
    // `claimOwnerCarryingTargets` in `member-owner-resolution.ts`.
    {
      const ownerClaim = claimOwnerCarryingTargets(rawDb as any, projectId)
      if (ownerClaim.withdrawn > 0) {
        log.debug("member owner resolution (owner channel authoritative)", {
          withdrawn: ownerClaim.withdrawn,
          scanned: ownerClaim.scanned,
          resolved: ownerClaim.resolved,
          inheritedResolved: ownerClaim.inheritedResolved,
          declined: ownerClaim.ownerAmbiguous + ownerClaim.ambiguousInChain + ownerClaim.notDeclared,
        })
      }
    }

    reconcilePhpProjectOverrides(rawDb as any, projectId)
    reconcilePhpTypeTargets(rawDb as any, projectId)
    reconcilePhpFunctionTargets(rawDb as any, projectId)

    // Macro binding through the INCLUDE GRAPH (ledger J1-J4), the deferred arm.
    //
    // This pass is the one that resolves the forward references of the default
    // worker-pool flow, so it is where a macro call's target is finally decided.
    // Like the insert-time site it runs AFTER every name-based strategy and
    // BEFORE the P0-2 gates, and it is the LAST word on a macro target: the
    // include graph is a complete account of where a macro could have come from,
    // so a name-resolution guess must not survive it.
    {
      const macroBind = applyMacroIncludeBinding(rawDb as any, projectId)
      if (macroBind.scanned > 0) {
        log.debug("macro include-graph binding (deferred arm)", {
          scanned: macroBind.scanned,
          reboundDirect: macroBind.reboundDirect,
          reboundTransitive: macroBind.reboundTransitive,
          reboundByOrder: macroBind.reboundByOrder,
          unresolvedNotReachable: macroBind.unresolvedNotReachable,
          noIncludeRecord: macroBind.noIncludeRecord,
        })
      }
    }

    // XL-4 (site 2 of 2): the evidence pass runs BEFORE the gates here for the same
    // reason it does at the insert-time site — the gate judges by `bridge_mechanism` and
    // cannot judge a column nothing has written yet. See the long note at the insert-time
    // call for the measurement (16 rows admitted under two different policies).
    applyCrossLanguageEvidence(rawDb as any, projectId)

    // P0-2: the deferred arm must obey the same binding gates as the insert-time
    // arm BEFORE anything certifies a name coincidence as an edge.
    applyP02PackageScopedBinding(rawDb as any, projectId)
    // R4 — same contract on the deferred arm: report what the gates refused.
    const deferredGateStats = applyP02BindingGates(rawDb as any, projectId)
    if (deferredGateStats.unbound > 0) {
      log.info("binding gates withdrew name-coincidence bindings", {
        unbound: deferredGateStats.unbound,
        pass: "deferred",
      })
    }
    // THE DEFERRED ARM REFUSES TOO, so the contradiction restore must run here as well - otherwise
    // the second `applyP02BindingGates` call re-refuses every row the first arm had restored, which
    // is exactly what happened when this guard was wired only beside the insert-time gate: the
    // markers existed in the code, the direct call restored 4,535 rows, and the pipeline produced 0.
    // One refusal, two call sites, so one guard needs two call sites.
    try {
      const saRestoreDeferred = applyStrictAbsentContradictionRestore(rawDb as any, projectId)
      if (saRestoreDeferred.restored > 0) {
        log.info("strict-absent contradiction restored (deferred arm)", {
          restored: saRestoreDeferred.restored,
          scanned: saRestoreDeferred.scanned,
          leftRefused: saRestoreDeferred.leftRefused,
        })
      }
    } catch (saErr2: any) {
      log.warn("strict-absent contradiction restore failed (deferred arm)", { error: saErr2?.message })
    }
    // AND REBIND WHAT WAS RESTORED. The restore above clears the refusal marker, but it runs AFTER
    // every name strategy in this function has already been applied - so a restored row sits
    // unresolved until the NEXT index. MEASURED: without this, 4,535 rows restored and 0 of them
    // bound. Binding here uses exactly the strategy-2 rule (exact name, unique project-wide
    // declaration, MIN(id) for determinism) so it cannot invent a target the resolver would not.
    //
    // It is scoped to rows this guard restored, by its own marker, so it can never touch a row the
    // name pass already decided.
    try {
      const rebind = rawDb
        .prepare(
          `UPDATE brain_relationship
              SET target_symbol_id = (
                    SELECT MIN(s.id) FROM brain_symbol s
                     WHERE s.project_id = brain_relationship.project_id
                       AND s.name = brain_relationship.target_external
                  ),
                  metadata = json_set(COALESCE(metadata, '{}'), '$.bindingBasis', 'strict-absent-restored-r2')
            WHERE project_id = ?
              AND target_symbol_id IS NULL
              AND json_extract(metadata, '$.restoredBy') IS NOT NULL
              AND (SELECT COUNT(*) FROM brain_symbol s
                    WHERE s.project_id = brain_relationship.project_id
                      AND s.name = brain_relationship.target_external) = 1`,
        )
        .run(projectId)
      if (Number(rebind.changes || 0) > 0) {
        log.info("strict-absent restored rows rebound", { rebound: Number(rebind.changes) })
      }
    } catch (rbErr: any) {
      log.warn("strict-absent rebind failed", { error: rbErr?.message })
    }

    // Cross-language EVIDENCE (ledger C2/C3/I1-I5) — the deferred arm's call.
    //
    // The name-collision stamp that stood here is GONE, for the reason spelled
    // out at the insert-time site and in src/ast/cross-language-evidence.ts: its
    // only evidence was that two files carried different language labels, and
    // replaying it flags 52,023 edges dominated by Node stdlib name collisions.
    // This call marks a row only where a stored record names the mechanism, and
    // clears the rows the old stamp wrote. It is idempotent.
    //
    // THE UNREACHABILITY THAT MADE THE OLD WRITE DEAD CODE IS ALSO GONE. That
    // write sat 423 lines after the `_res_best` CREATE TEMP TABLE that throws
    // SQLITE_FULL on a large corpus, inside one `try` whose `catch` rethrows — so
    // on any run that completed, the write had already been skipped. The stamp
    // here is a single statement with no materialisation in front of it, and the
    // AUTHORITATIVE pass runs as its own post-processing phase (see
    // `runPostProcessing` → "crossLanguage") so a relationships-phase failure
    // cannot erase it.
    //
    // XL-4: the CALL now runs ABOVE the P0-2 gates (see the note there). This site
    // only documents where the authoritative phase lives.

    // P0-2: candidate floors for the deferred arm, same policy as the
    // insert-time arm.
    applyP02CrossLanguageDegrade(rawDb as any, projectId)

    // ── RECURSION IS A FACT, NOT AN ERROR (K21) ──
    //
    // A `calls` row whose target IS its own source is the store's only representation
    // of a recursive function — but it is byte-identical to a mis-resolution, and
    // nothing in the pipeline marked which it was. Measured: 1,763 such rows on the
    // production index (70.8% of all 2,488 self-edges), with NO pass anywhere applying
    // `target_symbol_id <> source_symbol_id` at either the insert (`:4337`) or any of
    // the 8 update sites, so `bb_graph`/`bb_impact` could not separate a real cycle
    // from a resolution artefact.
    //
    // The resolution here is not to delete them — a recursive function genuinely calls
    // itself, and dropping the row would lose a true edge. It is to LABEL it, so the
    // question "is this a cycle or a bug?" has a stored answer instead of needing a
    // re-derivation. `metadata.recursive` is set only where the type admits recursion
    // (`calls`/`references`/`overrides`); `contains` and `exports` are anti-symmetric
    // and can never legitimately self-reference, so those are left alone — K20's
    // candidate guard is what prevents the `contains` class, and any that survive an
    // older index are still visibly unlabelled rather than silently certified.
    try {
      const labelled = rawDb.prepare(`
        UPDATE brain_relationship
           SET metadata = json_set(COALESCE(metadata, '{}'), '$.recursive', 1)
         WHERE project_id = ?
           AND target_symbol_id IS NOT NULL
           AND target_symbol_id = source_symbol_id
           AND relationship_type IN ('calls', 'references', 'overrides')
           AND json_extract(COALESCE(metadata, '{}'), '$.recursive') IS NULL
      `).run(projectId)
      const n = Number(labelled?.changes || 0)
      if (n > 0) log.debug("labelled recursive self-calls", { count: n })
    } catch (e: any) {
      // A metadata write must never fail the resolution phase; the rows stay
      // unlabelled and are therefore still visible as "not yet classified".
      log.warn("recursive self-edge labelling skipped", { error: e?.message })
    }

    // Cleanup
    rawDb.run(`DROP TABLE IF EXISTS _res_qname`)
    rawDb.run(`DROP TABLE IF EXISTS _res_name`)
  } catch (err) {
    // Rethrow. This catch used to swallow, and swallowing here is what made a
    // FAILED resolution indistinguishable from a successful one at every
    // structured surface — see the note at the throw.
    log.warn("relationship resolution failed", { error: err })
    throw err
  }

  return stats
}

// ============================================================================
// CROSS-SYMBOL TAINT RESOLUTION (called from worker)
// ============================================================================

/**
 * The cross-symbol taint statement, exported so the measurement that guards its
 * plan (`script/perf/probe-taint-plan-stats.ts`) runs THIS text rather than a
 * hand-copied replica of it.
 *
 * That is not a style preference. `script/perf/verify-scaling-linear.ts` counted
 * candidates with a replica of the plan it was supposed to be measuring, so
 * replacing the plan changed nothing in its number and the gate stayed red on
 * code that no longer performed the join. A probe that re-types the statement it
 * reports on measures the probe.
 */
export const CROSS_SYMBOL_TAINT_QUERY = `
    WITH Sources AS (
      SELECT id, source_symbol_id
      FROM brain_taint_flow
      WHERE project_id = ? AND sink_symbol_id IS NULL AND source_type != 'unresolved'
    ),
    Sinks AS (
      SELECT id, sink_symbol_id
      FROM brain_taint_flow
      WHERE project_id = ? AND source_symbol_id IS NULL AND sink_type != 'unresolved'
    ),
    ResolvedFlows AS (
      SELECT 
        src.id AS flow_source_id,
        snk.id AS flow_sink_id,
        snk.sink_symbol_id AS target_symbol_id,
        src.source_symbol_id || '|||' AS path
      FROM Sources src
      JOIN Sinks snk ON src.source_symbol_id = snk.sink_symbol_id
      
      UNION ALL
      
      SELECT 
        src.id AS flow_source_id,
        snk.id AS flow_sink_id,
        snk.sink_symbol_id AS target_symbol_id,
        src.source_symbol_id || '|||' || r.target_symbol_id || '|||' AS path
      FROM Sources src
      JOIN brain_relationship r ON src.source_symbol_id = r.source_symbol_id
      JOIN Sinks snk ON r.target_symbol_id = snk.sink_symbol_id
    )
    SELECT flow_source_id, flow_sink_id, target_symbol_id, MIN(LENGTH(path)) as depth, path
    FROM ResolvedFlows
    GROUP BY flow_source_id, flow_sink_id, target_symbol_id
    LIMIT 10000
  `

export async function resolveCrossSymbolTaints(projectId: ProjectID): Promise<number> {
  // M72: this resolver stitched isolated-source rows to isolated-sink rows through
  // call edges. The default pipeline no longer writes those legacy rows, so the
  // resolver has nothing legitimate to join — returning early is the honest no-op,
  // and it protects a direct caller (probes, post-processing) that forgot the gate.
  if (!securityLegacyEnabled()) {
    log.debug("cross-symbol taint resolution skipped (legacy detector disabled)", { projectId })
    return 0
  }
  log.debug("starting cross-symbol taint resolution", { projectId })
  const { BrainDatabase } = await import("../brain/database")
  const rawDb = await BrainDatabase.getRawInstance(projectId)
  const now = Date.now()

  // ── THIS STATEMENT IS PLANNED BLIND ON A FRESH INDEX, AND THE BLIND PLAN IS 600× ──
  //
  // The query below joins brain_taint_flow (both CTEs) to brain_relationship, and
  // SQLite chooses its join order when the statement is PREPARED. On a fresh index
  // there are no statistics to choose with: the pipeline's `ANALYZE` runs at the
  // END, after this phase, so the planner is looking at two tables whose sizes it
  // has never measured. It then scans the taint table once per source row instead
  // of probing it.
  //
  // MEASURED on the ASP.NET Core index (12,177 files, 1,134,292 relationships,
  // 19,903 taint rows, 16,343 sources / 1,963 sinks), same data, same statement:
  //
  //   sqlite_stat1 absent — the state during a cold run    546.1 s → 1,530 flows
  //   sqlite_stat1 present — the state after ANALYZE         0.9 s → 1,530 flows
  //
  // Same rows out, 600× the time, and 507 s of that 546 s was CPU (user+sys) — the
  // planner doing work, not IO or a lock wait. That is the whole of the
  // `taint(440793ms)` a 37-minute cold index reported: nothing in this pass is
  // slow, the plan was. Same defect class as the `_i13_src` index note above:
  // ANALYZE at the end of the pipeline means every derived phase plans against
  // statistics that do not yet describe what it joins.
  //
  // These four are the indexes the measured-good plan uses. Analyzing just them
  // costs 0.98 s on that index, measured in a fresh process (0.01 + 0.00 + 0.50 +
  // 0.47 s) against the 25.4-27.6 s the whole-database ANALYZE reports from the
  // same pipeline: the plan is bought for a fraction of a cost the run already
  // pays. They are looked up first so a database whose schema
  // predates one of them analyzes what it has instead of throwing: a missing index
  // must not fail the phase, it must only fail to help it. Best-effort for the same
  // reason — a statistics refresh that cannot run must not lose the flows.
  try {
    const wanted = ["brain_taint_source_idx", "brain_taint_sink_idx", "brain_rel_source_cross_idx", "brain_rel_target_idx"]
    const present = new Set(
      (
        rawDb
          .prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND name IN (${wanted.map(() => "?").join(", ")})`)
          .all(...wanted) as any[]
      ).map((r) => String(r.name)),
    )
    for (const idx of wanted) if (present.has(idx)) rawDb.exec(`ANALYZE ${idx}`)
  } catch (err: any) {
    log.warn("taint planner-statistics refresh failed", { error: err?.message })
  }

  const query = CROSS_SYMBOL_TAINT_QUERY

  try {
    const flows = rawDb.prepare(query).all(projectId, projectId) as any[]

    const updateFlow = rawDb.prepare(`
      UPDATE brain_taint_flow
      SET sink_symbol_id = ?, cross_language_boundaries = 1, flow_path = ?
      WHERE id = ? AND sink_symbol_id IS NULL
    `)

    const tx = rawDb.transaction((flows: any[]) => {
      for (const flow of flows) {
        // flow.path is a '|||'-delimited symbol-id list built in SQL; the
        // column is declared text({ mode: "json" }), so store a JSON array.
        const pathArr = String(flow.path ?? "").split("|||").filter(Boolean)
        updateFlow.run(flow.target_symbol_id, JSON.stringify(pathArr), flow.flow_source_id)
      }
    })

    tx(flows)
    log.debug("cross-symbol taints resolved", { count: flows.length, duration: Date.now() - now })
    return flows.length
  } catch (err) {
    log.warn("cross-symbol taint resolution failed", { error: err })
    return 0
  }
}

// ============================================================================
// MAIN ENTRY POINT
// ============================================================================

/**
 * How many stored relationships are NOT attached to a stored symbol:
 * `target_symbol_id IS NULL AND target_external IS NOT NULL`.
 *
 * The row is present and counted, but it is not an edge — every traversal reads
 * it as absent, so it under-reports, and the relationship count does not show it.
 *
 * This is the measurement `summary.derivedPass` is not. `derivedPass` says which
 * pass ran; nothing said whether the index ended up CONSISTENT, and the noop
 * path's own note claimed "untouched and still consistent" on the strength of
 * nothing. Measured, in the case a user meets it: cancel a 60-file index
 * mid-run (leaving 16 unresolved relationships), then `bb index --resume`, which
 * parses nothing so its pass is `skipped-unchanged` — and leaves all 16.
 * `bb index --post` resolves them.
 *
 * Best-effort: a failure to measure is logged and leaves the field absent, which
 * callers render as "not measured" rather than as a clean bill.
 */
/**
 * Relationships that SHOULD have been attached to an internal symbol but were
 * not — the real inconsistency, and the only kind `bb index --post` can fix.
 *
 * The previous query was `target_symbol_id IS NULL AND target_external IS NOT
 * NULL`, which counts EXTERNAL references — calls into third-party libraries —
 * as failures. On this repository that reported 28,139 "unresolved
 * relationships" and told the user to run `bb index --post` for them.
 *
 * Measured against the same index: 20,966 were `calls` with an external target
 * and 7,174 were imports, all with `target_external` set. Zero internal edges
 * had failed to resolve. Every one of those 28,139 rows is CORRECT — an
 * external symbol has no row in brain_symbol to point at, so a null
 * target_symbol_id is the accurate representation, not a defect.
 *
 * So the warning was not merely noisy, it was false: it named a remediation
 * that cannot help and implied a broken index on a healthy one. This now counts
 * only rows with no external fallback either — those really are unattached.
 */
async function measureUnresolvedRelationships(projectId: ProjectID): Promise<number | undefined> {
  try {
    const raw = await BrainDatabase.getRawInstance(projectId)
    // Unattached on BOTH ends and with no external identity on either side.
    // An external target/source is a legitimate, correctly-recorded edge.
    return Number(
      (raw
        .prepare(
          `SELECT COUNT(*) c FROM brain_relationship
           WHERE project_id = ?
             AND target_symbol_id IS NULL
             AND (target_external IS NULL OR target_external = '')
             AND (source_external IS NULL OR source_external = '')`,
        )
        .get(projectId) as any)?.c ?? 0,
    )
  } catch (e: any) {
    log.warn("could not measure unresolved relationships", { error: e?.message })
    return undefined
  }
}


/**
 * LANGUAGE FAMILY, as a SQL expression.
 *
 * `.tsx` has its OWN grammar id ("tsx") while `.ts` is "typescript", so comparing the raw
 * labels said "different language" for two TypeScript files. Measured on a fresh index of an
 * all-TypeScript project: one `calls` row from `src/app/dashboard/page.tsx` to
 * `src/lib/util.ts` was stored as CROSS-LANGUAGE, and because that flag is a stored column
 * every reader (bb_graph, bb_impact, bb_cross_language) reported it.
 *
 * Seven queries in this file decide "cross-language" by comparing language labels, and all
 * seven were wrong the same way. The fix is at the comparison, NOT the stored value: "tsx",
 * "ts" and "js" are real grammar ids used by the parsers, so rewriting them in brain_file
 * would break the engine to fix a predicate.
 */
const LANG_FAMILY_SF = `CASE lower(sf.language) WHEN 'tsx' THEN 'typescript' WHEN 'jsx' THEN 'javascript' WHEN 'mts' THEN 'typescript' WHEN 'cts' THEN 'typescript' WHEN 'mjs' THEN 'javascript' WHEN 'cjs' THEN 'javascript' ELSE lower(sf.language) END`
const LANG_FAMILY_TF = `CASE lower(tf.language) WHEN 'tsx' THEN 'typescript' WHEN 'jsx' THEN 'javascript' WHEN 'mts' THEN 'typescript' WHEN 'cts' THEN 'typescript' WHEN 'mjs' THEN 'javascript' WHEN 'cjs' THEN 'javascript' ELSE lower(tf.language) END`

/**
 * Write-side receiver binding (P1-3 completion): a Go selector call
 * (`w.Run()`, `h.W.Run()`) is left unresolved by name resolution when the
 * qualifier is a value receiver, so a genuine project call never became test
 * evidence. When the CALLING FILE itself declares the receiver's type (unique
 * var/param/composite-literal, unique struct-field chain), bind the call to the
 * project type's method. External/stdlib receivers are NOT bound — the
 * read-side validation then declares them `external-stdlib-leaf` rather than
 * this pass inventing an edge. Unknown evidence changes nothing.
 */
function bindGoReceiverCalls(rawDb: any, projectId: ProjectID): number {
  const rows = rawDb.prepare(`
    SELECT r.id AS relId, r.line_number AS line, r.metadata AS metadata,
           ts.file_id AS sourceFileId, f.relative_path AS sourceRel, f.path AS sourcePath, f.language AS language
      FROM brain_relationship r
      JOIN brain_symbol ts ON ts.id = r.source_symbol_id
      JOIN brain_file f ON f.id = ts.file_id
     WHERE r.project_id = ? AND r.relationship_type = 'calls' AND r.target_symbol_id IS NULL
       AND json_extract(r.metadata, '$.callExpression') LIKE '%.%'
  `).all(projectId) as Array<{ relId: string; line: number | null; metadata: string | null; sourceFileId: string; sourceRel: string; sourcePath: string; language: string | null }>
  if (rows.length === 0) return 0
  const textCache = new Map<string, string | null>()
  const importsCache = new Map<string, string[]>()
  const typeRowsCache = new Map<string, Array<{ id: string; fileId: string }>>()
  const relOfFileCache = new Map<string, string | null>()
  const pathOfRelCache = new Map<string, string | null>()
  const ownerCache = new Map<string, boolean>()
  const methodCache = new Map<string, Array<{ id: string; fileId: string }>>()

  const readSource = (rel: string): string | null => {
    if (textCache.has(rel)) return textCache.get(rel) ?? null
    let text: string | null = null
    try { text = readFileSync(relPathToAbs(rel), "utf8") } catch { text = null }
    textCache.set(rel, text)
    return text
  }
  const relPathToAbs = (rel: string): string => {
    if (pathOfRelCache.has(rel)) return pathOfRelCache.get(rel) ?? rel
    const row = rawDb.prepare("SELECT path FROM brain_file WHERE project_id = ? AND relative_path = ? LIMIT 1").get(projectId, rel) as { path: string } | undefined
    const abs = row?.path ?? rel
    pathOfRelCache.set(rel, abs)
    return abs
  }
  const importsOf = (rel: string): string[] => {
    const hit = importsCache.get(rel)
    if (hit) return hit
    const arr = (rawDb.prepare(
      "SELECT COALESCE(i.import_path,'') AS target FROM brain_import i JOIN brain_file f ON f.id = i.file_id " +
        "WHERE f.project_id = ? AND f.relative_path = ?",
    ).all(projectId, rel) as Array<{ target: string }>).map((r) => r.target).filter(Boolean)
    importsCache.set(rel, arr)
    return arr
  }
  const projectTypes = (name: string): Array<{ id: string; fileId: string }> => {
    const hit = typeRowsCache.get(name)
    if (hit) return hit
    const rows2 = rawDb.prepare(
      "SELECT id, file_id AS fileId FROM brain_symbol WHERE project_id = ? AND name = ? " +
        "AND symbol_type NOT IN ('function','method','module','property','variable','parameter','field') LIMIT 4",
    ).all(projectId, name) as Array<{ id: string; fileId: string }>
    typeRowsCache.set(name, rows2)
    return rows2
  }
  const relOfFile = (fileId: string): string | null => {
    if (relOfFileCache.has(fileId)) return relOfFileCache.get(fileId) ?? null
    const row = rawDb.prepare("SELECT relative_path AS rel FROM brain_file WHERE id = ?").get(fileId) as { rel: string } | undefined
    const rel = row?.rel ?? null
    relOfFileCache.set(fileId, rel)
    return rel
  }
  const ownerHasMethod = (typeId: string, method: string): boolean => {
    const key = `${typeId}|${method}`
    const hit = ownerCache.get(key)
    if (hit !== undefined) return hit
    const row = rawDb.prepare(
      "SELECT COUNT(*) c FROM brain_symbol WHERE project_id = ? AND name = ? AND symbol_type = 'method' AND owner_symbol_id = ?",
    ).get(projectId, method, typeId) as { c: number }
    const ok = Number(row?.c ?? 0) > 0
    ownerCache.set(key, ok)
    return ok
  }
  const methodRows = (typeId: string, method: string): Array<{ id: string; fileId: string }> => {
    const key = `${typeId}|${method}`
    const hit = methodCache.get(key)
    if (hit) return hit
    const arr = rawDb.prepare(
      "SELECT id, file_id AS fileId FROM brain_symbol WHERE project_id = ? AND name = ? AND symbol_type = 'method' AND owner_symbol_id = ? LIMIT 2",
    ).all(projectId, method, typeId) as Array<{ id: string; fileId: string }>
    methodCache.set(key, arr)
    return arr
  }
  const update = rawDb.prepare(`
    UPDATE brain_relationship
       SET target_symbol_id = ?,
           is_cross_file = ?,
           metadata = json_set(COALESCE(metadata, '{}'),
                               '$.receiverType', ?,
                               '$.bindingBasis', 'receiver-type',
                               '$.reasonCode', 'receiver_type_declared_in_calling_file')
     WHERE id = ? AND target_symbol_id IS NULL
  `)
  let bound = 0
  const run = rawDb.transaction((list: typeof rows) => {
    for (const row of list) {
      let meta: Record<string, unknown> | null = null
      try { meta = row.metadata ? (JSON.parse(row.metadata) as Record<string, unknown>) : null } catch { meta = null }
      const callExpression = String(meta?.callExpression ?? "")
      if (!callExpression.includes(".")) continue
      const targetMethod = callExpression.split(".").filter(Boolean).pop() ?? ""
      if (!targetMethod) continue
      const text = readSource(row.sourceRel)
      if (!text) continue
      const evidence = inferGoReceiverEvidence({
        text,
        language: row.language,
        imports: importsOf(row.sourceRel),
        callExpression,
        targetMethod,
        projectTypes,
        readSource,
        relativePathOfFile: relOfFile,
        ownerHasMethod,
      })
      if (!evidence || evidence.kind !== "project" || evidence.ownerHasMethod !== true || !evidence.typeId) continue
      const methods = methodRows(evidence.typeId, targetMethod)
      if (methods.length !== 1) continue
      const targetFileRel = relOfFile(methods[0].fileId)
      const crossFile = targetFileRel && targetFileRel !== row.sourceRel ? 1 : 0
      const res = update.run(methods[0].id, crossFile, evidence.typeName, row.relId)
      if (res.changes > 0) bound++
    }
  })
  run(rows)
  return bound
}

export async function indexProjectParallel(
  projectId: ProjectID,
  projectPath: string,
  options: {
    onProgress?: (stats: ParallelIndexingStats) => void
    files?: string[]
    // Glob patterns to skip during discovery (`bb index --exclude`, repeatable/comma-separated).
    // Non-destructive: a file excluded by an earlier-indexed pattern keeps its rows; a genuinely
    // MISSING file is still purged. Applied by discoverAndFilterFiles (and by the stale-file pass).
    excludePatterns?: string[]
    isIncremental?: boolean
    skipPostProcessing?: boolean // M19: defer heavy resolution/enrichment for bounded slice timing
    skipDiscovery?: boolean // @backbencher: skip discoverAndFilterFiles entirely
    // M21.R3: cooperative cancellation. When aborted, the run stops dispatching
    // new parse batches, drains in-flight work, writes live status phase
    // "cancelled", and returns stats normally (no throw) so the DB stays
    // consistent and `bb index --resume` can continue from what was stored.
    signal?: AbortSignal
    logger?: { log: (...args: any[]) => void; write: (s: string) => void }
    // M43.P1 (#656): pass a lock the CALLER already holds (reindexFilesParallel,
    // CLI --force) so this run shares that scope instead of re-acquiring. The
    // caller remains responsible for releasing it.
    lock?: IndexLockHandle
  } = {},
): Promise<ParallelIndexingStats> {
  const _log = options.logger ?? { log: (...args: any[]) => console.log(...args), write: (s: string) => process.stdout.write(s) }
  const signal = options.signal
  const stats: ParallelIndexingStats = {
    totalFiles: 0,
    processedFiles: 0,
    successFiles: 0,
    timeoutFiles: 0,
    errorFiles: 0,
    unchangedFiles: 0,
    skippedFiles: 0,
    symbolsExtracted: 0,
    relationshipsFound: 0,
    importsFound: 0,
    startTime: Date.now(),
    errors: [],
  }

  log.debug("starting parallel indexing", {
    projectId,
    projectPath,
    concurrency: ParallelIndexerConfig.concurrency,
    timeout: ParallelIndexerConfig.fileTimeoutMs,
    cpuCores: cpus().length,
  })

  Bus.publishSafe(BrainService.Event.IndexingStarted, { projectId })

  // M43.P1 (#656): single-flight per project — a second PROCESS is refused
  // with the holder named; same-process callers serialize on the module queue.
  const externalLock = options.lock ?? null
  const lock = externalLock ?? await acquireIndexLock(projectId, { kind: "index" })

  const phases: IndexPhaseTimings = {
    discoveryMs: 0,
    workerStartupMs: 0,
    parseMs: 0,
    dbFlushMs: 0,
    finalAccountingMs: 0,
    mode: "worker-pool",
    workerCount: 0,
    parsedFiles: 0,
    workerBatchSize: ParallelIndexerConfig.workerBatchSize,
    dbBatchSize: ParallelIndexerConfig.dbBatchSize,
    retries: 0,
    // Set here, not only where the pool reports them (parallel-indexer.ts:5195).
    // The interface calls both REQUIRED, and that promise was being broken on a
    // real path: the no-op branch assigns `stats.phases = phases` and returns at
    // :5007, which is BEFORE the pool's unconditional assignments at :5195 — so a
    // run that found nothing to index returned `undefined` for both counters.
    //
    // Measured consequence: `script/m21/verify-w1-worker-lifecycle.ts:111-112`
    // asserts `d.phases?.workerStartupFailures === 0` — strict equality, not
    // `?? 0` — so `undefined` fails a check that is asking "were there any?".
    // Zero is the true answer for a no-op run: no worker was started, so none
    // failed and none was poisoned. Overwritten with the real values on the main
    // path; this makes the early return honest rather than merely convenient.
    workerStartupFailures: 0,
    poisonFiles: 0,
    noop: false,
  }

  try {
    // PERSIST THE TSCONFIG PATH ALIASES ON EVERY RUN, before anything reads them.
    //
    // They were written only inside storeResults, which runs when files are actually
    // (re)parsed. So upgrading 0.1.9 -> 0.2.0 and running `bb index` on an UNCHANGED project
    // skipped every file, storeResults never ran, and `path_aliases` was never written — the
    // alias fix silently did nothing on the exact project a user upgrades. Measured on a
    // 0.1.9-built index: after upgrade + reindex the alias still read
    // `{'path': '@/lib/util', 'external': True, 'resolution': 'unresolved'}`.
    //
    // Writing it here means any run, including a no-op, leaves the resolver the facts it
    // needs. A project with no tsconfig writes nothing and nothing changes.
    try {
      const aliasesForRun = loadProjectPathAliases(projectPath)
      if (aliasesForRun.length > 0) {
        const metaDb = await BrainDatabase.getRawInstance(projectId)
        metaDb
          .prepare(
            "INSERT INTO brain_project_meta (project_id, key, value, time_updated) VALUES (?, ?, ?, ?) " +
              "ON CONFLICT(project_id, key) DO UPDATE SET value = excluded.value, time_updated = excluded.time_updated",
          )
          .run(projectId, "path_aliases", JSON.stringify(aliasesForRun), Date.now())
      }
    } catch (e: any) {
      // Never fail an index run over an optional resolution hint; the unresolved-specifier
      // count still declares the consequence.
      log.debug("could not persist tsconfig path aliases", { error: e?.message })
    }

    const discoveryStart = Date.now()
    const files = options.skipDiscovery && options.files
      ? options.files.filter(f => !shouldSkipCli(f) && hasValidExtension(f))
      : await discoverAndFilterFiles(projectId, projectPath, stats, options.files, options.excludePatterns)
    // THE FULL-WALK SIGNAL, read off the existing call graph rather than invented: when the caller
    // hands no explicit `files` list and does not ask for an incremental run, `discoverAndFilterFiles`
    // walked the project's admitted set — a full walk. An explicit list (`service.ts` passes
    // `[targetPath]` with `isIncremental: true`) or an incremental run is a fragment, and a fragment
    // must never mark an index complete.
    const indexScope = { complete: options.files === undefined && options.isIncremental !== true }
    phases.discoveryMs = Date.now() - discoveryStart

    // M40.A2: on incremental runs, capture cross-file edges INTO the files
    // about to re-parse — storeResults deletes them, the bounded pass restores
    // them. Snapshot time folds into discoveryMs (same pre-parse window) so
    // M21.I1 phase reconciliation stays exact.
    const m40Bounded = options.isIncremental && !options.skipPostProcessing
    let inEdgeSnapshot: InEdgeSnapshotRow[] = []
    if (m40Bounded && files.length > 0) {
      const snapStart = Date.now()
      const touchedFileIds = files.map((f) => `${projectId}:${path.relative(projectPath, f)}`)
      inEdgeSnapshot = await snapshotInEdges(projectId, touchedFileIds)
      if (inEdgeSnapshot.length > 0) log.debug("m40 bounded: captured in-edges", { count: inEdgeSnapshot.length })
      phases.discoveryMs += Date.now() - snapStart
    }

    // const files = await discoverAndFilterFiles(projectId, projectPath, stats, options.files)
    stats.totalFiles = files.length + stats.skippedFiles + stats.unchangedFiles
    phases.parsedFiles = files.length

    // Publish the discovered corpus BEFORE the worker probe. The renderer prints
    // the size expectation ("large project — grab a coffee") off this first
    // update; without it, a slow worker startup on a cold machine is minutes of
    // silence between "loaded .bbignore rules" and the first parsed file.
    if (options.onProgress && files.length > 0) {
      try {
        options.onProgress({
          ...stats,
          totalFiles: stats.totalFiles,
          currentFile: "",
          progress: 0,
          filesPerSecond: 0,
          elapsedSeconds: Date.now() - stats.startTime,
          phase: "worker-pool",
        })
      } catch {}
    }

    if (files.length === 0) {
      log.warn("no files to index (all skipped or none found)")
      phases.noop = true
      stats.phases = phases

      // Get global stats so they aren't 0
      const dbStats = await getIndexingStats(projectId)
      stats.symbolsExtracted = dbStats.symbols
      stats.relationshipsFound = dbStats.relationships
      stats.endTime = Date.now()
      stats.processedFiles = stats.skippedFiles + stats.unchangedFiles
      phases.finalAccountingMs = Date.now() - discoveryStart - phases.discoveryMs
      phases.totalWallMs = Date.now() - stats.startTime

      // M22.V5: even the noop path must carry an honest summary so callers
      // always have a complete bucket breakdown regardless of run type.
      stats.summary = {
        totalCandidates: stats.totalFiles,
        newlyParsed: 0,
        unchanged: stats.unchangedFiles,
        skipped: 0,
        symbolLoss: 0,
        errors: 0,
        timeouts: 0,
        cancelled: 0,
        derivedPass: "skipped-unchanged",
        // Measured here too, because this is the path `--resume` takes and it is
        // the one that can carry a previous run's unfinished work. Measured 16 on
        // a cancel-then-resume, and 0 after `bb index --post`.
        unresolvedRelationships: await measureUnresolvedRelationships(projectId),
        // Embedding state is reported on EVERY summary, including this no-op
        // path: an index that already holds a MIX of models still does after a
        // run that parses nothing, and that is exactly the condition a user
        // needs told about.
        embedModels: await surveyEmbeddingModels(projectId),
        // The full census, not just the model list: a corrupt vector is invisible
        // to every other number because vector_dimension is self-describing.
        embeddingIntegrity: await surveyEmbeddingIntegrity(projectId),
        // Nothing was parsed, so there was no parse mode to choose. Declared
        // rather than left undefined so "no parse ran" is a value and not a gap.
        parseMode: "worker-pool",
      }

      // Report here too, not only on the derived-pass path. A no-op incremental
      // run is exactly the case where an index already holds defects and the
      // user is told nothing happened — so the defects must still be surfaced.
      // Sourced from the summary rather than duplicated: one computation, two
      // renderings, so the logger and the CLI cannot disagree.
      reportEmbeddingIntegrity(_log, stats.summary.embeddingIntegrity)

      // M40.A2: an incremental noop run can still observe DELETIONS —
      // discovery only walks files present on disk, so a removed file leaves
      // ghost rows unless purged. Bounded by the brain_file row count.
      // A deletion detected during DISCOVERY (`stats.purgedDeletedFiles`) is the same event
      // as one found by the purge below, and it must trigger the same re-resolution. This is
      // the path a delete actually takes: discovery removes the stale row before the parse
      // loop, so by the time the purge runs there is nothing left for it to find — which is
      // why the fix keyed only on the purge's own count never fired on the reproduced case.
      const deletedDuringDiscovery = stats.purgedDeletedFiles ?? 0
      if (options.isIncremental && deletedDuringDiscovery > 0) {
        _log.log(`  bounded: ${deletedDuringDiscovery} file(s) deleted since the last index — re-resolving the graph`)
        try {
          // K10: the SURVIVING FILES THAT OWNED the captured in-edges must be named as
          // touched, or the bounded pass has no scope to re-resolve them in.
          //
          // The bounded pass derives its resolution scope from `touchedFiles` (touched
          // symbols -> their edges -> their targets). Passing `[]` — which the first version
          // of this fix did — meant the snapshot was restored into a scope that excluded
          // every row in it: measured output was "repaired 0 in-edge(s), resolved 0 stored
          // edge(s)" while 3 in-edges sat unresolved. The owners of the broken edges are the
          // files whose edges pointed at the deleted symbols, so they are the touched set.
          const survivingOwners = new Set<string>()
          const ownerDb = await BrainDatabase.getRawInstance(projectId)
          for (const row of stats.purgedInEdgeSnapshot ?? []) {
            try {
              const sym = ownerDb
                .prepare(`SELECT file_id FROM brain_symbol WHERE id = ? LIMIT 1`)
                .get(row.source_symbol_id) as any
              const fileId: string | undefined = sym?.file_id
              if (!fileId) continue
              // `file_id` is `<projectId>:<relativePath>`; the bounded pass wants absolute paths.
              const rel = fileId.slice(String(projectId).length + 1)
              survivingOwners.add(path.resolve(projectPath, rel))
            } catch {
              /* a row whose owner cannot be read is left to the name pass */
            }
          }
          const bounded = await runBoundedPostProcessing(projectId, {
            projectPath,
            touchedFiles: [...survivingOwners],
            // The captured in-edges: restores pointers the purge NULLed, and re-resolves by
            // `target_name` where the captured target no longer exists.
            snapshot: stats.purgedInEdgeSnapshot ?? [],
            logger: _log,
          })
          stats.m40Bounded = {
            repairedInEdges: bounded.repairedInEdges,
            purgedDeletedFiles: deletedDuringDiscovery,
            touchedSymbols: 0,
            resolvedStoredEdges: bounded.resolvedStoredEdges,
          }
          stats.summary.derivedPass = bounded.phases.some((p) => p.outcome === "failed") ? "partial" : "bounded"
          _log.log(
            `  bounded: re-resolved after delete — repaired ${bounded.repairedInEdges} in-edge(s), ` +
              `resolved ${bounded.resolvedStoredEdges} stored edge(s)`,
          )
        } catch (e: any) {
          stats.summary.derivedPass = "partial"
          log.warn("noop-run delete re-resolution failed", { error: e?.message })
        }
      }
      if (options.isIncremental) {
        try {
          const purged = await purgeDeletedFiles(projectId, projectPath)
          if (purged > 0) {
            // ── K10: A PURGE CHANGES THE GRAPH, SO IT MUST RE-RESOLVE ──────────
            //
            // Deleting a file removes its symbols, and the FK `ON DELETE SET NULL` turns
            // every inbound edge that pointed at them into a NULL target. It also SHRINKS
            // THE CANDIDATE SET the resolver ranks against, so even edges that never named
            // the deleted file can resolve differently afterwards. Both are changes to the
            // resolution input, and neither requires parsing a single file.
            //
            // This branch used to purge and then stop, because the derived-pass gate is
            // keyed on "did anything get PARSED" — and a delete parses nothing. Measured on
            // the reviewer's fixture: full index binds `a.ts`'s `helper(41)` to
            // `util.ts:helper`; after `rm b.ts` + `--changed` the purge runs and the edge is
            // left NULL forever; a FRESH index of the identical remaining source binds it
            // correctly. Two permanent DB states for one source tree, which is the defect.
            //
            // The fix is to treat a non-zero purge as the derived-phase trigger it is. The
            // bounded pass already knows how to repair exactly this (it snapshots in-edges
            // before the delete and re-points them after), so it is what runs here rather
            // than a new mechanism.
            stats.m40Bounded = { repairedInEdges: 0, purgedDeletedFiles: purged, touchedSymbols: 0 }
            stats.summary.derivedPass = "deferred"
            _log.log(`  bounded: purged ${purged} deleted file(s) from the index`)
            try {
              // An EMPTY snapshot is correct here, not a shortcut: the snapshot exists to
              // RESTORE pointers captured before a re-parse replaced them, and this run
              // parsed nothing — the purge already dropped the rows it dropped. What is
              // left for the bounded pass is the re-resolution of surviving rows against
              // the now-smaller candidate set, which is exactly what it does without one.
              const bounded = await runBoundedPostProcessing(projectId, {
                projectPath,
                touchedFiles: [],
                snapshot: [],
                logger: _log,
              })
              stats.m40Bounded.repairedInEdges = bounded.repairedInEdges
              stats.m40Bounded.resolvedStoredEdges = bounded.resolvedStoredEdges
              stats.summary.derivedPass = bounded.phases.some((p) => p.outcome === "failed") ? "partial" : "bounded"
              _log.log(
                `  bounded: re-resolved after purge — repaired ${bounded.repairedInEdges} in-edge(s), ` +
                  `resolved ${bounded.resolvedStoredEdges} stored edge(s)`,
              )
            } catch (e: any) {
              // A failed repair must not leave the run claiming a clean derived state.
              stats.summary.derivedPass = "partial"
              log.warn("noop-run purge re-resolution failed", { error: e?.message })
            }
          }
        } catch (e: any) {
          log.warn("noop-run deleted-purge failed", { error: e?.message })
        }
      }

      // M21.R3: if this noop run was a resume that finished a cancelled
      // checkpoint (everything already stored), finalize the live status to
      // "complete" so the stale "cancelled" phase doesn't linger forever.
      const { readLiveStatus } = await import("./index-status")
      if (readLiveStatus(projectId)?.phase === "cancelled") {
        writeLiveStatus(projectId, {
          projectId,
          phase: "complete",
          processedFiles: stats.processedFiles,
          totalFiles: stats.totalFiles,
          startedAt: stats.startTime,
          updatedAt: Date.now(),
        })
      }

      const coveredNoop = await countCoveredFiles(projectId)
      // R6, the second half: a no-op run parses nothing and runs no derived phase, so
      // it cannot PROVE the derived half is complete. It used to write `complete`
      // unconditionally — which means a store left "partial" by a run that died in the
      // derived phases was silently promoted to "complete" by the next `--changed` run
      // that found no changed files. The claim has to come from evidence, not from the
      // absence of work: a no-op run preserves a partial status and only certifies
      // complete when the stored status already says complete.
      let priorStatus = ""
      try {
        const statusDb = await BrainDatabase.getRawInstance(projectId)
        const row = statusDb
          .prepare(`SELECT status FROM brain_index_status WHERE project_id = ?`)
          .get(projectId) as any
        priorStatus = String(row?.status ?? "")
      } catch {
        priorStatus = ""
      }
      const noopStatus = priorStatus === "complete" ? "complete" : "partial"
      await BrainDatabase.updateIndexStatus(projectId, {
        lastIndexed: Date.now(),
        // Both counters answer "does the index cover the corpus", never "what did this run touch":
        // a no-op run covers every file the index already holds.
        filesIndexed: Math.max(stats.totalFiles, coveredNoop),
        filesParsed: coveredNoop,
        symbolsIndexed: stats.symbolsExtracted,
        relationshipsIndexed: stats.relationshipsFound,
        status: noopStatus,
        errors: [],
        codebaseFingerprintProjectPath: projectPath,
        performanceStats: {
          schemaVersion: 1,
          runs: [
            {
              generatedAt: Date.now(),
              mode: "worker-pool",
              noop: true,
              phases: { discoveryMs: phases.discoveryMs, workerStartupMs: 0, parseMs: 0, dbFlushMs: 0, finalAccountingMs: phases.finalAccountingMs, totalWallMs: phases.totalWallMs, workerStartupFailures: 0, poisonFiles: 0 },
              counts: { totalFiles: stats.totalFiles, processedFiles: stats.skippedFiles + stats.unchangedFiles, successFiles: 0, timeoutFiles: 0, errorFiles: 0, skippedFiles: stats.skippedFiles, unchangedFiles: stats.unchangedFiles, workerCount: 0, parsedFiles: 0, retries: 0 },
            },
          ],
        },
      })

      Bus.publishSafe(BrainService.Event.IndexingCompleted, {
        projectId,
        stats: {
          files: stats.totalFiles,
          symbols: stats.symbolsExtracted,
          relationships: stats.relationshipsFound,
          errors: stats.errors.length,
          duration: stats.endTime - stats.startTime,
          filesPerSecond: 0,
          skippedFiles: stats.skippedFiles,
          unchangedFiles: stats.unchangedFiles,
        },
      })

      return stats
    }

    let lastProgressUpdate = 0

    // Try worker pool first (real process isolation with fork + 45s timeouts)
    // Falls back to in-process only if fork() is unavailable
    let processFn = processWithWorkerPool
    // Test if fork works by spawning the binary with BB_POOL_WORKER=1.
    // Announce it: worker startup loads the parser engine, and on a cold machine
    // that is the longest silent stretch of the run.
    _log.log(`[brain] preparing the parallel worker pool (${files.length} files)…`)
    const workerStartupStart = Date.now()
    try {
      const { fork } = await import("child_process")
      // Use the diagnosing resolver (pool-diagnostics.ts) rather than the raw
      // one: it returns a discriminated union, so "no tsx" / "compiled entry
      // missing" / "disabled by env" are each named with a fix instead of all
      // collapsing into one indistinguishable pool failure.
      const resolution = resolvePoolWorkerForkSafe()
      if (!resolution.ok) {
        throw new Error(poolFailureLine(resolution))
      }
      const { workerPath: testWorkerPath, workerArgs: testWorkerArgs } = resolution
      const testWorker = fork(testWorkerPath, testWorkerArgs, {
        env: { ...process.env, BB_POOL_WORKER: "1" },
        stdio: ["ignore", "pipe", "pipe", "ipc"],
      })
      await new Promise<void>((resolve, reject) => {
        // Ctrl+C during startup must stop the probe, not wait out its timeout.
        const onAbort = () => {
          clearTimeout(timeout)
          try { testWorker.kill() } catch {}
          reject(new Error("index cancelled during worker startup"))
        }
        if (signal) signal.addEventListener("abort", onAbort, { once: true })
        // Was hardcoded 60s while the pool's own startup watchdog used
        // BB_WORKER_STARTUP_TIMEOUT_MS (default 30s) — so a slow machine could
        // fail the real pool at 30s and then wait another 60s for a probe that
        // was never going to pass. One knob, one value, both paths.
        const startupMs = poolStartupTimeoutMs()
        const timeout = setTimeout(() => {
          testWorker.kill()
          reject(new Error(`worker fork test timed out after ${Math.round(startupMs / 1000)}s`))
        }, startupMs)
        testWorker.on("message", (msg: any) => {
          if (msg?.type === "ready") {
            clearTimeout(timeout)
            signal?.removeEventListener("abort", onAbort)
            testWorker.kill()
            resolve()
          }
        })
        testWorker.on("error", (err: Error) => {
          clearTimeout(timeout)
          reject(err)
        })
        testWorker.on("exit", (code: number | null) => {
          if (code !== null && code !== 0) {
            clearTimeout(timeout)
            reject(new Error(`worker exited with code ${code}`))
          }
        })
        // Send warmup so the worker initializes and responds with "ready"
        testWorker.send({ type: "warmup", workerId: 0 })
      })
      _log.log(`[brain] ✓ worker pool available — using ${ParallelIndexerConfig.concurrency} workers with 45s timeouts`)
      log.info("worker pool fork test passed — using parallel workers")
    } catch (e: any) {
      if (signal?.aborted) throw new Error("index cancelled during worker startup")
      _log.log(`[brain] ⚠ worker pool unavailable — falling back to serial in-process indexing`)
      // Name the cause, not just the fact. Users reported "workers don't start"
      // with nothing actionable; the underlying reason (usually a missing tsx)
      // was previously swallowed into a generic message.
      _log.log(`[brain]   reason: ${e?.message}`)
      _log.log(`[brain]   this run is correct but serial, so it will be slower`)
      log.warn("worker pool fork unavailable, falling back to in-process", { error: e?.message })
      processFn = processInProcess
    }
    phases.workerStartupMs = Date.now() - workerStartupStart
    phases.mode = processFn === processInProcess ? "in-process" : "worker-pool"
    // Carried onto the summary as well, because the summary is what callers and
    // the CLI read and `phases` is what nobody reads. On the main path the
    // summary is built later from `phases.mode`; this covers a path that already
    // has one.
    if (stats.summary) stats.summary.parseMode = phases.mode

    const parseStart = Date.now()
    const poolTelemetry = { dbFlushMs: 0, retries: 0, workerCount: 0, workerStartupFailures: 0, poisonFiles: 0 }
    const results = await processFn(
      projectId,
      projectPath,
      files,
      (processed, total, file) => {
        stats.processedFiles = processed + stats.skippedFiles + stats.unchangedFiles

      const now = Date.now()
      if (now - lastProgressUpdate > ParallelIndexerConfig.progressUpdateMs || processed === total) {
        lastProgressUpdate = now
        const elapsed = (now - stats.startTime) / 1000
        const fps = processed / elapsed

        Bus.publishSafe(BrainService.Event.IndexingProgress, {
          projectId,
          progress: (stats.processedFiles / stats.totalFiles) * 98,
          message: `${path.basename(file)} (${stats.processedFiles}/${stats.totalFiles})`,
          stats: {
            filesProcessed: stats.processedFiles,
            symbolsExtracted: stats.symbolsExtracted, // will be 0 during indexing
            relationshipsFound: stats.relationshipsFound,
            filesPerSecond: fps,
            skippedFiles: stats.skippedFiles,
          },
        })

        if (options.onProgress) {
          // M22.V1: enrich the public progress payload with the live fields the
          // CLI renders (files/s, current file, overall %, elapsed) so callers
          // can draw a live progress line without recomputing them. These are
          // additive and do not change the internal Bus contract consumed by
          // BrainService.
          options.onProgress({
            ...stats,
            currentFile: path.basename(file),
            progress: (stats.processedFiles / stats.totalFiles) * 98,
            filesPerSecond: fps,
            elapsedSeconds: now - stats.startTime, // ms; /1000 for seconds
            phase: processFn === processInProcess ? "in-process" : "worker-pool",
          })
        }
        // M22.V2: persist a live cross-process status sample so `bb status` in
        // another shell shows this run's progress/totals while it is in flight.
        writeLiveStatus(projectId, {
          projectId,
          phase: "indexing",
          processedFiles: stats.processedFiles,
          totalFiles: stats.totalFiles,
          filesPerSecond: fps,
          currentFile: path.basename(file),
          startedAt: stats.startTime,
          updatedAt: now,
        })
      }
    },
      poolTelemetry,
      signal,
      // The same scope the index build reads: a capped/strided/incremental run passes false.
      indexScope,
    )
    if (signal?.aborted) stats.cancelled = true

    // PERL-MR15. Populate the cross-file override companion from the symbols this
    // run already holds, then re-analyze the files whose `overrides` edges depend
    // on a base declared in ANOTHER file.
    //
    // It has to run HERE, between the parse and the store: `FileResult.symbols`
    // is the project's method-name space and it is only in memory inside this
    // function. Running it later would mean a second parse of every file to
    // rebuild an index this run already computed.
    //
    // 75.6% of perl's `overrides` edges are false -- measured over 5,774 corpus
    // files, the base is in the project and does not declare the method. The
    // differential cannot see that class of defect, so nothing else in the run
    // will ever correct it.
    //
    // Failures are swallowed on purpose: a re-analysis that throws leaves the
    // first run's result in place, which is the pre-MR15 behaviour. A companion
    // that cannot be built must never turn a completed index into a failed one.
    {
      const { populateOverrideCompanion } = await import("./override-companion-pass")
      const poolWorker = (await import("./pool-worker")) as any
      const reparse = poolWorker.parseFile
      if (reparse) {
        // Both lanes that CONSUME the companion. Perl has read it since MR14;
        // python's resolver existed and read a channel nothing populated, so it
        // ran with no companion and every cross-file base stayed a first-parent
        // guess. The pass is already language-parameterised end to end (it scopes
        // its symbols and its affected files by `r.language === language`), so
        // running it twice is not a second design — it is the same pass under the
        // other lane's name. Sequential on purpose: each builds its companion from
        // the same `results` and re-parses its own subset, and interleaving two
        // re-parse waves over one results array is a race nobody needs.
        // JAVASCRIPT ADDED 2026-10-12. The third lane, and python's gap exactly: the analyzer emits
        // `first-parent-guess` at 0.5 ONLY when `context.overrideCompanion` is absent
        // (`real-javascript-analyzer.ts:1606`), while `:1585` already asks the right question —
        // "does the base declare this member?" — of the map this pass builds. Measured over the
        // whole JS population (13,162 files, 0 degraded, 0 threw): 6,268 of 6,820 `overrides` edges
        // are guesses; with the companion, 571 are confirmed at 0.95, **1,163 false ones are never
        // emitted at all**, and 4,534 whose base is outside the project keep guessing — a boundary
        // that is real, so this reaches 1,734 rows and not 6,268. TYPESCRIPT IS DELIBERATELY NOT
        // ADDED: `real-typescript-analyzer.ts` has zero `overrideCompanion` references, so the token
        // would be a no-op that looks like a fix.
        // `cpp` ADDED 2026-10-17 BECAUSE IT PASSES THE SAME TEST THE TYPESCRIPT EXCLUSION STATES:
        // `real-cpp-analyzer.ts` DOES read `context.overrideCompanion`, and its cross-file-override fixture
        // already passes — what was missing was the wiring that populates the companion for its language.
        // Measured by cpp's lane: every one of its 1,875 `overrides` edges was unresolved because the target
        // was `Base.method`, a spelling no cpp symbol answers to; restoring the leaf+owner spelling moved
        // them from unresolved to ambiguous but left the intended base machine-readable in
        // `metadata.overriddenOwner` for exactly this companion to bind. One word, and the acceptance is
        // that arbitraryTwin does not rise.
        for (const companionLang of ["perl", "python", "javascript", "ruby", "cpp"] as const) {
          const passStats = await populateOverrideCompanion({
            projectPath,
            results,
            language: companionLang,
            reparse: (f, p, ctx) => reparse(f, p, ctx),
            // ── THE ID-CARRYING JOIN (r-lane, 2026-10-12) ────────────────────────────────────────
            // The store's primary key is `${projectId}:rel:${sourceId}:${targetName}:${relType}:${relLine}`,
            // and `sourceId` is the SOURCE SYMBOL's id, found by scanning the file's storeable spans. The
            // pass cannot compute either without these four, and they are the STORE'S OWN functions and
            // rules rather than copies: ONE IMPLEMENTATION, TWO CALLERS. A second computation of the same
            // resolution would be free to disagree with the store's, which is the whole reason the tuple
            // key that preceded this one is being replaced.
            //
            // IT IS INERT UNTIL THE WRITE-BACK READS `confirmedIds`: the write-back below still keys on
            // `confirmedKeys`, so these four populate an id list nothing consumes yet. A reader who sees
            // `confirmedIds` in the stats could reasonably assume the id path was live; it is NOT, until
            // the write-back changes, and this comment says so.
            projectId: String(projectId),
            fileIdOf: (fp: string) => `${projectId}:${path.relative(projectPath, fp)}`,
            buildSpans: buildStoreableSpans,
            enclosingSpanId,
            makeStoreableName,
          })
          if (passStats.owners > 0) {
            log.info(
              `override companion (${companionLang}): ${passStats.owners} owners, ` +
                `${passStats.refiles} file(s) re-analyzed, ${passStats.reapplied} reapplied, ` +
                `${passStats.confirmed} confirmed, ${passStats.stillGuess} still a guess, ` +
                `${passStats.failed} failed, ` +
                // THE WIRING MADE VISIBLE (r-lane). Without these two numbers the id path could be
                // POPULATED AND CONSUMED BY NOTHING and no log would say so — the exact defect this
                // programme spent the evening finding in the companion tier itself. A run whose
                // `ids` is 0 while `confirmed` is not has a wiring fault, and this line reports it.
                `${passStats.confirmedIds.length} id(s) computed, ${passStats.confirmedIdsMissed} without one, ` +
                `${passStats.confirmedIdsDuplicates} collapsed onto an id another row already claimed, ` +
                `${passStats.confirmedNewInReparse} new in the re-parse, ` +
                `${passStats.stillGuessIds?.length ?? 0} unconfirmed id(s)`,
            )
          }
          // ── THE WRITE-BACK (r-lane, 2026-10-12) ────────────────────────────────────────────────
          //
          // WHY THIS EXISTS, MEASURED RATHER THAN READ: the pass re-analyzes into an IN-MEMORY array and
          // its confirmations were DISCARDED. On python the pass reported `1301 confirmed` and the store's
          // `overrides` confidence census was `0.5=2204 0.95=507` BEFORE the pass and IDENTICAL AFTER it —
          // not by 1301, not by one. On ruby, `53 confirmed` against `0.5=732 0.95=3`, unchanged across a
          // two-arm A/B. So the companion tier — "read by fifteen lanes and populated by nobody in
          // production" — was never persisted, in any lane, in any round.
          //
          // WHY HERE AND NOT EARLIER: the pass needs the COMPLETE symbol table, but `processInProcess`
          // STREAMS batches to `storeResults` DURING parsing (`:1313`). Moving the pass before the store
          // would mean holding every batch in memory until parsing ends — a change to the streaming
          // design, not a move. So the pass stays and the store is updated after it.
          //
          // WHY A TARGETED UPDATE AND NOT A RE-STORE, which is the whole design: a re-store REPLACES a
          // batch's rows with a newly parsed set, and any row the re-parse did not reproduce disappears
          // silently. THIS IS THE FIRST CHANGE IN THIS PROGRAMME THAT CAN DELETE STORED DATA, so the merge
          // shape is chosen to make that impossible BY CONSTRUCTION rather than to pass a test:
          //
          //   A ROW THE PASS COULD NOT CONFIRM IS NEVER NAMED BY THE WRITE-BACK. It keeps its stored
          //   confidence, its reasonCode and its target_symbol_id, because only `UPDATE … WHERE id = ?`
          //   statements are built, and only from the CONFIRMED set. An unconfirmed row is not merely
          //   preserved — it is never the subject of a statement that could change or remove it.
          //
          // The identity comes from the pass itself (`confirmedKeys`), NOT from re-matching here: a second
          // computation of the same predicate is a second answer.
          // ── THE WRITE-BACK, KEYED ON THE PRIMARY KEY (r-lane, 2026-10-12) ─────────────────────
          //
          // WHY THIS EXISTS, MEASURED RATHER THAN READ: the pass re-analyzes into an IN-MEMORY array and
          // its confirmations were DISCARDED. On python the pass reported `1301 confirmed` and the store's
          // `overrides` confidence census was `0.5=2204 0.95=507` BEFORE the pass and IDENTICAL AFTER it —
          // not by 1301, not by one. On ruby, `53 confirmed` against `0.5=732 0.95=3`, unchanged across a
          // two-arm A/B. So the companion tier — "read by fifteen lanes and populated by nobody in
          // production" — was never persisted, in any lane, in any round.
          //
          // THE TUPLE KEY IS REMOVED, AND THAT IS A DISPOSITION RATHER THAN A TIDY-UP. The first landing
          // keyed on `(project_id, relationship_type, target_external, line_number)` and MOVED 826 ROWS;
          // its key matched 2,100 store rows for 1,301 keys — 1.61 per key, 292 multi-matching — and it
          // OMITTED `sourceId`, the component that distinguishes one source's override from another's at
          // the same target and line. Clause 4's second form then found 93 rows reachable by an
          // UNCONFIRMED key sitting at 0.95 and could not say whether that was harm. Keeping it for an
          // A/B would compare a key against a defect; REMOVING IT REVERTS 826 MOVEMENTS OF UNKNOWN
          // CORRECTNESS, which is the stronger reason — it is the only disposition that does not leave
          // possibly-wrong rows in the store under a superseded commit.
          //
          // THE ID CANNOT COLLIDE: `brain_relationship.id` is TEXT PRIMARY KEY with no secondary unique
          // constraint, and the pass computes it from its own re-parse using THE STORE'S OWN functions
          // (`buildSpans`, `enclosingSpanId`) and THE STORE'S OWN factory (`makeStoreableName`) — one
          // implementation, two callers. A row no confirmation names is never the subject of a statement,
          // so clause 4 is a STRUCTURAL PROPERTY here rather than a test.
          //
          // AND THE MISS COUNTER IS PART OF THE FIX, NOT AN EXTRA: `changes()` is summed and compared
          // against the ids attempted, because Reading A's failure mode is an UPDATE THAT MATCHES NOTHING
          // and a silent failure is the one thing this design must not have.
          if (passStats.confirmedIds?.length) {
            try {
              const wbDb: any = await BrainDatabase.getRawInstance(projectId)
              const upd = wbDb.prepare("UPDATE brain_relationship SET confidence = ? WHERE id = ?")
              const attempted = passStats.confirmedIds.length
              let matched = 0
              let zeroRow = 0
              const apply = wbDb.transaction((rows: Array<{ id: string; confidence: number }>) => {
                for (const r of rows) {
                  const n = upd.run(r.confidence, r.id).changes
                  matched += n
                  if (n === 0) {
                    zeroRow++
                    // ── THE ATTRIBUTION OF A MISS (r-lane) ──────────────────────────────────────────
                    // A zero-row UPDATE is either (i) an edge the store NEVER HAD — which the merge shape
                    // makes correct and which the design cannot fix, because the shape that can insert is
                    // the re-store shape that can delete — or (ii) a row that EXISTS UNDER A DIFFERENT ID,
                    // which would be a defect in the id construction and would poison every other id this
                    // run computed. The id's own format carries the fields, so the lookup needs nothing
                    // extra and CANNOT be steered by what it finds.
                    try {
                      const tail = String(r.id).split(":rel:")[1] ?? ""
                      const bits = tail.split(":")
                      // READ FROM THE RIGHT, because sourceId is `${fileId}:${name}:${line}` and
                      // fileId is `${projectId}:${relativePath}` — SO sourceId OCCUPIES FOUR
                      // COLON-SEGMENTS. The first version of this probe sliced from the left and
                      // searched the store for a target containing the TAIL OF THE SOURCE ID, which
                      // returned NO_ROW for reasons that had nothing to do with the question.
                      const relLine = bits[bits.length - 1] ?? "?"
                      const relType = bits[bits.length - 2] ?? "overrides"
                      const target = bits[bits.length - 3] ?? ""
                      const hit = wbDb
                        .prepare(
                          "SELECT id FROM brain_relationship WHERE project_id = ? AND relationship_type = ? " +
                            "AND target_external = ? AND line_number IS ?",
                        )
                        .all(String(projectId), relType, target, relLine === "?" ? null : Number(relLine)) as any[]
                      process.stderr.write(
                        `[SEVEN] ${hit.length === 0 ? "NO_ROW" : "DIFFERENT_ID"} storeRows=${hit.length} ` +
                          `target=${target} line=${relLine} diffId=${hit[0]?.id ?? "-"} attemptedId=${r.id}\n`,
                      )
                    } catch (e: any) {
                      process.stderr.write(`[SEVEN] lookup failed ${e?.message ?? e}\n`)
                    }
                  }
                }
                return { matched, zeroRow }
              })
              const res = apply(passStats.confirmedIds)
              log.info(
                `override companion (${companionLang}) write-back: ${res.matched} row(s) matched of ` +
                  `${attempted} id(s) attempted, ${res.zeroRow} matched NOTHING`,
              )
              // THE STORE CENSUS, IN EVERY RUN — so the acceptance does not need a second instrument.
              // `0.95` must rise by (confirmed - rows already at 0.95) and `0.5` must fall by exactly that;
              // the TOTAL must not move, which is clause 4 at the store level: NO ROW LOST. And the
              // unconfirmed rows must still be AT 0.5 — a write-back that tidies the confirmed count by
              // moving the rest would show here as a `0.5` that fell further than the `0.95` rose.
              try {
                const cen = wbDb
                  .prepare(
                    "SELECT confidence AS c, COUNT(*) AS n FROM brain_relationship " +
                      "WHERE relationship_type = 'overrides' GROUP BY confidence ORDER BY c",
                  )
                  .all() as any[]
                const tot = wbDb
                  .prepare("SELECT COUNT(*) AS n FROM brain_relationship WHERE relationship_type = 'overrides'")
                  .get() as any
                log.info(
                  `override companion (${companionLang}) census: overrides conf = ` +
                    `${cen.map((r) => `${r.c}=${r.n}`).join(" ") || "(none)"} · total=${tot?.n}`,
                )
              } catch (e: any) {
                log.warn(`override companion (${companionLang}) census failed: ${e?.message ?? e}`)
              }
              // THE FALSIFIER, MADE LOUD. Reading A breaks by matching nothing; this line says so
              // without anyone asking, AND REPORTS RATHER THAN RECOVERS — no fallback is attempted.
              if (res.zeroRow > 0) {
                log.warn(
                  `override companion (${companionLang}) WRITE-BACK MISS: ${res.zeroRow} of ${attempted} ` +
                    `ids matched no stored row — Reading A is wrong for those rows and Reading B is the ` +
                    `design for them. REPORTED, NOT RECOVERED: no fallback is attempted in this run.`,
                )
              }
            } catch (e: any) {
              // The write-back must never turn a completed index into a failed one.
              log.warn(`override companion (${companionLang}) write-back failed: ${e?.message ?? e}`)
            }
          }
          // ── CLAUSE 4's SECOND FORM, PER ID (r-lane) ──────────────────────────────────────────
          //
          // THE ONE INFERENCE IN THE ACCEPTANCE, MADE MEASURABLE. The store census merges every 0.5 row, so
          // "the unconfirmed are still at 0.5" could only be inferred from an equal-and-opposite aggregate
          // movement — and THAT INFERENCE SURVIVES A DEFECT: if a confirmed key's UPDATE had landed on a row
          // the pass did NOT confirm, the aggregate would still balance. THE PRIMARY KEY CANNOT DO THAT: each
          // unconfirmed id is looked up BY ID, so a row either is the row the pass named or it is not.
          //
          // THREE OUTCOMES REPORTED SEPARATELY RATHER THAN AS A RATIO: still below the floor (the clause
          // holding), moved to or above it (THE FINDING — the write-back touched a row it did not confirm),
          // and ABSENT (expected non-zero: an unconfirmed row NEW IN THE RE-PARSE has no store row, for the
          // same reason the seven confirmed ones do not). ABSENCE AND DISPLACEMENT ARE DIFFERENT FACTS, and
          // folding them together would hide the one that matters.
          if (passStats.stillGuessIds?.length) {
            try {
              const cdb: any = await BrainDatabase.getRawInstance(projectId)
              const q = cdb.prepare("SELECT confidence AS c FROM brain_relationship WHERE id = ?")
              let stillBelow = 0
              let movedUp = 0
              let absent = 0
              for (const g of passStats.stillGuessIds) {
                const row = q.get(g.id) as any
                if (!row) absent++
                else if (Number(row.c) < 0.7) stillBelow++
                else movedUp++
              }
              log.info(
                `override companion (${companionLang}) CLAUSE 4 per id: ${stillBelow} of ` +
                  `${passStats.stillGuessIds.length} unconfirmed id(s) still below the floor, ` +
                  `${movedUp} MOVED to or above it, ${absent} absent from the store`,
              )
              if (movedUp > 0) {
                log.warn(
                  `override companion (${companionLang}) CLAUSE 4 VIOLATED: ${movedUp} row(s) the pass did ` +
                    `NOT confirm moved to or above the floor. THE FINDING. The acceptance does not close.`,
                )
              }
            } catch (e: any) {
              log.warn(`override companion (${companionLang}) clause 4 check failed: ${e?.message ?? e}`)
            }
          }
        }
      }
    }

    phases.parseMs = Date.now() - parseStart
    phases.dbFlushMs = poolTelemetry.dbFlushMs
    phases.retries = poolTelemetry.retries
    phases.workerCount = poolTelemetry.workerCount
    phases.workerStartupFailures = poolTelemetry.workerStartupFailures
    phases.poisonFiles = poolTelemetry.poisonFiles
    stats.phases = phases

    // M21.I1: final accounting spans outcome aggregation, missed-file fallback,
    // DB stats read, and status update — everything between parse end and endTime.
    const finalAccountingStart = Date.now()

    // Aggregate one final outcome per input file. Worker retries can append a
    // failure and then a later success for the same path; counting the raw
    // result array over-reports successes and makes the public stats exceed
    // totalFiles. A later successful parse is the authoritative outcome.
    const finalOutcomes = new Map<string, FileResult>()
    for (const result of results) {
      const previous = finalOutcomes.get(result.filePath)
      if (!previous || result.success || !previous.success) finalOutcomes.set(result.filePath, result)
    }
    stats.structuredErrors = []
    // No `cancelled` member, which is what the type used to declare.
    //
    // It was declared required here, omitted by BOTH `??=` initializers
    // (:5212, :5302), and absent from the exported summary type too (:606) —
    // three shapes for one field. Nothing in the repository reads or writes it:
    // a cancelled file takes the `result.error === "cancelled by user"` branch,
    // which bumps the separate `cancelledCount` scalar and `continue`s, so the
    // per-language accumulator is never touched for a cancellation.
    //
    // So the field was a promise the code never kept: every language bucket that
    // existed had `cancelled === undefined`, on a type that said it was a number.
    // Dropping it aligns all three shapes with what the code actually does.
    // Populating it instead would change reported output, which is not this task.
    const byLanguage: Record<string, { files: number; success: number; error: number; timeout: number; fallback: number }> = {}
    // M21.R3: cancelled files are a distinct bucket — they were never parsed,
    // so counting them as "errors" misrepresents a cancelled run as broken.
    let cancelledCount = 0
    for (const result of finalOutcomes.values()) {
      if (result.error === "cancelled by user") {
        cancelledCount++
        continue
      }
      // detectLanguageFromPath returns the language string directly (not an
      // object) — never use `.language` on it.
      const lang = detectLanguageFromPath(result.filePath) ?? "unknown"
      const acc = (byLanguage[lang] ??= { files: 0, success: 0, error: 0, timeout: 0, fallback: 0 })
      acc.files++
      if (result.success) {
        stats.successFiles++
        acc.success++
        if ((result as any).fallback) acc.fallback++
      } else if (result.timeout) {
        stats.timeoutFiles++
        acc.timeout++
        stats.errors.push({ file: result.filePath, error: "Timeout" })
        stats.structuredErrors.push({
          phase: "parse",
          message: "Timeout",
          file: result.filePath,
          language: detectLanguageFromPath(result.filePath) ?? null,
          retry: 0,
          timestamp: Date.now(),
        })
      } else {
        stats.errorFiles++
        acc.error++
        stats.errors.push({ file: result.filePath, error: result.error || "Unknown error" })
        stats.structuredErrors.push({
          phase: "parse",
          message: result.error || "Unknown error",
          file: result.filePath,
          language: detectLanguageFromPath(result.filePath) ?? null,
          retry: 0,
          fallback: (result as any).fallback ?? undefined,
          timestamp: Date.now(),
        })
      }
    }

    // M22.V5: honest per-bucket summary. symbolLoss = parsed OK but zero
    // symbols (ENGINE_EMPTY bypass) — the silent-loss class the probe exposed
    // on element-plus SCSS (~250 files parsed to nothing with no user signal).
    let symbolLoss = 0
    for (const r of finalOutcomes.values()) {
      if (r.success && (!r.symbols || r.symbols.length === 0)) symbolLoss++
    }
    stats.summary = {
      totalCandidates: stats.totalFiles,
      newlyParsed: stats.successFiles,
      // G-5: `unchanged` was `stats.skippedFiles`, which collapsed two different buckets.
      // A file the ignore rules refused is SKIPPED (it was never a candidate); a file the
      // index already holds and that has not changed is UNCHANGED (it was a candidate and
      // nothing happened). The run reported "0 unchanged | 11 skipped" how many skipped" for
      // a `--changed` pass that had 11 unchanged files and 0 skipped ones — so a user could
      // not tell "nothing needed re-parsing" from "my files were excluded", and the
      // lifecycle suite's assertion on this line failed for exactly that reason.
      unchanged: stats.unchangedFiles,
      skipped: Math.max(0, stats.totalFiles - files.length - stats.unchangedFiles),
      symbolLoss,
      errors: stats.errorFiles,
      timeouts: stats.timeoutFiles,
      cancelled: cancelledCount,
      derivedPass: "deferred", // set to full/bounded below when a pass actually runs
      // The fork test has already resolved by the time this literal is built, so
      // `phases.mode` is known here. An earlier version tried to assign it after
      // the fact and silently did nothing, because on this path `stats.summary`
      // does not exist yet — which is exactly how a measurement goes missing
      // without an error.
      parseMode: phases.mode,
    }

    // Post-processing fallback: re-process files that may have been lost
    // during worker pool batch rollbacks. StoreResults uses INSERT OR REPLACE
    // so re-processing already-stored files is safe (idempotent).
    // M21.R3: skipped entirely on a cancelled run — the ~2,000 files queued
    // behind the cancel are "not in DB" by design (user stopped on purpose);
    // re-processing them would undo the cancel and keep indexing for minutes.
    if (!stats.cancelled) try {
      const rawDb = await BrainDatabase.getRawInstance(projectId)
      const stored = new Set(
        (rawDb.prepare(`SELECT path FROM brain_file WHERE project_id = ?`).all(projectId) as any[])
          .map((r: any) => r.path)
      )
      const missed = files.filter(f => !stored.has(f) && !shouldSkipCli(f))
      if (missed.length > 0) {
        process.stderr.write(`[brain] ⚠ ${missed.length} files missed, re-processing via worker pool...\n`)
        // Retry through the ISOLATED worker pool, never in-process. A file that
        // hangs the tree-sitter parser must die inside a worker (the parent
        // SIGKILLs it after the per-file timeout and retries), not in this
        // process — an in-process parse lets the engine's 120s self-destruct
        // timer call process.exit(1) on pathological inputs (e.g.
        // dotnet/fsharp's Cancellable.fs), taking the whole index run and any
        // unsaved evidence down with it. processWithWorkerPool stores successes
        // itself, so no extra storeResults call is needed here.
        // `undefined, signal` — not `signal`.
        //
        // processWithWorkerPool's signature is (projectId, projectPath, files,
        // onProgress, telemetry?, signal?), so passing `signal` fifth handed an
        // AbortSignal to the TELEMETRY parameter and left the real signal
        // undefined. Two consequences, both silent:
        //
        //   1. this retry pass could not be cancelled. The whole block is
        //      skipped when `stats.cancelled` is already set, so a cancel that
        //      arrives DURING the retry does nothing — the pool ran to
        //      completion, which is precisely when a user who pressed Ctrl-C
        //      expects the run to stop;
        //   2. the pool then mutated the AbortSignal as if it were its metrics
        //      object: `telemetry.dbFlushMs += …` and
        //      `telemetry.workerStartupFailures = …` (parallel-indexer.ts:1496,
        //      :1509) wrote numeric fields onto a signal, producing `NaN` and
        //      junk properties.
        //
        // `undefined` is the right value, not a fresh telemetry object: nothing
        // reads this call's telemetry (its return value is the FileResult list),
        // and the enclosing run already keeps its own accumulator.
        const reprocessed = await processWithWorkerPool(projectId, projectPath, missed, () => {},
                                                        undefined, signal,
                                                        // The retry pass is part of the SAME run: it
                                                        // inherits the run's scope, never its own.
                                                        indexScope)
        // Map of files already tallied in the main pass, so a file that failed
        // there but recovered here is counted ONCE (as a success), not twice.
        const mainOutcomes = new Map<string, { success: boolean; timeout: boolean }>()
        for (const r of results) mainOutcomes.set(r.filePath, { success: r.success, timeout: !!r.timeout })
        for (const r of reprocessed) {
          const lang = detectLanguageFromPath(r.filePath) ?? "unknown"
          const acc = (byLanguage[lang] ??= { files: 0, success: 0, error: 0, timeout: 0, fallback: 0 })
          if (r.success) {
            const prev = mainOutcomes.get(r.filePath)
            if (prev) {
              if (!prev.success) {
                // Recovery: move the stale failure tally to success.
                if (prev.timeout) { stats.timeoutFiles = Math.max(0, stats.timeoutFiles - 1); acc.timeout = Math.max(0, acc.timeout - 1) }
                else { stats.errorFiles = Math.max(0, stats.errorFiles - 1); acc.error = Math.max(0, acc.error - 1) }
                stats.successFiles++
                acc.success++
                if ((r as any).fallback) acc.fallback++
              }
              // prev.success: already counted as success — don't count again
            } else {
              stats.successFiles++
              acc.files++
              acc.success++
              if ((r as any).fallback) acc.fallback++
            }
            process.stderr.write(`  ✓ ${r.filePath.split('/').pop()}\n`)
          } else {
            // One final outcome per file: a file that already failed in the
            // main pass keeps its single failure tally. Only count a fallback
            // failure when the file was never tallied before (e.g. it was lost
            // in a batch rollback without any result).
            if (!mainOutcomes.has(r.filePath)) {
              stats.errorFiles++
              acc.files++
              if (r.timeout) acc.timeout++
              else acc.error++
            }
            process.stderr.write(`  ✗ ${r.filePath.split('/').pop()}\n`)
          }
        }
      }
    } catch (e: any) {
      process.stderr.write(`[brain] fallback error: ${e?.message}\n`)
    }

    phases.byLanguage = byLanguage

    log.debug("storing results in database", { successFiles: stats.successFiles })

    Bus.publishSafe(BrainService.Event.IndexingProgress, {
      projectId,
      progress: 99,
      message: "Saving AST to SQLite database...",
      stats: {
        filesProcessed: stats.processedFiles,
        symbolsExtracted: stats.symbolsExtracted,
        relationshipsFound: stats.relationshipsFound,
        filesPerSecond: 0,
        skippedFiles: stats.skippedFiles,
      },
    })

    const stored = (results as any)._dbStats || { symbols: 0, relationships: 0, imports: 0 }
    // Clean up memory by clearing full results
    results.length = 0

    // ── the run's final honesty check ─────────────────────────────────────────
    // A store batch can roll back (constraint violation, a full disk) and be skipped.
    // The recovery pass above usually rescues those files; when it cannot — the disk
    // is still full — nothing used to say so, and the run reported success with a
    // status of "complete". So the FINAL STATE is measured rather than assumed: which
    // of the files this run discovered are absent from brain_file? Measured after a
    // cancelled run this is non-zero by design, which is why the status rule below
    // treats cancellation as its own outcome rather than as incompleteness.
    let missingAfterRecovery = 0
    if (!stats.cancelled) {
      try {
        const rawDb = await BrainDatabase.getRawInstance(projectId)
        const storedPaths = new Set(
          (rawDb.prepare(`SELECT path FROM brain_file WHERE project_id = ?`).all(projectId) as any[]).map(
            (r: any) => r.path,
          ),
        )
        // NON-CODE ASSETS ARE NOT INDEX INCOMPLETENESS. MEASURED on `.corpus2/requests`: a single
        // 864 KB `ext/requests-logo.svg` times out the XML worker, is never stored, and the run then
        // records `missingAfterRecovery = 1` — so a store where all 37 `.py` files indexed, r1 scoping
        // ran with 863 markers and the Python graph is complete reports `partial` (73/74). The one
        // missing file is a logo. Its absence cannot make the CODE graph partial, because nothing
        // would have been extracted from it anyway.
        //
        // It is still reported: the file stays in discovery's error channel and in the log. It is
        // simply not escalated into a status claim about the code index.
        missingAfterRecovery = files.filter(
          (f) => !storedPaths.has(f) && !shouldSkipCli(f) && !isNonCodeAssetPath(f),
        ).length
      } catch {
        // Best-effort: this check must never break a run that would otherwise finish.
      }
    }
    if (stats.summary) {
      stats.summary.storeFailures = stored.storeFailures ?? 0
      stats.summary.storeFailureFiles = stored.storeFailureFiles ?? 0
      stats.summary.missingAfterRecovery = missingAfterRecovery
    }
    if (missingAfterRecovery > 0 || (stored.storeFailures ?? 0) > 0) {
      log.error("index is INCOMPLETE", {
        storeFailures: stored.storeFailures ?? 0,
        storeFailureFiles: stored.storeFailureFiles ?? 0,
        missingAfterRecovery,
        discoveredFiles: files.length,
      })
    }

    // Get total global stats including previously indexed ones to return correct totals
    const dbStats = await getIndexingStats(projectId)
    stats.symbolsExtracted = dbStats.symbols
    stats.relationshipsFound = dbStats.relationships
    stats.importsFound = stored.imports // We don't have total imports in dbStats yet

    stats.endTime = Date.now()
    phases.finalAccountingMs = Date.now() - finalAccountingStart
    const duration = (stats.endTime - stats.startTime) / 1000
    stats.filesPerSecond = stats.processedFiles / duration

    log.debug("parallel indexing completed", {
      ...stats,
      duration: `${duration.toFixed(1)}s`,
      filesPerSecond: stats.filesPerSecond.toFixed(1),
    })

    // M21.I3: versioned performance stats for this run (bounded history kept
    // by updateIndexStatus so a later run never erases prior evidence).
    const perfStats: BrainDatabase.IndexPerformanceStats = {
      schemaVersion: 1,
      runs: [
        {
          generatedAt: Date.now(),
          mode: phases.mode,
          noop: false,
          phases: {
            discoveryMs: phases.discoveryMs,
            workerStartupMs: phases.workerStartupMs,
            parseMs: phases.parseMs,
            dbFlushMs: phases.dbFlushMs,
            finalAccountingMs: phases.finalAccountingMs,
            postProcessingMs: phases.postProcessingMs,
            totalWallMs: phases.totalWallMs,
          },
          counts: {
            totalFiles: stats.totalFiles,
            processedFiles: stats.processedFiles,
            successFiles: stats.successFiles,
            timeoutFiles: stats.timeoutFiles,
            errorFiles: stats.errorFiles,
            skippedFiles: stats.skippedFiles,
            workerCount: phases.workerCount,
            parsedFiles: phases.parsedFiles,
            retries: phases.retries,
            // M21.W1: startup-failure and poison-pill accounting, persisted so
            // a run that silently degraded is visible after the fact.
            workerStartupFailures: phases.workerStartupFailures,
            poisonFiles: phases.poisonFiles,
          },
        },
      ],
    }

    // Coverage, not this run's parse count: an incremental run that parses 0 files still covers every
    // row already in the index (measured lie: no-op --changed recorded 0/218 and health called the
    // index broken; --file runs recorded 1 total and hid the corpus).
    // ── G6: A DERIVED COLUMN THAT ONLY A PARSE CAN WRITE IS NULL ALMOST EVERYWHERE ──
    //
    // `is_documentation` and `is_config_file` are pure functions of `brain_file.language`
    // (the DOC_LANGUAGES / CONFIG_LANGUAGES sets above), yet they were written ONLY on the
    // INSERT/UPDATE path that a parsed file takes. So on an incremental run — which is the
    // normal way anyone indexes after the first time — every file that was not re-parsed
    // kept whatever it had, which for a file indexed before the column existed is NULL.
    //
    // Measured immediately after a full reindex that parsed 60 of 7,287 files: **7,095
    // files NULL** (97.4%) against 65 documentation and 6 config decisions. A consumer asking
    // "is this a doc?" got an unknown for almost every file, and a NULL reads as "not a doc"
    // in any boolean context — so the column silently answered NO for the whole corpus.
    //
    // There is no reason for this to depend on a parse: the answer is already in the row. The
    // backfill is one bounded UPDATE over the file table (no join to symbols, no per-file
    // work), and it runs on EVERY index run so the column cannot drift from `language` again.
    // A file whose language is not in either set is written 0 explicitly rather than left
    // NULL, so "not a document" and "never measured" stop being the same value.
    try {
      const g6Db = await BrainDatabase.getRawInstance(projectId)
      const docLangs = [...DOC_LANGUAGES].map((l) => `'${l}'`).join(",")
      const cfgLangs = [...CONFIG_LANGUAGES].map((l) => `'${l}'`).join(",")
      const fixed = g6Db
        .prepare(
          `UPDATE brain_file
              SET is_documentation = CASE WHEN LOWER(COALESCE(language,'')) IN (${docLangs}) THEN 1 ELSE 0 END,
                  is_config_file   = CASE WHEN LOWER(COALESCE(language,'')) IN (${cfgLangs}) THEN 1 ELSE 0 END
            WHERE project_id = ?
              AND (is_documentation IS NULL OR is_config_file IS NULL
                   OR is_documentation != CASE WHEN LOWER(COALESCE(language,'')) IN (${docLangs}) THEN 1 ELSE 0 END
                   OR is_config_file   != CASE WHEN LOWER(COALESCE(language,'')) IN (${cfgLangs}) THEN 1 ELSE 0 END)`,
        )
        .run(projectId)
      const changed = Number((fixed as any)?.changes ?? 0)
      if (changed > 0) _log.log(`  G6: classified ${changed} file(s) as documentation/config from language (no parse needed)`)
    } catch (e: any) {
      log.warn("G6 documentation/config backfill failed", { error: e?.message })
    }
    // ── ORPHAN EMBEDDINGS: A VECTOR FOR A SYMBOL THAT NO LONGER EXISTS ─────────
    //
    // Every write path that deletes symbols removes the embeddings it can name, but nothing
    // owns the general case: a symbol removed by a path that did not carry its file id, a
    // worktree that vanished, a re-parse that renamed something. The residue is silent
    // because every READER joins through `brain_symbol` — so the vectors are unreachable,
    // yet they still count toward every coverage figure computed as `COUNT(DISTINCT
    // entity_id) FROM brain_semantic_embedding`.
    //
    // Measured on this index: **11,297 orphan vectors** (9,827 nemotron + 1,449 tfidf + 21
    // local) against 214,227 symbols, which made the published coverage read **105.0%** — a
    // number that cannot be true and that no reader can act on.
    //
    // Bounded by the embedding-table row count and indexed on entity_id, so it is one
    // anti-join per run rather than per file. `DELETE ... NOT EXISTS` against the symbol
    // table is also what keeps this correct as the symbol population changes: it cannot
    // delete a vector whose symbol exists in a DIFFERENT project, because the join is
    // scoped by project_id and the ids are project-prefixed.
    try {
      const orphDb = await BrainDatabase.getRawInstance(projectId)
      const swept = orphDb
        .prepare(
          `DELETE FROM brain_semantic_embedding
            WHERE project_id = ?
              AND NOT EXISTS (SELECT 1 FROM brain_symbol s WHERE s.id = brain_semantic_embedding.entity_id)`,
        )
        .run(projectId)
      const removed = Number((swept as any)?.changes ?? 0)
      if (removed > 0) _log.log(`  embeddings: swept ${removed} orphan vector(s) whose symbol no longer exists`)

      // ── AND THE ROWS OF A SPACE THE PRODUCT NO LONGER HAS ───────────────────
      //
      // The anti-join above cannot see these: their SYMBOL still exists, so they are
      // not orphans — they are VECTORS IN A REMOVED SPACE. `local-word-vectors-v3`
      // (50-dim) was deleted product-wide because it covered 367 of 214,235 symbols
      // and, on a provider timeout, returned a confident ranking over that 0.17%.
      // No read path can compare against them any more, but every coverage figure
      // that counts `brain_semantic_embedding` rows still counts them, so the store
      // keeps reporting an embedding space that cannot answer.
      //
      // Measured before this sweep: 367 such rows. Measured after: 0.
      // `LEGACY_LOCAL_MODEL_LABEL` is the single source of truth for the label, so
      // this cannot drift from the name the read paths refuse.
      const legacy = orphDb
        .prepare(`DELETE FROM brain_semantic_embedding WHERE project_id = ? AND embedding_model = ?`)
        .run(projectId, SemanticEngine.LEGACY_LOCAL_MODEL_LABEL)
      const legacyRemoved = Number((legacy as any)?.changes ?? 0)
      if (legacyRemoved > 0) {
        _log.log(`  embeddings: removed ${legacyRemoved} row(s) of the retired ${SemanticEngine.LEGACY_LOCAL_MODEL_LABEL} space`)
      }
    } catch (e: any) {
      log.warn("orphan embedding sweep failed", { error: e?.message })
    }
    const coveredFiles = await countCoveredFiles(projectId)
    // G7: BOTH censuses, read from the store rather than from an in-flight tally, so a resumed
    // or incremental run reports the PROJECT's census and not this run's slice.
    let languagesDetectedForStatus: string[] | null = null
    try {
      const langDb = await BrainDatabase.getRawInstance(projectId)
      const rows = langDb
        .prepare(
          `SELECT language AS l, COUNT(*) AS n FROM brain_file
            WHERE project_id = ? AND language IS NOT NULL AND language != ''
            GROUP BY 1 ORDER BY 2 DESC`,
        )
        .all(projectId) as Array<{ l: string; n: number }>
      if (rows.length > 0) languagesDetectedForStatus = rows.map((r) => r.l)
    } catch {
      languagesDetectedForStatus = null
    }
    // a resumed or incremental run reports the PROJECT's census and not this run's slice.
    // null (not []) when nothing reported a framework — an unmeasured census is not empty.
    let frameworksDetectedForStatus: string[] | null = null
    try {
      const fwDb = await BrainDatabase.getRawInstance(projectId)
      const rows = fwDb
        .prepare(
          `SELECT framework_type AS f, COUNT(*) AS n FROM brain_file
            WHERE project_id = ? AND framework_type IS NOT NULL AND framework_type != ''
            GROUP BY 1 ORDER BY 2 DESC`,
        )
        .all(projectId) as Array<{ f: string; n: number }>
      if (rows.length > 0) frameworksDetectedForStatus = rows.map((r) => r.f)
    } catch {
      frameworksDetectedForStatus = null
    }
    await BrainDatabase.updateIndexStatus(projectId, {
      lastIndexed: Date.now(),
      filesIndexed: Math.max(stats.totalFiles, coveredFiles),
      filesParsed: coveredFiles,
      symbolsIndexed: stats.symbolsExtracted,
      relationshipsIndexed: stats.relationshipsFound,
      // "complete" is a claim about the INDEX, so it is decided by the index: parse
      // errors, or files this run discovered that are still absent after recovery.
      // A batch that rolled back and WAS recovered does not make the index partial —
      // it is reported separately as storeFailures.
      //
      // ── R6: BUT THIS WRITE HAPPENS BEFORE THE DERIVED PHASES RUN ────────────
      //
      // The parse half is complete at this point; the derived half (relationships,
      // cross-language, enrichment, gravity, taint, health, embeddings, FTS) has not
      // started. So between this line and the post-processing block, the store says
      // `status: complete` while its derived data is stale or absent.
      //
      // Measured consequence: a SIGKILL in that window leaves a store that certifies
      // `status: complete` AND scores `Taint Flow Population: ok`, reporting a taint
      // pass that never executed as "found nothing to derive here". Every later read
      // inherits it, because nothing re-examines the claim — the next run only rewrites
      // it after ITS parse, and an incremental `--changed` run that parses nothing takes
      // the no-op path and certifies complete again (see the no-op branch above).
      //
      // The honest status while the derived half is outstanding is "partial": the index
      // IS partial, in exactly the sense this column means, until post-processing
      // finishes and rewrites it. Nothing is lost by this — the successful path writes
      // `complete` again after the phases run, and a crashed run now tells the truth
      // instead of certifying work it never did.
      // Always "partial" HERE, whatever the parse outcome: the derived half has not
      // run yet, so the index genuinely is partial. The success path below rewrites
      // `complete` once post-processing finishes; a run that dies in between leaves a
      // truthful "partial" rather than a certificate for work it never did.
      status: "partial",
      errors: stats.structuredErrors,
      performanceStats: perfStats,
      codebaseFingerprintProjectPath: projectPath,
      // ── G7: the census the schema asked for and nothing ever wrote ─────────
      //
      // `languages_detected` and `frameworks_detected` sat NULL for every project on every
      // run because the status writer had no parameter for them. The language half is
      // already measured here (`byLanguage`, accumulated during the walk), so publishing it
      // is free; the framework half is read from what the analyzers attached per file, and
      // is left NULL rather than [] when nothing reported a framework — an unmeasured
      // census and an empty one are different answers.
      // READ FROM THE STORE, NOT FROM THIS RUN'S TALLY — the same rule the framework
      // census below follows, and one I got wrong the first time.
      //
      // The first version used `byLanguage`, which counts only the files THIS run parsed. On
      // an incremental `--changed` run that touched 214 of 7,332 files it published FOUR
      // languages for a store holding 52 — a census of the delta, wearing the name of the
      // project. Measured after the reindex: languages_detected ["typescript","markdown",
      // "json","bash"] against a brain_file census of 52.
      //
      // A column called `languages_detected` on `brain_index_status` is a claim about the
      // INDEX, so it is answered by the index.
      languagesDetected: languagesDetectedForStatus,
      frameworksDetected: frameworksDetectedForStatus,
    })

    // M21.R3: a cancelled run skips heavy post-processing entirely — a user
    // who pressed Ctrl+C wants a fast stop, and every post-processing phase
    // (resolution, enrichment, taints, health) rewrites DB rows that the
    // checkpoint contract assumes are untouched after the cancel point.
    if (stats.cancelled) {
      log.info("index cancelled — skipping post-processing (resume to continue)")
    } else if (!options.isIncremental && !options.skipPostProcessing) {
      const postProcessingStart = Date.now()
      log.debug("running heavy cross-symbol taints and health metrics (full index only)")

      // FIX: Run relationship resolution ONCE at the end, not after every batch
      Bus.publishSafe(BrainService.Event.IndexingProgress, {
        projectId,
        progress: 99.2,
        message: "Resolving symbol relationships...",
        stats: {
          filesProcessed: stats.processedFiles,
          symbolsExtracted: stats.symbolsExtracted,
          relationshipsFound: stats.relationshipsFound,
          filesPerSecond: 0,
          skippedFiles: stats.skippedFiles,
        },
      })

      // M40.A1: the five heavy phases + integrity check now live in the ONE
      // public entry (runPostProcessing below), shared by the full index,
      // `bb index --post`, and MCP bb_index mode=post. Same phases, same
      // timing/outcome contract (M21.I2), zero duplicated phase logic.
      // M43.P1: this call is inside an indexProjectParallel run that already
      // holds the project lock — lockHeld=true prevents a self-deadlock.
      let post: Awaited<ReturnType<typeof runPostProcessing>>
      try {
        post = await runPostProcessing(projectId, { logger: _log, lockHeld: true })
      } catch (postErr: any) {
        // "no index for project … run bb index first" is the right message for a project
        // that was never indexed, and the WRONG one for this run: if we discovered files
        // and stored none of them, the index is empty because the STORE failed — a full
        // disk, a read-only database — and the user needs that cause, not an instruction
        // to run the command they just ran. Measured: with every batch failing, the CLI
        // printed "error: no index for project aff3f165 — … run bb index first" and the
        // real reason appeared only in a log line.
        if (missingAfterRecovery > 0) {
          throw new Error(
            `${missingAfterRecovery} of ${files.length} discovered file(s) could NOT be stored ` +
              `(${stored.storeFailures ?? 0} store batch(es) rolled back), so there is nothing to derive ` +
              `from and the index is INCOMPLETE. This is a write failure, not a parse failure: check free ` +
              `disk space and that the database is writable, then re-run. (underlying: ${postErr?.message ?? postErr})`,
          )
        }
        throw postErr
      }
      phases.postProcessingMs = Date.now() - postProcessingStart
      phases.postProcessingPhases = post.phases

      // M21.I2: a failed post-processing phase must not silently leave the
      // project status as "complete". Persist a visible partial status.
      const failedPhases = post.phases.filter((p) => p.outcome === "failed")
      if (failedPhases.length > 0) {
        // SC-25: NAME THE PHASE. This status said only "partial", so a reader could see the
        // index was incomplete but not WHICH part of it — and the phases differ enormously in
        // what their absence costs: a failed `contentSearch` leaves search on its slow SQL
        // path, while a failed `relationships` leaves every derived surface stale. Both read
        // as the same word.
        //
        // The phase names were already computed one line above and only their COUNT was
        // used. They now go into `indexing_errors`, the existing channel that already carries
        // a `phase` field, so `bb health` and every other consumer of that list can say which
        // pass died without a new column or a new query.
        const failedPhaseNames = failedPhases.map((p) => p.name)
        const now = Date.now()
        try {
          await BrainDatabase.updateIndexStatus(projectId, {
            status: "partial",
            errors: failedPhaseNames.map((phase) => ({
              phase,
              message: `post-processing phase "${phase}" failed — this part of the index is incomplete or stale`,
              timestamp: now,
            })),
          })
          _log.log(
            `  ⚠ index marked partial: ${failedPhaseNames.length} post-processing phase(s) failed — ` +
              `${failedPhaseNames.join(", ")}`,
          )
        } catch (statusErr) {
          log.warn("failed to persist partial post-processing status", { error: statusErr })
        }
      }
      phases.totalWallMs = Date.now() - stats.startTime
      // `derivedPass` is what the CLI turns into "derived: <pass> (<note>)", and it
      // was set to "full" unconditionally — so a run whose resolution had thrown
      // printed "derived: full (derived data fully re-processed)" while the log
      // carried a WARN. It could not be derived from the phase outcomes before,
      // because `resolveRelationships` swallowed its own errors and the phase was
      // recorded "ok"; with that fixed the measurement is available and this is it.
      if (stats.summary) stats.summary.derivedPass = failedPhases.length > 0 ? "partial" : "full"
    } else if (options.isIncremental && !options.skipPostProcessing && !stats.cancelled) {
      // M40.A2: bounded incremental post-pass — derived data stays consistent
      // with scoped writes and receiver lookup over the complete declaration index.
      const postProcessingStart = Date.now()
      const bounded = await runBoundedPostProcessing(projectId, {
        projectPath,
        touchedFiles: files,
        snapshot: inEdgeSnapshot,
        logger: _log,
      })
      phases.postProcessingMs = Date.now() - postProcessingStart
      phases.postProcessingPhases = bounded.phases
      stats.m40Bounded = {
        repairedInEdges: bounded.repairedInEdges,
        purgedDeletedFiles: bounded.purgedDeletedFiles,
        touchedSymbols: bounded.touchedSymbols,
        resolvedStoredEdges: bounded.resolvedStoredEdges,
        stillUnresolvedInEdges: bounded.stillUnresolvedInEdges,
        healedZeroLines: bounded.healedZeroLines,
        importResolvedInEdges: bounded.importResolvedInEdges,
      }
      // SC-25: same rule on the bounded arm — a partial index must name the phase that died,
      // or "partial" is a word with no actionable content.
      const boundedFailed = bounded.phases.filter((p) => p.outcome === "failed").map((p) => p.name)
      if (boundedFailed.length > 0) {
        const nowB = Date.now()
        try {
          await BrainDatabase.updateIndexStatus(projectId, {
            status: "partial",
            errors: boundedFailed.map((phase) => ({
              phase,
              message: `bounded post-processing phase "${phase}" failed — this part of the index is incomplete or stale`,
              timestamp: nowB,
            })),
          })
          _log.log(
            `  ⚠ index marked partial: ${boundedFailed.length} bounded post-processing phase(s) failed — ` +
              `${boundedFailed.join(", ")}`,
          )
        } catch (statusErr) {
          log.warn("failed to persist partial bounded post-processing status", { error: statusErr })
        }
      }
      phases.totalWallMs = Date.now() - stats.startTime
      if (stats.summary) stats.summary.derivedPass = "bounded"
    } else {
      phases.totalWallMs = Date.now() - stats.startTime
      if (stats.summary) stats.summary.derivedPass = stats.cancelled ? "deferred" : "deferred"
      log.debug(options.skipPostProcessing
        ? "skipping heavy post-processing because the caller requested deferred finalization"
        : stats.cancelled
          ? "post-processing deferred: run cancelled (resume to continue)"
          : "post-processing deferred (full-index-only path)")
    }

    // Measured after every derived path has run, so the number describes the index
    // as handed back rather than the pass that produced it.
    //
    // The perf-stats write above (updateIndexStatus with `performanceStats`)
    // happens BEFORE post-processing, so `phases.totalWallMs` was still unset
    // when it was persisted — `bb status` therefore printed "total n/a" after
    // every FULL run while incremental runs showed a real number.
    //
    // Re-persist now that the total is known. It repeats the SAME counter values
    // the first call wrote rather than omitting them: `updateIndexStatus` binds
    // `?? 0` for absent counters, so a call carrying only `performanceStats`
    // RESET total_files/total_symbols to 0 and the status row read as empty for
    // a fully indexed project (caught by store-integrity). Passing them again
    // makes this idempotent and needs no nullability tricks on NOT NULL columns.
    // Built as an ANNOTATED LOCAL rather than an inline literal, which is the
    // whole mechanism: a fresh object literal is excess-property-checked against
    // the declared run type, and that type has no `poolTelemetry` key (see
    // PersistedRun). A variable is checked for assignability only, so the sixth
    // key — which is genuinely what gets written to the JSON column — is part of
    // the shape instead of a violation of it.
    const persistedRun: PersistedRun = {
      generatedAt: perfStats.runs[0].generatedAt,
      mode: phases.mode,
      noop: false,
      phases: {
        discoveryMs: phases.discoveryMs,
        workerStartupMs: phases.workerStartupMs,
        parseMs: phases.parseMs,
        dbFlushMs: phases.dbFlushMs,
        finalAccountingMs: phases.finalAccountingMs,
        postProcessingMs: phases.postProcessingMs,
        totalWallMs: phases.totalWallMs,
      },
      counts: perfStats.runs[0].counts,
      poolTelemetry: {
        dbFlushMs: phases.dbFlushMs,
        retries: phases.retries,
        workerCount: poolTelemetry.workerCount,
        workerStartupFailures: phases.workerStartupFailures,
        poisonFiles: phases.poisonFiles,
      },
    }
    try {
      // Same COVERAGE semantics as the first write (see countCoveredFiles): this repersist after
      // post-processing used to reset indexed_files to THIS RUN's parse count (11 on a resumed run that
      // skipped 70 already-stored files), so a complete resumed index read as 11/81 and health graded it
      // broken — measured by script/m21/verify-index-resume.ts, 2026-11-01.
      // DB-T10: this repersist runs AFTER the derived phases, one of which
      // (`purgeDeletedFiles`) deletes rows. A count taken from this run's parse tally
      // therefore describes a store that no longer exists. Count the store.
      const storeTotals = await countStoreTotals(projectId)
      // ── NON-CODE ASSETS MUST NOT DEGRADE THE INDEX STATUS ──────────────────────────────────
      //
      // MEASURED on `.corpus2/requests` at HEAD: ONE 864 KB `ext/requests-logo.svg` times out the
      // XML parser, and the whole project is then recorded `partial` (73 of 74 files) — on a store
      // where all 37 `.py` files indexed, r1 scoping ran with 863 markers, and the Python graph is
      // complete. A reader who sees `partial` concludes the CODE index is incomplete; the missing
      // file is a logo.
      //
      // This is the "a surface that answers for more than it knows" defect the SC-25 note below
      // describes, in the opposite direction: the status was made MORE honest for failed phases and
      // then started reporting asset timeouts as code incompleteness.
      //
      // THE RULE: an error counts against the status only if the file is a SOURCE file. A file whose
      // detected language is one this indexer would never extract symbols from (an image, an SVG,
      // a font) contributes no graph facts either way, so its absence cannot make the graph partial.
      // The error is STILL reported in `indexing_errors` — it is not hidden, only not escalated.
      const isNonCodeAssetError = (filePath: string): boolean => isNonCodeAssetPath(filePath)
      const codeErrors =
        (stats.structuredErrors ?? []).filter((e: any) => !isNonCodeAssetError(String(e?.file ?? "")))
      const assetOnlyErrors = (stats.structuredErrors ?? []).length - codeErrors.length
      if (assetOnlyErrors > 0) {
        log.info("non-code asset errors excluded from status", {
          assetOnlyErrors,
          codeErrors: codeErrors.length,
        })
      }
      await BrainDatabase.updateIndexStatus(projectId, {
        filesIndexed: Math.max(stats.totalFiles, coveredFiles),
        filesParsed: coveredFiles,
        symbolsIndexed: storeTotals.symbols,
        relationshipsIndexed: storeTotals.relationships,
        // "complete" is a claim about the INDEX, so it is decided by the index: parse
      // errors, or files this run discovered that are still absent after recovery.
      // A batch that rolled back and WAS recovered does not make the index partial —
      // it is reported separately as storeFailures.
      status:
        // `stats.errorFiles` counts EVERY parse failure, including non-code assets (an SVG logo
        // that times out is the measured case). An asset the indexer would never extract symbols
        // from cannot make the GRAPH partial, so it is excluded from the status decision while
        // remaining visible in `indexing_errors`. See the note above `codeErrors`.
        // This repersist runs AFTER the post-processing loop, so it executes after
        // the `status: "partial"` write the derived-failure branch made — and it used
        // to overwrite it, because it considered only PARSE errors. Measured on
        // dotnet/aspnetcore (11,875 files): the run log said
        //   "index marked partial: a post-processing phase failed"
        //   "[1/8] resolving cross-file relationships failed {SQLITE_BUSY}"
        // while `brain_index_status.status` and `bb_health` both said `complete`, and
        // the cross-language table was empty (cross_language = 0 of 1,101,917 rows)
        // until `bb index --post` re-ran the phase. A surface that answers "complete"
        // for a partial index is the exact failure a consumer cannot detect, so the
        // derived-phase outcome is part of the status claim rather than a fact only
        // the log knows.
        /**
         * ── THE FINAL STATE DECIDES *WHETHER*; THE TALLY EXPLAINS *WHY* ────────────────────────
         *
         * MEASURED DEFECT (dart lane, 2026-12-15): a store completed all 15 phases, had every
         * by-design family PRESENT against its reference, held 12,082 of 12,082 discovered files,
         * `quick_check` ok, contract closing — **and still reported `partial`.** It had reported
         * `partial` on every run for four attempts, so none of its numbers could be quoted.
         *
         * CAUSE: `stats.errorFiles - assetOnlyErrors > 0` is a STALE TALLY, not a final state. The
         * recovery branch decrements `timeoutFiles` for a timeout but `errorFiles` for a non-timeout,
         * while the failure branch increments `timeoutFiles` for a timeout and `errorFiles` for a
         * crash — so a crash-dropped file can reach `errorFiles` without ever passing through the
         * decrement. The recovery SUCCEEDED for all 37 recorded errors in that store (all 37 files
         * are present in brain_file), and the counter never noticed.
         *
         * THE RULE: `missingAfterRecovery` measures the FINAL STATE from the store and is
         * authoritative for completeness. `errorFiles` is retained for DIAGNOSIS — it is what tells a
         * reader which files had trouble and why — but it must not overrule a store that is whole.
         * A status that can never say `complete` after a successful recovery is worse than no status:
         * it makes every subsequent measurement of that store unquotable.
         */
        (stats.summary?.missingAfterRecovery ?? 0) > 0 ||
        (phases.postProcessingPhases?.some((p) => p.outcome === "failed") ?? false)
          ? "partial"
          : "complete",
        // SC-25 (second site): this writer decided "partial" from a failed PHASE but passed
        // only `stats.structuredErrors`, so a parse-clean run that died in post-processing
        // recorded `partial` with an EMPTY error list — the live store showed exactly that
        // (`status=partial, indexing_errors=[]`). A status that says "incomplete" and cannot
        // say WHICH part is only half an answer.
        errors: [
          ...stats.structuredErrors,
          ...(phases.postProcessingPhases ?? [])
            .filter((p) => p.outcome === "failed")
            .map((p) => ({
              phase: p.name,
              message: `post-processing phase "${p.name}" failed — this part of the index is incomplete or stale`,
              timestamp: Date.now(),
            })),
        ],
        performanceStats: {
          schemaVersion: 1,
          runs: [persistedRun],
        },
      })
    } catch (e: any) {
      // The totals are a convenience for `bb status`. Failing to refresh them
      // must not fail the run that has already indexed everything.
      log.warn("could not persist final phase timings", { error: e?.message })
    }

    if (stats.summary) {
      stats.summary.unresolvedRelationships = await measureUnresolvedRelationships(projectId)
      // Measured here, after the derived pass, because that is when the final
      // vector population is known. A provider that died mid-run leaves the
      // index holding two models, and the search path will read it with one.
      stats.summary.embedModels = await surveyEmbeddingModels(projectId)
      stats.summary.embeddingIntegrity = await surveyEmbeddingIntegrity(projectId)
      stats.summary.embedOutcome = {
        queued: backgroundEmbedMetrics.queued,
        embedded: backgroundEmbedMetrics.embedded,
        failed: backgroundEmbedMetrics.failed,
        skipped: backgroundEmbedMetrics.skipped,
        dropped: backgroundEmbedMetrics.dropped,
        invalid: backgroundEmbedMetrics.invalid,
        rejected: backgroundEmbedMetrics.rejected,
      }
      // DURABLE last-run outcome (P2-3/P2-4 residual). The counters above live
      // in memory and only reach the CLI that ran the index; a later
      // `bb_health`/`bb_doctor` had no way to say "N dropped by the queue cap in
      // the last run". Persist the same numbers (with the run timestamp) into
      // `brain_project_meta`; the health provider reads that key.
      try {
        const metaRaw = await BrainDatabase.getRawInstance(projectId)
        metaRaw.prepare(
          "INSERT OR REPLACE INTO brain_project_meta (project_id, key, value, time_updated) VALUES (?, ?, ?, ?)",
        ).run(projectId, "last_embed_outcome", JSON.stringify(stats.summary.embedOutcome), Date.now())
      } catch (e: any) {
        log.warn("could not persist last embedding-run outcome", { error: e?.message })
      }
    }

    // Say it through the indexer's own logger too, not only via the summary.
    // Every other honesty line on this path does this, and a library consumer
    // (an MCP host, an embedding library) never sees the CLI — so a defect
    // reported only in `cli/index.ts` is silent for everyone else. Bounded on
    // `mixed`/defects so a healthy index adds nothing.
    reportEmbeddingIntegrity(_log, stats.summary?.embeddingIntegrity)

    Bus.publishSafe(BrainService.Event.IndexingCompleted, {
      projectId,
      stats: {
        files: stats.totalFiles,
        symbols: stats.symbolsExtracted,
        relationships: stats.relationshipsFound,
        errors: stats.errors.length,
        duration: stats.endTime - stats.startTime,
        filesPerSecond: stats.filesPerSecond,
        skippedFiles: stats.skippedFiles,
      },
    })
    // M21.R3: a cancelled run writes its own terminal phase so --resume can
    // distinguish "user stopped it on purpose" from "process died".
    if (stats.cancelled) {
      writeLiveStatus(projectId, {
        projectId,
        phase: "cancelled",
        processedFiles: stats.processedFiles,
        totalFiles: stats.totalFiles,
        startedAt: stats.startTime,
        updatedAt: Date.now(),
      })
    }
    // M22.V2: finalize the live status sample with full phase telemetry so
    // `bb status` shows the complete per-phase breakdown (incl. the co-dominant
    // dbFlush line) and worker count after the run. A cancelled run keeps its
    // "cancelled" phase — it must not be silently re-labelled "complete".
    if (!stats.cancelled) {
      try {
        writeLiveStatus(projectId, {
          projectId,
          phase: stats.errorFiles > 0 ? "failed" : "complete",
          processedFiles: stats.processedFiles,
          totalFiles: stats.totalFiles,
          filesPerSecond: stats.filesPerSecond,
          workerCount: phases.workerCount,
          startedAt: stats.startTime,
          updatedAt: Date.now(),
          error: stats.errorFiles > 0 ? `${stats.errorFiles} files errored` : undefined,
        })
      } catch {}
    }

    return stats
  } catch (error) {
    stats.endTime = Date.now()
    writeLiveStatus(projectId, { projectId, phase: "failed", processedFiles: stats.processedFiles, totalFiles: stats.totalFiles, startedAt: stats.startTime, updatedAt: Date.now(), error: error instanceof Error ? error.message : String(error) })
    const errorMsg = error instanceof Error ? error.message : String(error)

    log.error("parallel indexing failed", { projectId, error: errorMsg })

    Bus.publishSafe(BrainService.Event.IndexingFailed, {
      projectId,
      error: errorMsg,
    })

    throw error
  } finally {
    // Every exit path (both returns + the rethrow above) releases the lock.
    // Externally-held locks belong to the caller — never released here.
    if (!externalLock) await lock.release().catch(() => {})
  }
}

// ============================================================================
// INCREMENTAL REINDEXING (for git hooks and file watcher)
// ============================================================================

export interface FileChange {
  path: string
  type: "added" | "modified" | "deleted"
}

/**
 * Wipe a project's data IN PLACE — same DB file, never delete/recreate it.
 * Deleting + recreating the file orphans any process that has it open (e.g.
 * a running MCP server) into a stale handle. An in-place wipe keeps the file
 * (and inode) intact, so every open connection sees the fresh index right
 * away with no restart needed.
 */
export function wipeProjectData(rawDb: any): { rowsDeleted: number } {
  // M54.P1: bulk destructive op — FK OFF avoids any dependency-ordering
  // surprise mid-wipe, then the open-time policy is restored per the
  // BB_FK_ENFORCE seam (same contract as storeResults' finally).
  rawDb.run("PRAGMA foreign_keys = OFF")
  const tables = [
    "brain_semantic_embedding",
    "brain_taint_flow",
    "brain_relationship",
    "brain_import",
    "brain_symbol",
    "brain_query_cache",
    "brain_project_health",
    "brain_index_status",
    "brain_file",
  ]
  // The count is RETURNED because the caller cannot otherwise tell a wipe that
  // emptied a 3 GB file from one that ran on an already-empty database — and
  // `freelist_count` is not a substitute: measured on the real 3.33 GB project
  // database, it still read 0 pages free immediately after every row was deleted.
  let rowsDeleted = 0
  // EVERY DELETE IS A REAL WIPE STEP, so a refusal cannot be swallowed.
  //
  // These deletes used to sit in a bare `catch {}`. That made a REFUSED delete indistinguishable
  // from a successful one that happened to remove nothing: both returned { rowsDeleted: 0 }, and
  // `bb index --force` printed "wiped … index in place" and indexed on top of the previous rows.
  // Measured on the reference store: the wipe reported success while all 6,506 files and 420,675
  // symbols survived, so discovery saw every file as unchanged, skipped the parse, and left the
  // derived tables empty — an index that looked rebuilt and answered from stale rows.
  //
  // `better-sqlite3` throws SQLITE_BUSY ("database is locked") on a held write lock. That MUST
  // surface: a wipe that did not happen is not a wipe. A missing TABLE is the one legitimate
  // reason to continue (older stores do not carry every table in `tables`), and it is matched
  // explicitly rather than by catching everything.
  const failures: Array<{ table: string; error: string }> = []
  for (const t of tables) {
    try {
      const info = rawDb.run(`DELETE FROM ${t}`)
      rowsDeleted += Number(info?.changes ?? 0)
    } catch (e: any) {
      const msg = String(e?.message ?? e)
      // "no such table" => the store predates this table; nothing to wipe, keep going.
      if (/no such table/i.test(msg)) continue
      failures.push({ table: t, error: msg })
    }
  }
  if (failures.length > 0) {
    // The DB is left partially wiped and the caller must NOT index on top of it. Restore the FK
    // policy before throwing, so the connection is not left in the wipe's altered state.
    if (process.env.BB_FK_ENFORCE === "0") {
      try { rawDb.run("PRAGMA foreign_keys = OFF") } catch {}
    } else {
      try { rawDb.run("PRAGMA foreign_keys = ON") } catch {}
    }
    throw new Error(
      `wipe failed for ${failures.length} table(s) — the index was NOT cleared and must not be ` +
        `built on: ${failures.map((f) => `${f.table}: ${f.error}`).join("; ")}`,
    )
  }
  // temp resolution tables (per-connection; safe to clear if present)
  for (const t of ["_res_qname", "_res_name", "_res_name_unique"]) {
    try {
      rawDb.run(`DELETE FROM ${t}`)
    } catch {}
  }
  // M54.P1: restore the open-time FK policy (connection is process-cached).
  if (process.env.BB_FK_ENFORCE === "0") {
    rawDb.run("PRAGMA foreign_keys = OFF")
  } else {
    rawDb.run("PRAGMA foreign_keys = ON")
  }
  return { rowsDeleted }
}

// ═══════════════════════════════════════════════════════════════════════════
// M50.A2 (#764): dense-vector accelerator backfill.
//
// The indexer writes the float32 blob for every dense vector it embeds, so
// fresh indexes never need this. Legacy rows (written before this column
// existed, or by writers that INSERT explicit column lists) keep a NULL blob
// and stay readable through the JSON path — this pass promotes them in place so
// bb_ask stops re-parsing 260MB of JSON digits per call.
//
// Bounded by construction:
//  - keyset pagination on rowid visits each row at most once per call;
//  - a wall-clock budget (default 30s, BB_VECTOR_BLOB_BACKFILL_BUDGET_MS)
//    stops the phase and DECLARES the remaining count instead of blocking a
//    full index for minutes on a multi-GB embedding table;
//  - only rows whose JSON scans to exactly vector_dimension dense numbers are
//    promoted; sparse token lists (tfidf-v1) and malformed rows are skipped
//    and never marked done, so no data is rewritten with a wrong shape.
// ═══════════════════════════════════════════════════════════════════════════
export async function backfillEmbeddingBlobs(
  projectId: ProjectID,
  opts: { budgetMs?: number; batch?: number } = {},
): Promise<{ scanned: number; promoted: number; remaining: number; budgetExhausted: boolean }> {
  const budgetMs = opts.budgetMs ?? Number(process.env.BB_VECTOR_BLOB_BACKFILL_BUDGET_MS || 30_000)
  const batch = Math.max(1, opts.batch ?? 500)
  const rawDb = await BrainDatabase.getRawInstance(projectId)
  const select = rawDb.prepare(
    "SELECT rowid AS rowid, embedding_vector AS vector, vector_dimension AS dim FROM brain_semantic_embedding " +
      "WHERE project_id = ? AND embedding_blob IS NULL AND embedding_model != 'tfidf-v1' AND rowid > ? " +
      "ORDER BY rowid LIMIT ?",
  )
  const update = rawDb.prepare("UPDATE brain_semantic_embedding SET embedding_blob = ? WHERE rowid = ?")
  const t0 = Date.now()
  let scanned = 0
  let promoted = 0
  let lastRowid = 0
  let budgetExhausted = false
  const scratchByDim = new Map<number, Float32Array>()

  for (;;) {
    if (Date.now() - t0 > budgetMs) {
      budgetExhausted = true
      break
    }
    const rows = select.all(projectId, lastRowid, batch) as Array<{ rowid: number; vector: string; dim: number }>
    if (rows.length === 0) break
    lastRowid = rows[rows.length - 1].rowid
    scanned += rows.length
    let promotedInBatch = 0
    const items: Array<{ rowid: number; blob: Buffer }> = []
    for (const r of rows) {
      const dim = Number(r.dim)
      if (!Number.isInteger(dim) || dim <= 0 || dim > 8192) continue
      let scratch = scratchByDim.get(dim)
      if (!scratch) {
        scratch = new Float32Array(dim)
        scratchByDim.set(dim, scratch)
      }
      const n = scanJsonVectorInto(typeof r.vector === "string" ? r.vector : "", scratch)
      if (n !== dim) continue
      items.push({ rowid: r.rowid, blob: encodeVectorBlob(scratch) })
    }
    if (items.length > 0) {
      const tx = rawDb.transaction((batchItems: Array<{ rowid: number; blob: Buffer }>) => {
        for (const it of batchItems) update.run(it.blob, it.rowid)
      })
      tx(items)
      promotedInBatch = items.length
    }
    promoted += promotedInBatch
    if (rows.length < batch) break
  }

  const remaining =
    ((rawDb
      .prepare("SELECT COUNT(*) c FROM brain_semantic_embedding WHERE project_id = ? AND embedding_blob IS NULL AND embedding_model != 'tfidf-v1'")
      .get(projectId) as any)?.c as number) ?? 0
  return { scanned, promoted, remaining, budgetExhausted }
}

// ═══════════════════════════════════════════════════════════════════════════
// M40.A1: THE post-processing entry.
//
// The five heavy phases (relationship resolution, enrichment, gravity, taints,
// health) plus the lightweight integrity check used to exist only inline in
// the full-index branch — meaning every incremental path (bb index --changed,
// --resume, adoption, bb_edit, LSP, MCP bb_index) left derived data stale with
// no remediation short of a full re-index. This function is now the ONE shared
// entry: the full index calls it (above), `bb index --post` calls it directly
// (no re-parse), and MCP bb_index mode=post exposes it to agents.
//
// Contract (M21.I2 shape, unchanged):
//  - every phase records ms + outcome (ok|failed); a failed phase never
//    silently reports "complete"
//  - requires a prior index: with zero brain_file rows this throws — callers
//    surface it as an error, never as a quiet no-op
//  - parseEvents: --post never parsed anything, so enrichment/history events
//    carry parseFiles=0 (honest telemetry)
// ═══════════════════════════════════════════════════════════════════════════
export interface PostProcessingResult {
  phases: PostProcessingPhaseTiming[]
  totalMs: number
  integrityHealth: number | null
  /**
   * IDX-023 — WHAT THE POST PASS ACTUALLY REPAIRED.
   *
   * `mode:"post"` exists to remediate a stale derived surface, so "did it repair anything" is
   * the question a caller runs it to answer. Before this field the answer carried only phase
   * timings, so a run that repaired N edges and a run that had nothing to do were identical
   * except for a millisecond of noise — measured: repairing post `{phases:11, totalMs:310,
   * integrityHealth:100}` against a no-op post `{phases:11, totalMs:309, integrityHealth:100}`.
   *
   * Both numbers are derived from the store at the phase boundary, never from an arm's own
   * counter, because an arm can bind a row a later arm re-withdraws. `unresolvedAfterResolve`
   * is published beside it so "repaired 0" cannot be read as "nothing is wrong": 0 repaired
   * with 0 unresolved is convergence, 0 repaired with N unresolved is a pass that did not help.
   */
  repairedEdges: number
  unresolvedAfterResolve: number
}

export async function runPostProcessing(
  projectId: ProjectID,
  opts: {
    /** stderr/stdio-safe logger; defaults to console (CLI). LSP/MCP pass a safe logger. */
    logger?: { log: (...args: any[]) => void; write: (s: string) => void }
    /** M40.A2 hook: skip specific phases in the bounded incremental pass. */
    skipPhases?: Array<PostProcessingPhaseTiming["name"]>
    /** M43.P1 (#656): true when the CALLER already holds the project lock
     * (indexProjectParallel's internal bounded/full pass). No re-acquire. */
    lockHeld?: boolean
  } = {},
): Promise<PostProcessingResult> {
  const _log = opts.logger ?? { log: (...args: any[]) => console.log(...args), write: (s: string) => process.stdout.write(s) }
  const skip = new Set(opts.skipPhases ?? [])

  // Requires a prior index: zero files means there is nothing to derive from.
  const rawDb = await BrainDatabase.getRawInstance(projectId)
  const fileCount = (rawDb.prepare("SELECT COUNT(*) c FROM brain_file WHERE project_id = ?").get(projectId) as any)?.c ?? 0
  if (fileCount === 0) {
    throw new Error(`no index for project ${String(projectId).slice(0, 8)} — post-processing derives from indexed symbols; run bb index first`)
  }

  // M43.P1: post-processing mutates derived data, so it takes the same
  // single-flight lock. Standalone entry points (CLI `bb index --post`, MCP
  // bb_index mode=post) acquire here; internal callers pass lockHeld=true.
  const lock = opts.lockHeld === true ? null : await acquireIndexLock(projectId, { kind: "post" })

  try {
  const start = Date.now()
  const phases: PostProcessingPhaseTiming[] = []
  const recordPhase = (name: PostProcessingPhaseTiming["name"], ms: number, outcome: PostProcessingPhaseTiming["outcome"]) => {
    phases.push({ name, ms, outcome })
  }
  let integrityHealth: number | null = null
  // IDX-023: what the relationships phase actually repaired, and what remained unbound after it.
  // Declared here so the value survives to the answer even when the phase fails (0 repaired is a
  // measured fact, not a missing one).
  let repairedEdges = 0
  let unresolvedAfterResolve = 0

  // Phase heartbeat: a phase that runs for tens of seconds must never look hung.
  // Every 5s it says the phase is still alive and for how long; the interval is
  // cleared on both success and failure, so it cannot outlive the phase.
  const withHeartbeat = async <T>(label: string, fn: () => Promise<T>): Promise<T> => {
    const started = Date.now()
    const timer = setInterval(() => {
      _log.log(`        … ${label} still running (${Math.round((Date.now() - started) / 1000)}s)`)
    }, 5000)
    try {
      return await fn()
    } finally {
      clearInterval(timer)
    }
  }

  try {
    _log.log("  [1/10] resolving cross-file relationships…")
    let _t = Date.now()
    // ── IDX-023: THE REPAIR THE RELATIONSHIPS PHASE DOES WAS INVISIBLE TO ITS CALLER ──────────
    //
    // `mode:"post"` exists precisely to REMEDIATE a stale derived surface, so "did it repair
    // anything" is the question a caller runs it to answer. Every arm below computes its own
    // count and hands it to `_log.log` — and the MCP handler passes a SILENT logger
    // (`{ log: () => {}, write: () => {} }`) to keep stdout clean for JSON-RPC framing. So on the
    // door an agent actually uses, all of that evidence was discarded, and a post that repaired
    // 4 edges was byte-identical to a post that repaired nothing: only `totalMs` differed, by 1 ms
    // of noise. That is the "reports how many, not what happened" shape the tool's own descriptor
    // forbids, on the one mode whose entire purpose is repair.
    //
    // MEASURED before this fix: induce staleness (detach every `target_symbol_id`), run post →
    // 4 edges repaired, answer `{phases:11, totalMs:310, integrityHealth:100}`; run post again on
    // the now-clean store → `{phases:11, totalMs:309, integrityHealth:100}`. The two answers are
    // identical in every field a caller can read.
    //
    // The number is counted ONCE, at the phase boundary, from the rows the phase actually
    // changed — not summed from the arms' own counters, because an arm can bind a row another arm
    // then re-withdraws and a sum would double-count or overstate. This is the §0.8b single
    // derivation: the store is the truth, the arms' logs are commentary. The measurable thing a
    // resolve pass CHANGES is how many stored edges carry a bound target, so that is what is
    // counted: an edge with `target_symbol_id` NULL is one the index could not resolve, and the
    // delta across the phase is exactly what this run repaired.
    const unboundBeforeRelationships = Number(
      (rawDb
        .prepare(
          "SELECT COUNT(*) AS c FROM brain_relationship WHERE project_id = ? AND target_symbol_id IS NULL AND target_external IS NOT NULL",
        )
        .get(projectId) as any)?.c ?? 0,
    )
    try {
      const relStats = await withHeartbeat("cross-file resolution", () => resolveRelationships(projectId))
      // ── r1 SCOPING MUST RUN HERE, AFTER THE NAME PASS, NOT IN `storeResults` ──────────────
      //
      // It shipped wired into `storeResults` (line ~8006) and was therefore a NO-OP in the
      // product while being correct as a function. `storeResults` runs FIRST and creates no row
      // carrying `bindingBasis: r1-qualified-name`; strategy 1 writes every one of them later,
      // inside `resolveRelationships`. So the refusal scanned a table whose population did not
      // exist yet, withdrew 0, and the bindings it was meant to refuse were written immediately
      // afterwards and never revisited.
      //
      // MEASURED by the javascript lane, which called the function directly and compared it to
      // two real `bb index --force` runs: direct call on the lodash store scanned 21,039 and
      // withdrew 16,475 (resolved 22,345 -> 5,870), while both pipeline runs left resolved at
      // 22,345 with zero rows carrying the pass's own marker. Across all four of its stores, NOT
      // ONE row carried `refused-r1-bare-leaf-unscoped`: it had never run.
      //
      // This is Hazard 5's sibling. That bug made the pass scan 16% of its population; this one
      // made it scan a population that did not exist. Both hand back a confident clean zero that
      // reads as success.
      // BASH COMMAND-SUBSTITUTION REFUSAL. `$(cmd)` and backticks invoke a COMMAND, never a
      // variable, so a row binding a reference inside a substitution to a shell VARIABLE symbol
      // cannot be correct. Measured by the bash lane: consul 8 -> 0 wrong calls, nomad 6 -> 0,
      // with 1,490 function-bound calls untouched.
      //
      // It derives the project root from `brain_file` (absolute `path` vs relative
      // `relative_path`) because a post-processing caller has a handle and a project id, not a
      // corpus path - and when the root cannot be derived it withdraws NOTHING rather than
      // guessing. That fail-closed default is the right one and is why this is safe to wire
      // unconditionally; it costs one query on non-bash projects.
      try {
        const bashSub = applyBashCommandSubstitutionRefusal(rawDb as any, projectId)
        if (bashSub.withdrawn > 0) {
          _log.log(`        bash command-substitution: withdrew ${bashSub.withdrawn} of ${bashSub.scanned}`)
        }
      } catch (bashErr: any) {
        log.warn("bash command-substitution refusal failed", { error: bashErr?.message })
      }
      // GO QUALIFIED-EXTERNAL REFUSAL. The go lane found that `refuteGoBinding` in
      // `go-package-locality.ts` ALREADY returns `qualified-by-external-import` for this shape,
      // and that NOTHING in src/ or script/ imported that module - the correct predicate was
      // tested, committed, and unreachable. The wired locality pass skips every expression
      // containing a dot ("decided by the qualifier's import path and belongs to a different
      // rule"), and that rule was never written. This supplies the missing half.
      //
      // MEASURED end-to-end on the lane's complete store: 75 withdrawn, WRONG 188 -> 120,
      // verifiedOK 12,887 -> 12,887 (zero correct bindings lost).
      try {
        const gmeta = rawDb
          .prepare("SELECT key, value FROM brain_project_meta WHERE project_id = ? AND key IN ('go_module_path','go_module_dir')")
          .all(projectId) as Array<{ key: string; value: string }>
        const gmPath = gmeta.find((r) => r.key === "go_module_path")?.value ?? ""
        const gmDir = gmeta.find((r) => r.key === "go_module_dir")?.value ?? ""
        if (gmPath.length > 0) {
          const moduleIdentity = { modulePath: gmPath, moduleDir: gmDir }
          const goQual = withdrawQualifiedExternalBindings(
            rawDb as any,
            projectId,
            (importPath: string) => goPackageDirForSpecifier(importPath, moduleIdentity),
          )
          if (goQual.withdrawn > 0) {
            _log.log(`        go qualified-external: withdrew ${goQual.withdrawn} of ${goQual.scanned}`)
          }
          // The other half of the same defect: an IN-MODULE qualifier naming the WRONG package.
          // Same rule, different branch. Measured together with the guard above by the lanego
          // lane on its complete store: 132 withdrawn total (75 external + 57 wrong-package),
          // WRONG 188 -> 63, verifiedOK 12,887 -> 12,887, zero correct bindings lost.
          const goPkg = withdrawQualifiedWrongPackageBindings(
            rawDb as any,
            projectId,
            (importPath: string) => goPackageDirForSpecifier(importPath, moduleIdentity),
          )
          if (goPkg.withdrawn > 0) {
            _log.log(`        go wrong-package qualifier: withdrew ${goPkg.withdrawn} of ${goPkg.scanned}`)
          }
          // THE THIRD ARM — the one `refuteGoBinding` already COMPUTED and both guards above threw
          // away. That function returns `bare-callee-outside-its-package` as a reason, but neither
          // wired arm had a branch for it, so the reason fell through to `noProof` and the row kept
          // a binding Go's scoping forbids.
          //
          // MEASURED by the lanego lane on two complete stores, identical snapshots, --language go:
          //   consul  5,156 withdrawn   WRONG 7.75% -> 4.97%   verifiedOK 119,529 -> 119,529
          //   nomad   5,384 withdrawn   WRONG 7.22% -> 3.63%   verifiedOK  94,468 ->  94,468
          // verifiedOK delta is 0 on BOTH — this removes only wrong bindings, proven by the fact
          // that the correct count does not move when the guard is applied and restored.
          //
          // Source-confirmed: agent/featuregate/store_test.go:20 `store.Publish(...)` bound to
          // acl/MockAuthorizer.go:234 `func (m *MockAuthorizer) Snapshot(...)` — while `Snapshot`
          // is declared in the caller's OWN package at featuregate/store.go:34. The leaf name was
          // matched to a same-named METHOD in another package.
          //
          // Two different module layouts (consul and nomad) agree within 0.53 points, so the rule is
          // structural rather than corpus-specific. Idempotent: a second run withdraws 0.
          const goBare = withdrawGoBareCalleeBindings(
            rawDb as any,
            projectId,
            (importPath: string) => goPackageDirForSpecifier(importPath, moduleIdentity),
          )
          if (goBare.withdrawn > 0) {
            _log.log(`        go bare-name-other-package: withdrew ${goBare.withdrawn} of ${goBare.scanned}`)
          }
          // THE FOURTH ARM — a qualified reference whose QUALIFIER is an EXTERNAL import is a
          // DECLARED DEPENDENCY, not a resolution failure. `http.Client` in a file with
          // `import "net/http"` names a symbol the corpus does not contain and never will; leaving
          // it as a bare unresolved row makes it indistinguishable from a resolver miss and inflates
          // the GAP with rows that were correctly unresolved all along. This re-labels it
          // `declared-external` with an `externalProvenance`, so the gap counts only what nobody has
          // explained. Fails closed: no one-dot expression recorded -> left alone.
          const goExt = applyGoQualifierExternalDeclaration(rawDb as any, projectId)
          if (goExt.declared > 0) {
            _log.log(
              `        go qualifier-external: declared ${goExt.declared} external of ${goExt.scanned} scanned ` +
                `(not-an-import ${goExt.notAnImport}, ambiguous ${goExt.ambiguousImport}, shadowed ${goExt.shadowed})`,
            )
          }
          // THE FIFTH ARM — the import edge itself. An `imports` row's target is a module PATH, and
          // `goImportExternality` already decided where that path lives against the project's own
          // go.mod, writing the verdict to `brain_import.is_external`. The relationship row never
          // received it, so an import the module file places OUTSIDE the module sat unexplained and
          // was counted as a resolution failure.
          //
          // MEASURED on the nomad whole-store: Go-source `imports` GAP 8,498 = 3,379 outside the
          // module (every one already carrying `brain_import.is_external = 1`) + 5,119 INSIDE it.
          // Only the first class is declared here. The second is a PACKAGE — every `.go` file in one
          // directory — and the store has no package entity (2,185 per-file `module` symbols across
          // 271 directories), so binding it to one of a directory's file symbols would be an
          // arbitrary pick among peers presented as a resolution. Those rows stay in the GAP and are
          // reported as a structural class rather than a resolver miss.
          const goImpExt = applyGoImportExternalDeclaration(rawDb as any, projectId, gmPath)
          if (goImpExt.declared > 0) {
            _log.log(
              `        go import-external: declared ${goImpExt.declared} external of ${goImpExt.scanned} scanned ` +
                `(in-module-package ${goImpExt.inModulePackage}, no-proof ${goImpExt.noProof})`,
            )
          }
          // ── THE IN-MODULE PACKAGE IMPORT: A DISPOSITION, NOT A GUESS ────────────────────────
          //
          // A Go import names a DIRECTORY, and every .go file in it is an equally valid candidate,
          // so binding one would be an arbitrary pick among peers presented as a resolution. Those
          // 5,119 rows were left as a "structural class" in prose — which under criterion 2 is still
          // a BUG, because an unresolved edge with no bindingPolicy is exactly what it forbids.
          //
          // Two decision points, both measured:
          //
          // 1. THE SPELLING IS `refused-`, NOT `declared-external`. These packages are INSIDE the
          //    project's own module, so external is false on the merits — and it would raise coverage
          //    by 0.73 points (36.26% -> 36.99%) WITHOUT resolving a single row, by shrinking the
          //    `edges - external` denominator. A refusal keeps every number where it belongs.
          //
          // 2. LANGUAGE-SCOPED TO GO, deliberately. Java/Kotlin/C#/Python imports also name a package,
          //    but each has its own evidence channel (java's brain_import proof, c#'s namespace
          //    comparison) and this campaign has been burned four times by one language's rule
          //    applied to fifty.
          //
          // MEASURED on nomad: 5,119 scanned, 5,119 disposed, 0 skipped for a missing package dir,
          // idempotent. imports GAP 5,119 -> 0; coverage 36.26% -> 35.96%, i.e. it FELL, because
          // refusing is not resolving and the honest direction is down.
          const goPkgDisp = applyGoImportPackageDisposition(rawDb as any, projectId, gmPath)
          if (goPkgDisp.disposed > 0) {
            _log.log(
              `        go in-module package imports: disposed ${goPkgDisp.disposed} of ${goPkgDisp.scanned} ` +
                `(no-package-dir ${goPkgDisp.noPackageDir}, already-decided ${goPkgDisp.alreadyDecided})`,
            )
          }
        }
      } catch (goQualErr: any) {
        log.warn("go qualified-external refusal failed", { error: goQualErr?.message })
      }
      /**
       * ── GO: A METHOD PROMOTED FROM A STANDARD-LIBRARY TYPE IS EXTERNAL ────────────────────────
       *
       * Runs beside the package disposition because both answer "is this declaration inside the
       * corpus?" — one by import path, this one by RECEIVER TYPE.
       *
       * The per-row proof is the field's DECLARED TYPE in the store, not a name list:
       *     `n.c.configLock.Unlock` -> field `configLock` -> declared `sync.Mutex`
       *     -> `Unlock` is promoted from a stdlib type, outside the corpus by construction.
       * MEASURED at source: `.corpus/nomad/client/client.go:155` declares `configLock sync.Mutex`.
       *
       * The receiver-type test was proposed as the fleet-wide answer and this lane's own join
       * killed that: **0 of go's 8,682 GAP rows name a leaf declared anywhere in the store**, so a
       * receiver-type COLUMN would move zero rows. What this pass does is different — it uses the
       * type the store ALREADY records on the field to classify rows whose targets live outside the
       * corpus entirely.
       *
       * Verdicts, and the one it refuses: 1,252 stdlib_promoted (declare) · 77 local_type (refuse
       * with a named policy) · 41 field-not-stdlib (name it, neither verdict applies) · 111 with no
       * recorded expression stay in GAP as ANALYZER DEBT, because no disposition is honest without
       * the shape. The census claimed 1,440; the proof says 1,252, and the 188-row difference is
       * the price of replacing a name with a proof.
       */
      try {
        const goStdlib = applyGoStdlibPromotedMethods(rawDb as any, projectId)
        if (goStdlib.declared > 0 || goStdlib.refusedLocalType > 0) {
          _log.log(
            `        go stdlib-promoted methods: declared ${goStdlib.declared}, refused local-type ` +
              `${goStdlib.refusedLocalType}, field-not-stdlib ${goStdlib.fieldNotStdlib}, ` +
              `unresolved(analyzer debt) ${goStdlib.unresolved}`,
          )
        }
      } catch (goStdlibErr: any) {
        log.warn("go stdlib promoted methods failed", { error: goStdlibErr?.message })
      }
      /**
       * ── ELIXIR: `call/2` AND `init/1` ARE GENERATED BY `use`, SO NO SYMBOL EXISTS ──────────────
       *
       * Elixir's Plug behaviour requires a module to export `init/1` and `call/2`. A module written
       * as `defmodule Sample do; use Plug.Builder; def fun(...) ... end` defines both BY MACRO
       * EXPANSION — there is no `def call` in the source, so the analyzer cannot emit a symbol and a
       * caller writing `Sample.call(conn, [])` has nothing to bind to however good the resolver is.
       *
       * MEASURED: of elixir's 91 GAP rows carrying a name, **12 are `call`/`init` on a module that
       * EXISTS** (call 11, init 1), and every one carries a `use <Framework>` directive recorded in
       * `brain_import`. That directive is the evidence that the callback was generated rather than
       * written — and it is why this cannot be "any unresolved `call`", a name declared 31 times in
       * this corpus that a name-only rule would swallow whole.
       *
       * DISPOSITION, NOT A BINDING: the declaration lives in the framework's macro, not the corpus,
       * so it cannot resolve to a symbol. But it is also not external in the manifest sense — the
       * framework IS a declared dependency and the call is real. The honest statement is the one
       * written: the target is a callback generated by a macro the project invokes.
       */
      try {
        const elxMacro = applyElixirMacroGeneratedCallback(rawDb as any, projectId)
        if (elxMacro.disposed > 0) {
          _log.log(
            `        elixir macro-generated callbacks: disposed ${elxMacro.disposed} of ` +
              `${elxMacro.scanned} scanned (${elxMacro.keptNoGenerator} kept: no generating use)`,
          )
        }
      } catch (elxErr: any) {
        log.warn("elixir macro-generated callback disposition failed", { error: elxErr?.message })
      }
      /**
       * ── C: THE GAP IS OUTSIDE THE CORPUS, AND THE VENDORED LIBRARIES ARE NOT OUTSIDE IT ──────
       *
       * MEASURED: C's 6,351 symbol-scoped GAP rows name NOTHING the store declares (control: the same
       * join over all 15,059 unresolved C rows finds 3,937, so it is not inert), and ZERO of them are
       * one of the project's own 2,859 macros/constants.
       *
       * THREE GUARDS, because absence alone is not externality:
       *   1. the leaf is declared NOWHERE in the store (a resolver miss, never external)
       *   2. the leaf is not one of the project's own macros/constants
       *   3. the leaf is not DECLARED in a library the corpus VENDORS under `deps/`
       *
       * Guard 3 is what my first version lacked and it declared 1,137 wrong rows: `freeReplyObject`
       * lives in `deps/hiredis/hiredis.h`, `lua_pushstring` in `deps/lua/src/lua.h` — the corpus holds
       * 560 C/H files under `deps/` and the store holds zero of them. Claiming externality asserted a
       * dependency the project does not have. The vendored set is GENERATED from the corpus tree
       * (`c-vendored-library-declarations.ts`) because those headers are never indexed and the fact
       * exists nowhere else.
       */
      try {
        const cLib = applyCLibraryExternal(rawDb as any, projectId)
        if (cLib.declared > 0) {
          _log.log(
            `        c library externals: declared ${cLib.declared} of ${cLib.scanned} ` +
              `(vendored ${cLib.refusedVendoredLibrary}, project-declared ${cLib.refusedDeclaredInStore}, ` +
              `outside-vocabulary ${cLib.notInVocabulary})`,
          )
        }
      } catch (cLibErr: any) {
        log.warn("c library external declaration failed", { error: cLibErr?.message })
      }
      /**
       * ── CPP: A TEMPLATE PARAMETER IS NOT AN EXTERNAL SYMBOL ────────────────────────────────────
       *
       * cpp's GAP passes the same decisive join as C (0 of 2,954 present, control 2,329 of 5,824) but
       * its top targets are `Char`, `OutputIt` and `FormatContext` — **fmt's own template
       * parameters**, not external symbols. `template <typename Char>` appears in 29 chrono.h heads,
       * 21 compile.h, 7 color.h; `brain_symbol` has no `template_parameter` kind at all, so the store
       * has no model for one.
       *
       * A C-style "absent ⇒ external" vocabulary would have claimed all 881 and been wrong — the same
       * class as the 1,203 vendored rows the C pass got wrong first time. **Absence is evidence of
       * nothing on its own.**
       *
       * MEASURED on a copy: 2,954 scanned, **881 disposed**, 2,073 left in GAP, edges and resolved
       * UNCHANGED (a named disposition, never a binding). The remaining 2,073 are stdlib / POSIX /
       * `<type_traits>` intrinsics and deliberately untouched — they need their own vocabulary and
       * their own ruling.
       */
      try {
        const cppTp = applyCppTemplateParameterDisposition(rawDb as any, projectId)
        if (cppTp.disposed > 0) {
          _log.log(
            `        cpp template parameters: disposed ${cppTp.disposed} of ${cppTp.scanned} scanned ` +
              `(${cppTp.notTemplateParameter} left: stdlib/other)`,
          )
        }
      } catch (cppTpErr: any) {
        log.warn("cpp template parameter disposition failed", { error: cppTpErr?.message })
      }
      // ── A DECLARATION CANNOT CONTAIN, IMPLEMENT OR EXTEND ITSELF ──────────────────────────────
      //
      // Enclosure and conformance are IRREFLEXIVE by construction: `contains` is a strict relation on
      // a syntax tree and `implements`/`extends` join two DIFFERENT types. A self-edge on those kinds
      // is a statement the language cannot make, so it refuses on impossibility.
      //
      // MEASURED on code files only (JSON/YAML sources excluded — on the C store 1,701 of 1,723
      // self-`contains` rows are json, a different question about document structure):
      //   contains    kotlin 405 (385 constructors + 20 properties) · c 21 · dart 2 · java 2 · ts 1
      //   implements  typescript 62 · swift 5 · dart 4
      //   extends     typescript 2
      //
      // The Swift 5 are all `enum Error: Swift.Error` — five local enums each conforming to a
      // PLATFORM protocol whose name collides with their own. Verified at source:
      // `ParameterEncoding.swift:247 public enum Error: Swift.Error`.
      //
      // `instantiates` IS DELIBERATELY NOT REFUSED: a factory type may construct an instance of
      // itself, and there are 1,299 of them fleet-wide. Refusing those would delete real structure.
      // Same discipline the override guard applies when it declines Scala's self-type `extends`.
      // ── PYTHON: A QUALIFIED BASE MUST NOT BIND TO A LOCAL NAMESAKE (PY-R-007) ──────────────
      //
      // `class Sub(external.Comparator)` writes `metadata.qualified = "external.Comparator"`, but
      // `target_external` is only the LEAF, so the same-file name arm binds it to a local
      // `Comparator` the base never named. `class Comparator(sqltypes.Indexable.Comparator)`
      // inside the SAME class binds to itself and would otherwise be withdrawn by the reflexive
      // guard below as a self-edge, naming the wrong reason (impossibility) instead of the true
      // one (external base); running BEFORE the reflexive refusal lets this guard withdraw it with
      // `qualified-root-names-an-external-module`.
      try {
        const pyQualRoot = deriveProjectRoot(rawDb as any, projectId)
        const pyQual = applyPythonQualifiedBaseRefusal(rawDb as any, projectId, pyQualRoot ? { corpusRoot: pyQualRoot } : {})
        if (!pyQualRoot) {
          log.warn("python qualified-base refusal skipped: corpus root could not be derived", {
            reason: describeRootFailure(rawDb as any, projectId),
          })
        } else if (pyQual.withdrawn > 0) {
          _log.log(
            `        python qualified-base: withdrew ${pyQual.withdrawn} of ${pyQual.scanned} ` +
              `(kept ${pyQual.kept}, unresolved ${pyQual.skippedUnresolved})`,
          )
        }
      } catch (pyQualErr: any) {
        log.warn("python qualified-base refusal failed", { error: pyQualErr?.message })
      }
      try {
        const refl = applyReflexiveEdgeRefusal(rawDb as any, projectId)
        if (refl.withdrawn > 0) {
          const detail = Object.entries(refl.byKind).map(([k, v]) => `${k} ${v}`).join(", ")
          _log.log(`        reflexive edges: withdrew ${refl.withdrawn} of ${refl.scanned} (${detail})`)
        }
      } catch (reflErr: any) {
        log.warn("reflexive edge refusal failed", { error: reflErr?.message })
      }
      // ── A `contains` EDGE CANNOT CROSS A FILE BOUNDARY ─────────────────────────────────────────
      //
      // `contains` asserts LEXICAL ENCLOSURE — the target is written inside the source's body — and
      // enclosure is a property of ONE file's text. Two declarations in different files are not
      // nested in one another whatever their names are, so a cross-file `contains` row is a
      // relationship the language cannot express: it refuses on impossibility, not implausibility.
      //
      // WHAT PRODUCES THEM: the resolver takes the nearest same-name declaration, and a corpus that
      // carries a declaration twice — a vendored copy, a parallel source tree, a snippet directory —
      // gives it two candidates with one name. `exposed-dao/…/CompositeEntity.kt` joins
      // `exposed-dao-r2dbc/…/CompositeEntity.kt`; `guava/…/Sets.java containsAll` joins
      // `AbstractMapBasedMultimap.java containsAll`, and that one is also production -> test.
      //
      // MEASURED cross-file `contains`, all of them currently RESOLVED:
      //   kotlin 1,370  ·  java 271  ·  c 2  ·  typescript 0  ·  go 0
      // Kotlin's 1,370 is 6.4% of its 21,368 resolved `contains` rows — a sixth of the kind's
      // resolved column, and every one sits inside the 84.0% that language reports.
      //
      // RUNS HERE because these rows resolve DURING resolution; a pass that only claims unresolved
      // rows (like the declared-external arm) can never reach them.
      //
      // REFUSES rather than rebinds to a same-file twin, deliberately: the row's target was chosen
      // by qualified name project-wide, so "the twin" is a SECOND guess about which copy was meant.
      // A refused row is one no consumer trusts; a rebound row is a claim. The twin-rebind is a
      // separate question for a lane to measure with its own falsifier.
      try {
        const xfc = applyCrossFileContainsRefusal(rawDb as any, projectId)
        if (xfc.withdrawn > 0) {
          _log.log(`        cross-file contains: withdrew ${xfc.withdrawn} of ${xfc.scanned} bound containment edges`)
        }
      } catch (xfcErr: any) {
        log.warn("cross-file contains refusal failed", { error: xfcErr?.message })
      }
      // C-FAMILY LINKAGE REFUSALS run here for the same reason as r1: they select on facts the
      // resolution pass WRITES, so they must run after it, not in `storeResults`.
      try {
        const cfs = applyCFamilyLinkageRefusal(rawDb as any, projectId)
        if (cfs.withdrawn > 0) {
          _log.log(
            `        c-family linkage: withdrew ${cfs.withdrawn} (C static ${cfs.p1CStatic}, C# private ${cfs.p2CSharpPrivate}, field-to-callable ${cfs.p3FieldToCallable})`,
          )
        }
      } catch (cfsErr: any) {
        log.warn("c-family linkage refusal failed", { error: cfsErr?.message })
      }
      try {
        const r1After = applyR1ScopingRefusal(rawDb as any, projectId)
        if (r1After.withdrawn > 0 || r1After.rebound > 0) {
          _log.log(`        r1 scoping: withdrew ${r1After.withdrawn}, rebound ${r1After.rebound}, of ${r1After.scanned} unscoped bare-leaf bindings`)
        }
      } catch (r1Err: any) {
        log.warn("r1 scoping refusal failed", { error: r1Err?.message })
      }
      // ── PYTHON: THE RECEIVER-ROOT REFUSAL, WIRED WHERE ITS POPULATION EXISTS ───────────────────
      //
      // `applyPythonReceiverRootRefusal` was written, falsified (`python-receiver-root-refusal-falsify.ts`,
      // 89 wrong rows withdrawn / 0 right rows lost on the flask store) and then NEVER CALLED from the
      // pipeline: `scripts/m14/python-receiver-root-refusal.ts --apply` was the only caller, so every
      // fresh `bb index` still carried the wrong `r1-qualified-name` bindings it exists to withdraw.
      //
      // MUST RUN AFTER `resolveRelationships` writes the `r1-qualified-name` rows (this block) and
      // BEFORE any consumer re-binds on the cleared targets. Its root comes from the store's own
      // `brain_file` paths (same derivation as `deriveRoot` in the module), so a post-processing
      // caller needs nothing but a handle and a project id; when the root cannot be derived it
      // returns zero and withdraws NOTHING (fail-closed), like the bash guard beside it.
      try {
        const pyRoot = deriveProjectRoot(rawDb as any, projectId)
        const pyRecv = applyPythonReceiverRootRefusal(rawDb as any, projectId, pyRoot ? { corpusRoot: pyRoot } : {})
        if (!pyRoot) {
          // PY-B-013: fail-closed must not be silent. The guard withdraws nothing without a root;
          // name WHY so a zero cannot be read as "the project had no wrong rows".
          log.warn("python receiver-root refusal skipped: corpus root could not be derived", {
            reason: describeRootFailure(rawDb as any, projectId),
          })
        } else if (pyRecv.withdrawn > 0) {
          _log.log(
            `        python receiver-root: withdrew ${pyRecv.withdrawn} of ${pyRecv.scanned} ` +
              `(type-mismatch ${pyRecv.withdrawnTypeMismatch}, no-class-owner ${pyRecv.withdrawnNoClassOwner}, ` +
              `unknown-receiver ${pyRecv.withdrawnUnknownReceiver}, ambiguous-receiver ${pyRecv.withdrawnAmbiguousReceiver}; kept ${pyRecv.kept})`,
          )
        } else if (pyRecv.scanned > 0) {
          _log.log(
            `        python receiver-root: examined ${pyRecv.scanned}, withdrew 0 ` +
              `(kept ${pyRecv.kept}, skipped ${pyRecv.skippedNotApplicable})`,
          )
        }
      } catch (pyRecvErr: any) {
        log.warn("python receiver-root refusal failed", { error: pyRecvErr?.message })
      }
      // ── DART: REPAIR THE ROWS THE r1 PREMISE WITHDREW ──────────────────────────────────────────
      //
      // MUST RUN IMMEDIATELY AFTER `applyR1ScopingRefusal` and BEFORE `applyJsSameFilePreference`.
      // It repairs rows that pass just withdrew, so anything that consumes those rows first would
      // see them already gone.
      //
      // WHY: the r1 scoping refusal withdraws a bare-leaf binding when no import of the source
      // reaches the target FILE, and it decides that from `brain_import.import_path` by normalising
      // the specifier to a module path. That is right for JS and Python and wrong for Dart twice
      // over — a Dart specifier is not a path (`package:flutter/widgets.dart` ->
      // `packages/flutter/lib/widgets.dart`), and a Dart library's scope is the TRANSITIVE EXPORT
      // CLOSURE of what it imports. Measured at 65,903 rows withdrawn on a premise that does not
      // hold for this language.
      //
      // WHAT THE FALSIFIER CHANGED, recorded because the lane rewrote its own header over it: the
      // repointed-target attack FAILED the rule (33.2% and 42.2% of repoints accepted), and
      // ablation showed NAME UNIQUENESS is the load-bearing requirement — uniqueness alone accepts
      // 91.8%, reachability alone 97.1%, both 89.9%. Reachability rejects only 2.0% of what
      // uniqueness accepts, because a Dart barrel closure is huge (403 files from one import). The
      // module header previously claimed the opposite and now states the measured truth. Do not
      // sell this as "reachability proves it".
      //
      // Independent evidence it is not accept-everything: a source-text-only oracle separates
      // ACCEPTED 100.0% from CONTROL 9.4% (90.6 points) and agrees on 99.6% of 67,281 rows; a
      // whole-population census finds 0 rows pointing at a file that never mentions the name.
      //
      // Idempotent — guarded on `target_symbol_id IS NULL`.
      try {
        const dartR = applyDartLibraryReachabilityRestore(rawDb as any, projectId)
        if (dartR.restored > 0) {
          _log.log(
            `        dart library reachability: restored ${dartR.restored} of ${dartR.scanned} ` +
              `(ambiguous ${dartR.ambiguous}, unresolved ${dartR.unreachable})`,
          )
        }
      } catch (dartErr: any) {
        log.warn("dart library reachability restore failed", { error: dartErr?.message })
      }
      // ── C#: THE SAME r1 PREMISE, FAILING THE SAME WAY FOR A DIFFERENT REASON ────────────────────
      //
      // MUST RUN IMMEDIATELY AFTER `applyR1ScopingRefusal` — it repairs rows that pass just
      // withdrew, so a consumer that runs first would see them already gone.
      //
      // The r1 guard proves a binding is reachable by decoding the file's import list into a MODULE
      // PATH and testing it against the target FILE's path. For C# that is a CATEGORY ERROR: a
      // `using` directive names a NAMESPACE (`Newtonsoft.Json.Serialization`), and dot->slash turns
      // it into `Newtonsoft/Json/Serialization`, which can never match a real path
      // `Src/Newtonsoft.Json/Serialization/JsonSerializer.cs`. So the guard fails on EVERY row.
      //
      // THE RATIO IS THE PROOF IT WAS NEVER WORKING: withdrew 57,152 of 57,152 — 100.0% — and
      // measured, every one of those 57,152 named a REAL project declaration (0 named nothing).
      // A guard that is right more often than wrong never produces a perfect ratio.
      //
      // THE C#-CORRECT TEST compares NAMESPACE TO NAMESPACE, which is the comparison the compiler
      // makes: a type is visible when the namespace declaring it is the file's own namespace or is
      // named by one of its `using` directives.
      //
      // TWO GUARDS keep it sound and both cost rows: (a) exactly ONE visible candidate, and (b)
      // TYPE position only — a bare `x.Trim()` resolves against the RECEIVER's type, which the row
      // does not record, so `calls` is excluded entirely. Measured after both: 6,716 restored,
      // 4,231 ambiguous, 19,449 unreachable, 26,756 excluded.
      //
      // FALSIFIED AGAINST CORPUS SOURCE, both arms: of the 3,889 restorable type-position rows,
      // 3,889 (100.00%) name the target on the row's own line; with a planted wrong name the
      // detector rejected 300/300 (0.00% false pass).
      //
      // Idempotent — guarded on the r1 marker AND `target_symbol_id IS NULL`.
      try {
        const csR1 = applyCSharpR1NamespaceReachability(rawDb as any, projectId)
        if (csR1.restored > 0) {
          _log.log(
            `        csharp r1 namespace reachability: restored ${csR1.restored} of ${csR1.scanned} ` +
              `(ambiguous ${csR1.ambiguous}, unreachable ${csR1.unreachable}, member-position ${csR1.memberPosition})`,
          )
        }
      } catch (csR1Err: any) {
        log.warn("csharp r1 namespace reachability failed", { error: csR1Err?.message })
      }
      // ── C#: A STATIC QUALIFIER IS A TYPE NAME, SO THE r1 WITHDRAWAL CAN BE UNDONE ────────────
      //
      // MUST RUN AFTER `applyCSharpR1NamespaceReachability` — that pass restores rows whose target
      // is visible by NAMESPACE, and this one restores a DISJOINT set that is visible because the
      // qualifier IS a project class. Neither can see the other's rows.
      //
      // The 26,756 `calls` rows the r1 guard withdrew are member position. A static qualifier is
      // NOT a receiver-typed call: `MathUtils.IntLength(x)` does not need the type of a value,
      // because `MathUtils` IS the type. The store records the call expression on 26,756 of 26,756
      // (100.0%), so qualifier and member are both already present and the answer is a declaration
      // lookup, not inference.
      //
      // THE 20,567 VARIABLE RECEIVERS ARE NOT TOUCHED. 20,231 of them (98.4%) have no same-file
      // symbol for the qualifier, so the store cannot say what type the receiver is. That is the
      // receiver-typing wall, documented in validation/csharp-lane/CSHARP-RECEIVER-TYPE-DESIGN.md.
      //
      // THREE GUARDS, all measured: the qualifier must name EXACTLY ONE project class (15 of 74
      // qualifier names are ambiguous), that class must declare EXACTLY ONE member of that name
      // (2,358 rows are overloaded), and the calling file must not declare a symbol of the
      // qualifier's name (8 rows shadow). 5,582 static -> 2,460 rebound.
      //
      // THIS IS A REBIND AND `resolved` MUST RISE BY EXACTLY `rebound`. Arm 3 in the external
      // module moved rows between two UNBOUND buckets and correctly did not move `resolved`; this
      // one sets `target_symbol_id`. Falsified both ways: a planted row whose expression names a
      // class that does NOT declare the member stays unbound, and every rebound row's target's
      // owner is the qualifier class (0 wrong).
      try {
        const csSQ = applyCSharpStaticQualifierRebind(rawDb as any, projectId)
        if (csSQ.rebound > 0) {
          _log.log(
            `        csharp static-qualifier rebind: rebound ${csSQ.rebound} of ${csSQ.scanned} ` +
              `(ambiguous qualifier ${csSQ.ambiguousQualifier}, overloaded member ${csSQ.overloadedMember}, ` +
              `shadowed ${csSQ.shadowedQualifier}, variable receiver ${csSQ.notAProjectClass})`,
          )
        }
      } catch (csSQErr: any) {
        log.warn("csharp static-qualifier rebind failed", { error: csSQErr?.message })
      }
      // ── C#: THE OVERLOADED STATIC MEMBERS, BY ARGUMENT COUNT READ FROM SOURCE ─────────────────
      //
      // MUST RUN AFTER `applyCSharpStaticQualifierRebind`. That pass takes calls where the class
      // declares EXACTLY ONE member of the name (2,460); this one takes the rows it had to leave
      // because the class declares MORE THAN ONE (2,358).
      //
      // === THE ONLY PASS IN THIS LANE THAT READS CORPUS SOURCE ===
      // Every other C# arm decides from the store alone. This one does not, and it is isolated in
      // its own module so that change is reviewable rather than blended in. The store records
      // `csharpCallExpression` (the callee PATH) and `brain_symbol.parameters` (per overload) but NO
      // argument count — probed explicitly, `argumentCount`/`argCount`/`arity`/`parameterCount`/
      // `args`/`argumentTypes`/`callArguments` are all present on 0 rows.
      //
      // MEASURED on the 2,358: arity recoverable from the cited line on 1,978 (83.88%); it selects
      // exactly one overload on 677 (28.71%), matches >1 on 1,300 (same arity, differ by TYPE) and
      // matches none on 1. A stricter `required <= arity <= total` rule selects the SAME 677
      // targets, which is why the discriminator is trusted.
      //
      // FALSIFIED: 677/677 cite the call expression on their own line, 677/677 point at a member
      // whose owner IS the qualifier class, and a planted row repointed to a class with no such
      // overload stays UNBOUND.
      //
      // THIS IS A REBIND, so `resolved` must rise by exactly `resolved` — assertable and asserted.
      try {
        /**
         * THE CORPUS ROOT IS DERIVED FROM THE STORE, NOT ASSUMED FROM SCOPE.
         *
         * MEASURED BUILD BLOCKER, flagged by the go lane before it could block the fleet: this call
         * referenced `projectPath`, which does not exist in `runPostProcessing` — the function takes
         * `(projectId, opts)` and nothing else. `npx tsc --noEmit` reported
         * `parallel-indexer.ts(12886): Cannot find name 'projectPath'`, and since every `npm run build`
         * typechecks first, ONE missing name in this file stopped every lane's build.
         *
         * `deriveProjectRoot` is the established convention for exactly this: it reconstructs the root
         * from `brain_file.path` minus `brain_file.relative_path`, which is the only place the absolute
         * location is recorded. Two other passes already use it for the same reason.
         *
         * If the store cannot answer, the pass is SKIPPED rather than run against a guessed root —
         * this rebind reads corpus source to recover arity, and a wrong root would read the wrong tree.
         */
        const csRoot = deriveProjectRoot(rawDb as any, projectId)
        if (!csRoot) {
          _log.log("        csharp overload arity rebind: SKIPPED (store records no absolute project root)")
        } else {
        const csAR = applyCSharpOverloadArityRebind(rawDb as any, projectId, csRoot)
        if (csAR.resolved > 0) {
          _log.log(
            `        csharp overload arity rebind: resolved ${csAR.resolved} of ${csAR.scanned} ` +
              `(ambiguous ${csAR.ambiguous}, arity unreadable ${csAR.arityUnreadable}, ` +
              `no match ${csAR.noMatch})`,
          )
        }
        }
      } catch (csARErr: any) {
        log.warn("csharp overload arity rebind failed", { error: csARErr?.message })
      }
      // ── C#: A STATIC CALL ON A BCL TYPE IS EXTERNAL BY CLOSED VOCABULARY ──────────────────────
      //
      // MUST RUN AFTER the arity rebind. `System.Math` cannot be extended by any project, so a call
      // written in static position on a framework type name, in a project that declares no such type
      // the calling file can see, has an external target rather than a failed resolution.
      //
      // BOTH REFUTATIONS ARE CARRIED PER ROW, and both were measured to fire:
      //   (A) a project TYPE of that name VISIBLE from the calling file  -> 0 rows on newtonsoft
      //   (B) the calling file declares a symbol of that spelling        -> 6 rows (Guid 1, Encoding 5)
      // Those 6 are the "color color" rule: a field/property/method named `Encoding` shadows the type
      // name in simple-name resolution, so the row must stay unresolved rather than be declared.
      //
      // MEASURED ON THE STORE: 375 candidates, 369 declared, 6 refuted, 0 visible-type refutations.
      // FALSIFIED: 369/369 cite the call expression on their own line (100.00%), and both negative
      // controls are 0 — no claimed row names a type visible to its caller, none is shadowed in its
      // own file.
      //
      // THIS IS A RELABEL, NOT A REBIND: it writes isExternalTarget, never target_symbol_id, so
      // `resolved` must NOT move. Asserted in the probe harness: dRes == 0.
      try {
        const csBcl = applyCSharpBclStaticExternal(rawDb as any, projectId)
        if (csBcl.declared > 0) {
          _log.log(
            `        csharp bcl static external: declared ${csBcl.declared} of ${csBcl.scanned} ` +
              `(visible-type refuted ${csBcl.refutedVisibleType}, shadow refuted ${csBcl.refutedShadow})`,
          )
        }
      } catch (csBclErr: any) {
        log.warn("csharp bcl static external failed", { error: csBclErr?.message })
      }
      // ── SWIFT: THE SAME r1 PREMISE, ON A LANGUAGE WITH NO IMPORTS AT ALL ────────────────────────
      //
      // MUST RUN AFTER `applyR1ScopingRefusal` and BEFORE `declareAnalyzerAssertedExternals` on both
      // index paths. Measured in that order: module-scope restores 4,651, then declare-external
      // declares 987 of the remaining 4,234.
      //
      // `applyR1ScopingRefusal` decides reachability from `brain_import.import_path` — the JS/Python
      // arm, where a file must import what it uses. A SWIFT MODULE IS ONE FLAT NAMESPACE: every file
      // sees every internal/public declaration with no import statement. Measured — the complete
      // import vocabulary of all 102 corpus files is platform modules plus the module's own name,
      // and NOT ONE names a sibling file. So the reachability test is false for every cross-file
      // Swift row, and it withdrew 9,193 rows of which 9,193 (100%) name a symbol the project
      // DECLARES. This is the same defect dart-library-reachability.ts documents for Dart: the
      // THIRD lane to find the r1 arm applied to a language whose module semantics differ.
      //
      // THE FIX REPLACES reachability-over-paths with uniqueness-over-the-MODULE. A logical member
      // is (owner_symbol_id, symbol_type) + name, because an extension may declare the same member
      // from another file and that is ONE member, not two candidates. No declaration (126) or
      // several logical members (3,716) stay withdrawn.
      //
      // `decorates` IS REFUSED BY KIND, NOT BY NAME, and that is load-bearing: an attribute is not a
      // declaration, and the project declares a real property named `available`
      // (Tests/TestLifetimes.swift:59), so a name test would bind `@available(...)` to it.
      //
      // VERIFIED against corpus text over the whole population: target name == edge spelling
      // 4,651/4,651 · name on the edge's own line 4,645/4,651 (the 6 are `super.init`, where the
      // superclass is not written on the line) · target FILE declares the name 4,651/4,651 ·
      // non-Swift targets 0 · docs/-page targets 0. Falsifier 4/4, including the load-bearing case
      // that a unique name BINDS (without it, a pass that does nothing would satisfy the refusals).
      try {
        const swiftM = applySwiftModuleScopeRestore(rawDb as any, projectId)
        if (swiftM.restored > 0) {
          _log.log(
            `        swift module scope: restored ${swiftM.restored} of ${swiftM.scanned} ` +
              `(ambiguous ${swiftM.ambiguous}, undeclared ${swiftM.undeclared}, refused-by-kind ${swiftM.refusedByKind})`,
          )
        }
      } catch (swiftErr: any) {
        log.warn("swift module scope restore failed", { error: swiftErr?.message })
      }
      // JAVA CROSS-REACTOR AND OVERRIDE-REBIND. Guard 3 refuses a Java row that binds across
      // two MAVEN REACTORS (guava ships `android/pom.xml` building its own guava as
      // 33.8.0-android, so the root and android trees are alternative builds of the same
      // classes). Guard 4 then deliberately re-binds a small set of `overrides` rows that guard 2
      // unbound but whose evidence names a PROVEN ancestor.
      //
      // ORDER IS LOAD-BEARING AND THE LANE SPECIFIED IT: guard 4 must run after guard 2 (it only
      // sees rows guard 2 unbound) and is placed here so nothing else consumes them first.
      //
      // MEASURED on the guava store: guard 3 withdraws 91,640 (root->android 87,203, android->root
      // 4,437) while keeping 320,340 same-reactor rows and HOLDING BACK 1,324 where no local twin
      // exists - impossible, but not demonstrable, so not refused. 5,303 cross-module rows within
      // one reactor survive, as do all gwt sources and targets. Guard 4 binds 45 rows.
      //
      // THE 45 IS THE HONEST NUMBER, not the 9,258 first suggested. Of the 19,354 self-edges:
      // 14,270 name a declaringType that exists in SEVERAL files (Guava nests KeySet/Entries/
      // Builder inside dozens of outer classes, so a bare type name is not an identity), 4,977
      // name no type at all, 41 have an ancestor declaring nothing or several overloads, and 21
      // name a type that is not an ancestor. Only 45 clear every bar. The lane's own first draft
      // found 141 "provable" rows, 75 of which named an ancestor existing in several files -
      // `AsMapEntries.spliterator` would have bound to an unrelated `ImmutableSortedMap.EntrySet`.
      // ── EN-4: EVERY RESOLVED ROW MUST RECORD HOW IT WAS BOUND ───────────────────────────────
      //
      // `bindingBasis` is the only stored evidence of WHICH strategy bound a row. Resolution
      // happens at four different places (the eager target lookup at insert, the first
      // strategy pass at ~7900, the instrumented pass at ~8550, and several targeted repairs),
      // and not all of them stamp it. MEASURED on elixir: before the targeted stamps, 2,115 of
      // 4,062 resolved rows had no basis; after fitting three of the four paths, 2,054 still did.
      //
      // Rather than chase every writer - the class of bug that has now cost this campaign four
      // reindexes - this backfills ONCE at the end for exactly the rows whose origin is already
      // known from the row itself:
      //
      //   · `contains` is always structural: both ends are declarations taken from the symbol loop.
      //     Elixir's 1,094 dominant case is the analyzer's own `elixir_symbol_owner_ownership`.
      //   · a row that resolved but carries no basis through ANY path was resolved structurally
      //     (the analyzer named both ends), so it is not a name guess.
      //
      // This does NOT invent a tier for genuinely ambiguous rows: it only labels rows the store
      // already knows are not the product of the deferred name strategies.
      try {
        const containsBackfill = rawDb
          .prepare(
            `UPDATE brain_relationship
                SET metadata = json_set(COALESCE(metadata,'{}'), '$.bindingBasis', 'contains-structural')
              WHERE project_id = ? AND target_symbol_id IS NOT NULL
                AND relationship_type = 'contains'
                AND json_extract(metadata, '$.bindingBasis') IS NULL`,
          )
          .run(projectId)
        const structuralBackfill = rawDb
          .prepare(
            `UPDATE brain_relationship
                SET metadata = json_set(COALESCE(metadata,'{}'), '$.bindingBasis', 'structural-declared-both-ends')
              WHERE project_id = ? AND target_symbol_id IS NOT NULL
                AND json_extract(metadata, '$.bindingBasis') IS NULL`,
          )
          .run(projectId)
        const n = Number(containsBackfill.changes || 0) + Number(structuralBackfill.changes || 0)
        if (n > 0) {
          _log.log(
            `        EN-4 bindingBasis backfill: ${containsBackfill.changes} contains + ${structuralBackfill.changes} structural`,
          )
        }
      } catch (bfErr: any) {
        log.warn("EN-4 bindingBasis backfill failed", { error: bfErr?.message })
      }
      // JAVA: `super.method(...)` CAN NEVER NAME A DECLARATION IN THE CALLING CLASS.
      //
      // A `super` receiver denotes the PARENT of the enclosing type, so a `super.foo()` bound to a
      // declaration owned by the caller's own class is wrong by definition - the declaration named
      // is the one being overridden, not the one being called. The resolver does it systematically:
      // the analyzer records `metadata.javaCallExpression` (`super.copyEntry`) but publishes only the
      // MEMBER NAME, and `r2-bare-name-same-file` then prefers the row's own file - where an override
      // has the same name as what it overrides. The same-file preference makes the wrong target the
      // NEAREST one, every time.
      //
      // MEASURED on guava: 1,237 `super.` calls bound; 1,171 point at the calling class's own owner;
      // 66 are genuine super dispatch and are kept. Verified at source in LocalCache.java (:471,
      // :489, :507) - `super.copyEntry` inside an enum constant's own `copyEntry` override.
      //
      // Corroborated by the lane's javac oracle (27,672 refs, 1,783 classes): within
      // r2-bare-name-same-file qualified-receiver calls it found 0 OK and 1,138 WRONG - 100% wrong,
      // against 3.8% for bare calls. `this.` is deliberately NOT included: it can legitimately name
      // the caller's class and 136 of its 160 same-owner bindings are correct.
      try {
        const jSuper = applyJavaSuperSelfBindingRefusal(rawDb as any, projectId)
        if (jSuper.withdrawn > 0) {
          log.info("java super self-binding refused", {
            scanned: jSuper.scanned,
            withdrawn: jSuper.withdrawn,
            kept: jSuper.kept,
          })
        }
      } catch (jSuperErr: any) {
        log.warn("java super self-binding refusal failed", { error: jSuperErr?.message })
      }

      // ── THE SAME LANGUAGE FACT, PORTABLE TO EVERY JVM LANE THAT RECORDS THE RECEIVER ────────
      //
      // `super.foo()` DENOTES THE PARENT TYPE, so it can never name a declaration owned by the
      // class containing the call. A row whose target is owned by the same owner as the source is
      // wrong BY DEFINITION — a language fact, not a heuristic.
      //
      // MEASURED on the kotlin store, complete, 1,215 files / 115,348 resolved:
      //   `super` receiver: 182 rows, of which 181 bind to the caller's OWN owner (impossible)
      //   and ONE is genuine dispatch and is KEPT - verified at source, EntityClass.kt:1236
      //   `super.all()` inside a class that inherits `all` from a parent.
      //
      // And the withdrawn rows are the textbook case, verified at source:
      //   Exceptions.kt:44  `override fun toString() = "${super.toString()}\nSQL: ..."`
      //   bound to its OWN `toString` at the same line 44. `super.` there denotes the parent's
      //   toString, so a target owned by this class cannot be it.
      //
      // WHY A SECOND MODULE RATHER THAN GENERALISING THE JAVA ONE: the java guard's marker string is
      // cited by three shipped evidence documents, and its numbers are measured and banked. Rewriting
      // it to be generic would change the population those documents describe, to gain nothing. So
      // this pass is ADDITIVE and java keeps its own; this one finds java rows already gone
      // (idempotent, like the override guard).
      //
      // `this.` is NOT refused: java measured 136 of 160 same-owner `this` bindings as CORRECT, and
      // kotlin records `this` as its own receiver kind precisely so it can be left alone.
      try {
        const sSuper = applySuperSelfBindingRefusal(rawDb as any, projectId, ["kotlin", "java", "typescript", "tsx", "python"])
        if (sSuper.scanned > 0) {
          _log.log(
            `        super self-binding: withdrew ${sSuper.withdrawn} of ${sSuper.scanned} scanned, ` +
              `${sSuper.kept} genuine dispatch kept (super cannot name the calling class)`,
          )
        }
      } catch (sSuperErr: any) {
        log.warn("super self-binding refusal failed", { error: sSuperErr?.message })
      }

      // ── THE OVERRIDE SELF-EDGE, PORTED FROM JAVA TO KOTLIN AND SCALA ────────────────────────
      //
      // An `overrides` edge whose source IS its target asserts that a method overrides itself.
      // That is impossible in every one of these languages, and it needs no language knowledge to
      // refuse - the rule is `source_symbol_id = target_symbol_id`.
      //
      // MEASURED read-only on three complete stores by the java lane, and it replays here unchanged:
      //   kotlin  2,685 of 2,685 overrides are self-edges  (100% - its ENTIRE overrides column)
      //   scala     154 of   248                          (62%)
      //   java        0 of 20,180                         (already fixed by the four java guards)
      //
      // Java withdrawing 0 is the IDEMPOTENCE check, and it is the reason this call is safe to make
      // unconditionally: the java guards already removed those rows, so a second pass finds nothing.
      //
      // SCOPE IS `overrides` ONLY, and that was checked rather than assumed: `implements` has ZERO
      // self-edges in all three stores, and scala's 4 `extends` self-edges are SELF-TYPE ANNOTATIONS
      // (`trait X { self: Y => }`), a different construct that must be kept. Widening this rule to
      // those would refuse bindings that are correct.
      //
      // The marker constant is shared with `applyJavaOverrideDeclaringTypeRebind`, which selects its
      // population by the literal string `refused-override-self-edge`. A portable guard inventing its
      // own marker would have SILENTLY DISARMED that 45-row java rebind - it would find nothing and
      // report `bound: 0` with no error anywhere. Both sides now import OVERRIDE_SELF_EDGE_POLICY.
      try {
        const ose = applyOverrideSelfEdgeRefusal(rawDb as any, projectId, ["kotlin", "scala", "java"])
        if (ose.withdrawn > 0) {
          _log.log(`        override self-edge: withdrew ${ose.withdrawn} of ${ose.scanned} (impossible: a method cannot override itself)`)
        }
      } catch (oseErr: any) {
        log.warn("override self-edge refusal failed", { error: oseErr?.message })
      }
      // SOLIDITY: a MEMBER ACCESS cannot name a bare lexical variable.
      //
      // `X.foo` resolves against X's type members (a struct field, a library function, an enum
      // member) and NEVER by lexical scope, which is what binds a bare `foo` to a local. When the
      // resolver set `isMemberReference: true` rows against `symbol_type='variable'` it crossed two
      // disjoint name spaces, and the same-file preference made it worse by picking the nearest
      // wrong target.
      //
      // MEASURED on openzeppelin-contracts: 211 such rows; 53 rebind to the unique struct field of
      // that name in the file, 158 withdraw (no field candidate exists). Verified at source against
      // five files. The control is the SYMBOL KIND: the same population bound to `property` (849),
      // `enum_member` (221), `method` (169) and `type` (47) is correct and untouched - a name-based
      // test would have destroyed 1,286 correct bindings instead of 211.
      try {
        const solGuard = applySolidityMemberVsVariableRefusal(rawDb as any, projectId)
        if (solGuard.applicable && (solGuard.withdrawn > 0 || solGuard.rebound > 0)) {
          _log.log(
            `        solidity member-vs-variable: refused ${solGuard.withdrawn} of ${solGuard.scanned}, rebound ${solGuard.rebound}`,
          )
        }
      } catch (solErr: any) {
        log.warn("solidity member-vs-variable refusal failed", { error: solErr?.message })
      }
      // JAVA GUARDS 1 AND 2, MOVED HERE FROM `storeResults` WHERE THEY WERE INERT.
      //
      // They select on `target_symbol_id`, which `storeResults` runs before resolution populates,
      // so they scanned an unbound table and withdrew ZERO on every pipeline run while their own
      // unit tests and direct calls passed. Measured on the java lane's clean rebuild: only guard 3
      // fired. Calling the same functions after resolution withholds 2,194 + 19,354.
      //
      // ORDER WITHIN JAVA IS LOAD-BEARING: guard 1 first, so the 826 cross-symbol override rows
      // keep their chance at guard 4's overload-aware rebind rather than being consumed by guard 2.
      // Guard 2 then removes the self-edges, guard 3 refuses cross-reactor rows, and guard 4 rebinds
      // the 45 whose evidence names a proven ancestor. Only guard 4's population depends on guard 2
      // having run.
      try {
        const javaImport = applyJavaStaticImportPrecedenceGuard(rawDb as any, projectId)
        if (javaImport.withdrawn > 0) {
          _log.log(
            `        java static-import precedence: withdrew ${javaImport.withdrawn} of ${javaImport.scanned} (agreed ${javaImport.agreed})`,
          )
        }
      } catch (jErr: any) {
        log.warn("java static-import precedence failed", { error: jErr?.message })
      }
      try {
        const javaOverride = applyJavaOverrideSelfEdgeRefusal(rawDb as any, projectId)
        if (javaOverride.withdrawn > 0) {
          _log.log(
            `        java override self-edge: withdrew ${javaOverride.withdrawn} of ${javaOverride.scanned} (cross-symbol ${javaOverride.crossSymbol})`,
          )
        }
      } catch (jErr: any) {
        log.warn("java override self-edge failed", { error: jErr?.message })
      }
      try {
        const jx = applyJavaCrossReactorRefusal(rawDb as any, projectId)
        if (jx.withdrawn > 0) {
          _log.log(
            `        java cross-reactor: withdrew ${jx.withdrawn} of ${jx.scanned} (same-reactor kept ${jx.sameReactor}, held back ${jx.heldNoLocalTwin})`,
          )
        }
      } catch (jxErr: any) {
        log.warn("java cross-reactor refusal failed", { error: jxErr?.message })
      }
      try {
        const jr = applyJavaOverrideDeclaringTypeRebind(rawDb as any, projectId)
        if (jr.bound > 0) {
          _log.log(
            `        java override rebind: bound ${jr.bound} (ambiguous name ${jr.refusedAmbiguousName}, unknown type ${jr.refusedUnknownType}, not-an-ancestor ${jr.refusedNotAncestor})`,
          )
        }
      } catch (jrErr: any) {
        log.warn("java override rebind failed", { error: jrErr?.message })
      }

      // ── `Foo.bar()` — A CLASS NAME AS RECEIVER NAMES THAT TYPE'S OWN MEMBER ──────────────────
      //
      // This is the largest single java defect and it was BUILT AND MEASURED BUT NEVER CALLED.
      // `src/ast/java-static-receiver-rebind.ts` existed with its own gate and nothing invoked it,
      // so the guard's benefit was in a store copy only - the pipeline never applied it. That is the
      // same failure mode as `override-self-edge-refusal.ts` earlier today: a proven module whose
      // absence is invisible because nothing logs what a missing guard did not do.
      //
      // THE DEFECT: `Foo.bar()` has a static receiver the source WROTE. The analyzer publishes the
      // bare member name `bar`, and a name-only resolver then picks whichever `bar` ranks highest -
      // frequently not `Foo`'s. The source already stated the answer and the store discarded it.
      //
      // MEASURED: 3,975 of 5,845 dotted-callee rows rebind correctly (68%), and `Foo.bar()`
      // store-wide is 9,820 rows - far more than the 1,492 the oracle sample suggested.
      //
      // RUNS AFTER the override declaring-type rebind, deliberately: that guard resolves an
      // override's declaring type, and this one resolves a static receiver. A row can be a candidate
      // for either, and the override rule is the more specific fact, so it gets first refusal.
      try {
        const jsr = applyJavaStaticReceiverRebind(rawDb as any, projectId)
        if (jsr.bound > 0 || jsr.scanned > 0) {
          _log.log(
            `        java static-receiver rebind: bound ${jsr.bound} of ${jsr.scanned} scanned ` +
              `(overload refused ${jsr.refusedOverloads}, receiver not a type ${jsr.receiverNotAType}, ` +
              `receiver ambiguous ${jsr.receiverAmbiguous}, already correct ${jsr.alreadyCorrect})`,
          )
        }
      } catch (jsrErr: any) {
        log.warn("java static-receiver rebind failed", { error: jsrErr?.message })
      }
      // ── JAVA UNTYPED-RECEIVER REFUSAL: THE LARGEST SINGLE DEFECT IN THE FLEET ────────────────
      //
      // ORDERING IS LOAD-BEARING and is why this runs AFTER the two java guards above: those two
      // handle receivers that ARE recoverable (a `super.` self-binding, a `Foo.bar()` static
      // receiver). This guard is the RESIDUAL, and placed earlier it would pre-empt them.
      //
      // THE DEFECT. The store records the full callee chain (`sequence.subSequence.toString`) and
      // then binds the LEAF by same-file name. When the receiver is the RESULT OF A CALL, its type
      // is the return type of that call — which needs a type checker the resolver does not have. So
      // the leaf is matched against whatever the calling file happens to declare.
      //
      // MEASURED on the guava store, javac constant-pool oracle, all 3,639 wrong rows classified:
      //   8,266 compared / 3,639 wrong = 44.02%
      //   this guard: 4,643 scanned, 3,662 refused
      //   after:       6,240 compared / 1,639 wrong = 26.27%
      //   paired on 6,240 rows: 0 OK->WRONG, 2,000 wrong removed for 26 OK = 98.7% precision
      //
      // IT REFUSES RATHER THAN RE-BINDS, deliberately. There is no type information to bind
      // correctly, so the honest move is to stop asserting a binding the analyzer cannot justify.
      // A wrong edge is worse than an unresolved one — the owner's rule.
      //
      // THE DISCRIMINATOR that makes it safe: when the receiver base is a VALUE the cell is 97.7%
      // wrong; when it is a TYPE NAME it is 30.2% wrong and the guard leaves it alone (that is C5,
      // the next target, where the binding is recoverable rather than refusable).
      //
      // FALSIFIED both directions at the guard's own 3,662 positions: 400 sampled and re-pointed at
      // known-wrong same-file namesakes -> GREEN caught 400/400, RED 0/400. The verdict instrument
      // is the javac constant pool; `brain_symbol` supplies the claim and never the verdict.
      try {
        const jur = applyJavaUntypedReceiverRefusal(rawDb as any, projectId)
        if (jur.scanned > 0) {
          _log.log(
            `        java untyped-receiver refusal: refused ${jur.refused} of ${jur.scanned} scanned ` +
              `(receiver is a type ${jur.receiverIsType}, no receiver ${jur.noReceiver})`,
          )
        }
      } catch (jurErr: any) {
        log.warn("java untyped-receiver refusal failed", { error: jurErr?.message })
      }
      // ── JAVA C5: a `Foo.bar(...)` bound into a file that declares NO TYPE NAMED `Foo` ─────────
      //
      // The refusal above handles the half where the receiver base is a VALUE. This handles the
      // other half: the receiver IS a type name and the binding contradicts it — `Foo.bar()` bound
      // to a `bar` living in a file that declares no `Foo`. JLS 6.5.5 scopes the qualifier of a
      // qualified invocation to a TYPE DECLARATION, so such a binding contradicts the source.
      //
      // It REBINDS rather than refuses, because the correct target usually exists: it resolves `Foo`
      // through the source's own SINGLE-TYPE IMPORT, scoped to the source's build reactor, and binds
      // only when that type declares the member EXACTLY ONCE. Several overloads -> refuse, because a
      // class name picks no overload.
      //
      // WIRING IT IS THE CHANGE, NOT WRITING IT. The module was written and measured on guava but was
      // reachable only from lane tooling — never from the resolver. A guard that binds correctly and
      // is never reached is the same defect class as the other guards this campaign built and did not
      // call. MEASURED against the guava store: 6,723 scanned, 720 rebound, 870 overloads refused,
      // and 720/720 rebinds verified to land in a file that DOES declare the receiver's type.
      try {
        const jc5 = applyJavaStaticCrossFileReceiverRebind(rawDb as any, projectId)
        if (jc5.scanned > 0) {
          _log.log(
            `        java static cross-file receiver: rebound ${jc5.bound}, refused ${jc5.refusedOverloads} ` +
              `overloads, of ${jc5.scanned} scanned (consistent ${jc5.consistent}, inherited ${jc5.inheritedMember})`,
          )
        }
      } catch (jc5Err: any) {
        log.warn("java static cross-file receiver failed", { error: jc5Err?.message })
      }
      // ── JAVA: a CALL bound to a FIELD when the same file declares a METHOD of that name ──────
      //
      // `private transient Map<K,V> delegate;` (AbstractBiMap.java:61) and
      // `protected Map<K,V> delegate() {...}` (:78) coexist, and `delegate().setValue(v)` (:331) was
      // bound to the FIELD. A bare `foo()` resolves to the method; a field is invoked only as
      // `field.apply(...)`.
      //
      // MEASURED on guava: 1,690 java calls rows target a property; 1,597 of those target files ALSO
      // declare a method of that name. Of those, 499 have exactly one same-file method (unambiguous
      // rebind) and 1,098 have several overloads.
      //
      // TWO-TIERED BY NECESSITY: the store records no argument count on the call, so choosing between
      // `delegate()` and `delegate(int)` would be a guess — those are REFUSED instead. This is
      // correctable rather than merely refusable because the receiver is irrelevant here; the mistake
      // is member KIND, not receiver typing, and the store already knows which file and owner.
      try {
        const fvm = applyJavaFieldVsMethodRebind(rawDb as any, projectId)
        if (fvm.scanned > 0) {
          _log.log(
            `        java field-vs-method: rebound ${fvm.rebound} of ${fvm.scanned} ` +
              `(overload refused ${fvm.refusedOverload}, no method ${fvm.refusedNoMethod})`,
          )
        }
      } catch (fvmErr: any) {
        log.warn("java field-vs-method rebind failed", { error: fvmErr?.message })
      }
      // ── JAVA: DECLARE THE EXTERNALS AND THE NON-DECLARATIONS THE LANE LEFT IN THE GAP ────────
      //
      // THE MEASUREMENT THAT SCOPES THIS PASS. Scoped to Java-source rows on the guava store
      // (761,976 edges), the four-way split was resolved 282,031 / external 241,124 / by_design
      // 215,427 / GAP 23,394. The DECISIVE FIRST TEST — does any GAP row name a project symbol? —
      // answered NO on all three spellings: 0 of 719 distinct targets match a project symbol by
      // qualified name, by simple name, or by leaf (case-exact). 23,394 of 23,394.
      //
      // (The first pass reported 10 leaf matches. Every one was SQL LIKE comparing case-insensitively
      // — `Test` matching the lowercase symbol `test`. The guard below re-checks case-exactly in
      // TypeScript and the answer is 0.)
      //
      // So NOT ONE of these rows was a missed resolution: the resolver had no candidate to choose
      // from. They split into two populations needing two different outcomes, and the split is a
      // LANGUAGE fact rather than a threshold:
      //   · EXTERNAL — an import path outside the project's own package space (12,866 rows; a JVM
      //     codebase imports far more than it declares), and primitive-type targets (`int`, `byte`,
      //     … — 2,826 rows; JLS §4.2 makes a primitive a keyword, so no project may declare it).
      //   · BY_DESIGN — `contains` on an `anonymous_*` container (4,316 rows; measured, 0 symbols in
      //     the whole store carry such a name, so no strategy can bind it) and reserved-keyword
      //     receivers `super`/`this`/`Outer.super` (1,681 rows; JLS §3.9 keywords are not
      //     identifiers).
      //
      // WHY IT IS A RESULT AND NOT A BUCKET-SHUFFLE, MEASURED: GAP 23,394 -> 1,705. The 1,698 rows
      // it REFUSES are `com.google.common.truth.*` / `com.google.common.jimfs.*` — separate artifacts
      // that share guava's package PREFIX, so the package-space guard declines to call a path external
      // merely because it looks local; they stay in the GAP rather than becoming a false claim. The
      // remaining 7 are `arguments` (4 `uses`, 3 `contains`) on a class-body container name.
      //
      // FALSIFIED, not merely asserted: planting a project symbol `Nullable` (whose leaf matches the
      // 1,351 `org.jspecify.annotations.Nullable` claims) drops external claims by 2,702 and raises
      // `projectKeySpace` to 2,702 on a single clean run — the guard is capable of firing and fires.
      // It never touches a BOUND row (`target_symbol_id IS NULL`), so `resolved` cannot change by
      // construction; verified unchanged at 282,031.
      try {
        const jxd = applyJavaExternalDeclaration(rawDb as any, projectId)
        if (jxd.external > 0 || jxd.byDesign > 0) {
          _log.log(
            `        java external declaration: external ${jxd.external}, by-design ${jxd.byDesign} ` +
              `of ${jxd.scanned} scanned (project key space ${jxd.projectKeySpace}, ` +
              `project package space ${jxd.projectPackageSpace}, no proof ${jxd.noProof})`,
          )
        }
      } catch (jxdErr: any) {
        log.warn("java external declaration failed", { error: jxdErr?.message })
      }
      // ORDERING: rebind FIRST, then refuse. The refusal below withdraws every property-targeted
      // call; 303 of them have a same-file function of that name and must be moved before it runs.
      try {
        const kfvm = applyKotlinFieldVsMethodRebind(rawDb as any, projectId)
        if (kfvm.scanned > 0) {
          _log.log(
            `        kotlin field-vs-method: rebound ${kfvm.rebound} of ${kfvm.scanned} ` +
              `(ambiguous ${kfvm.refusedAmbiguous})`,
          )
        }
      } catch (kfvmErr: any) {
        log.warn("kotlin field-vs-method rebind failed", { error: kfvmErr?.message })
      }
      // ── KOTLIN: A `calls` ROW BOUND TO A PROPERTY THAT CANNOT BE INVOKED ─────────────────────
      //
      // MEASURED on the Exposed corpus (1,215 files / 115,348 resolved rows): 9,026 kotlin `calls`
      // rows target a property. 304 of those properties are declared with a FUNCTION type and
      // invoking them is correct Kotlin (`val onClick: () -> Unit` is called `onClick()`), so they
      // are KEPT. The other 8,722 are declared `Boolean`, `Int?`, `String`, `DatabaseConfig`, etc.,
      // and a call to them cannot resolve — verified at source:
      //     `var distinct: Boolean`  (AbstractQuery.kt:36)  called as `distinct()`
      //     `var port: Int?`                                called as `.port(3004)`
      //
      // The discriminator is the property's DECLARED TYPE, which the store already holds in
      // `brain_symbol.return_type` — no source text is read and no regex is used. A property with
      // NO recorded type (1,932 of 8,620) is left alone: unproven is not wrong.
      //
      // It REFUSES rather than rebinding, because there is no function of that name to rebind to.
      try {
        const kpr = applyKotlinPropertyCallRefusal(rawDb as any, projectId)
        if (kpr.scanned > 0) {
          _log.log(
            `        kotlin calls-to-property refusal: withdrew ${kpr.withdrawn} of ${kpr.scanned} scanned ` +
              `(invocable kept ${kpr.invocableKept}, no type evidence ${kpr.noTypeEvidence})`,
          )
        }
      } catch (kprErr: any) {
        log.warn("kotlin calls-to-property refusal failed", { error: kprErr?.message })
      }
      // ── KOTLIN: THE TWO CLASSES THAT ARE NOT BINDING FAILURES ────────────────────────────────
      //
      // Kotlin's GAP was the fleet's anomaly: 31,502 unexamined rows against 4,189 by-design, with
      // ZERO declared-external rows. Every other lane's analyzer publishes an externality claim the
      // store can read; Kotlin's publishes none, so rows whose target is provably outside the
      // project were counted as "nobody has looked".
      //
      // MEASURED SCOPE (language-scoped ladder, `script/m14/axis-b-type-coverage.ts`):
      //     edges 144,288 · resolved 108,597 · external 0 · by-design 4,189 · GAP 31,502
      //
      // And the measurement that decides the whole design — of all 31,502 GAP rows, the number
      // whose target spelling matches ANY project symbol (by name, by qualified name, or by leaf)
      // is **0**. Not one has a candidate inside the key space, so none is a `resolved` row the
      // resolver missed: each is a reference to a declaration this project does not contain, and
      // the only open question is whether the row PROVES that.
      //
      // ORDER: the anonymous-container refusal runs FIRST because it is the one class whose target
      // is a declaration the analyzer deliberately does not publish (an object literal), and the
      // external pass must not see it — it is not an external dependency, it is an internal
      // construct with no symbol. The external pass then skips anything already carrying a policy.
      try {
        const kac = applyKotlinAnonymousContainerRefusal(rawDb as any, projectId)
        if (kac.withdrawn > 0) {
          _log.log(
            `        kotlin anonymous-container refusal: withdrew ${kac.withdrawn} of ${kac.scanned} scanned ` +
              `(not an anonymous container ${kac.notAnonymous})`,
          )
        }
      } catch (kacErr: any) {
        log.warn("kotlin anonymous-container refusal failed", { error: kacErr?.message })
      }
      // THE DECLARED-EXTERNAL ARM. Three proofs, each an import fact the store already holds and no
      // pass had read together: a NAMED IMPORT of an outside path (`import kotlin.test.Test`), a
      // DEFAULT-IMPORTED platform declaration (`String`, `isNullOrBlank`, `@Suppress`), and a
      // PLATFORM NAMESPACE PATH (`java.util.UUID`). An `imports` row whose target is an outside
      // path is the fourth.
      //
      // THE GUARD THAT MAKES IT UNREFUTABLE: a file carrying a WILDCARD import has a visibility set
      // this store cannot enumerate (an explicit star import beats Kotlin's default star import), so
      // no claim is made on the local-name proofs there. Measured exposure: 226 of 1,215 files carry
      // a wildcard and hold 16,410 of the 31,502 GAP rows — half the gap is deliberately left in the
      // GAP by that guard rather than claimed on evidence that could be false.
      //
      // It NEVER touches a bound row (`target_symbol_id IS NULL`), so `resolved` cannot change by
      // construction; it writes `declared-external`, which the contract's arithmetic reads as the
      // ── KOTLIN: DECLARE THE EXTERNALS THE ANALYZER PROVED, PER ROW ────────────────────────────
      //
      // The per-row guard, not a per-file one. A file's star imports widen what it can see, but the
      // question that decides this pass is narrower and exact: COULD A PROJECT DECLARATION BE THIS
      // TARGET? Kotlin resolves a bare name through explicit imports -> own package -> star imports
      // -> default imports, so a project declaration reached by the file's own package or any of its
      // star imports OUTRANKS the default import. That test fires 773 times on already-RESOLVED rows
      // (the positive control) and 0 times on the 15,802 candidates, so it refuses nothing it should
      // and protects everything it must.
      //
      // THE BLANKET PER-FILE GUARD WAS MEASURED WRONG and replaced: refusing to claim anything in a
      // file carrying a star import skipped 13,779 of 30,267 candidates — 45% of Kotlin's GAP — to
      // prevent a refutation that does not occur on this corpus.
      //
      // WHY THIS IS A RESULT AND NOT A BUCKET-SHUFFLE: of all 31,502 GAP rows, ZERO name a project
      // symbol by name, qualified name or leaf. Not one was a missed resolution. Kotlin emits no
      // externality claim at all, so provably-external rows were sitting in the bucket that means
      // "nobody has looked".
      try {
        const kxd = applyKotlinExternalDeclaration(rawDb as any, projectId)
        if (kxd.declared > 0) {
          _log.log(
            `        kotlin external declaration: declared ${kxd.declared} of ${kxd.scanned} scanned ` +
              `(refuted by visible project declaration ${kxd.refutedVisible}, project key space ${kxd.projectKeySpace}, ` +
              `no proof ${kxd.noProof})`,
          )
        }
      } catch (kxdErr: any) {
        log.warn("kotlin external declaration failed", { error: kxdErr?.message })
      }
      // ── KOTLIN: A `decorates` EDGE MUST NAME AN ANNOTATION, AND AN ANNOTATION IS A KIND ────────
      //
      // `decorates` asserts a declaration CARRIES an annotation, so a well-formed edge targets an
      // `annotation class`. Measured on the store: of 164 resolved `decorates` rows, 122 targeted a
      // `class`, 38 a `constructor` and 4 a `type` — ZERO an annotation, because the analyzer
      // published `annotation class` as `class` and every use then bound by NAME:
      //     @Tag   -> entity `Tag`'s constructor  (the file imports org.junit.jupiter.api.Tag)
      //     @Order -> project class `Order`       (the file imports org.junit.jupiter.api.*)
      //     @Role  -> a class `Role` in a TEST file
      //
      // THE ORDER IS THE POINT. The analyzer now maps `annotation class` to SymbolKind.Annotation;
      // BEFORE that mapping this guard refuses all 164, the 107 CORRECT ones included. The module
      // carries an INTERLOCK that returns without acting while the project holds no `annotation`
      // symbols, so a store that has not been re-indexed cannot lose its correct edges — and the
      // skip is LOGGED rather than silent, because a guard that quietly does nothing is the defect
      // this campaign has now found five times.
      try {
        const kda = applyKotlinDecoratesAnnotationGuard(rawDb as any, projectId)
        if (kda.skippedNoAnnotationKind) {
          _log.log(
            `        kotlin decorates guard: SKIPPED — this store holds no 'annotation' symbols yet ` +
              `(the kind mapping needs a re-index; refusing here would withdraw every correct edge)`,
          )
        } else if (kda.scanned > 0) {
          _log.log(
            `        kotlin decorates guard: refused ${kda.refused} of ${kda.scanned} resolved decorates rows ` +
              `(kept ${kda.keptAnnotation} rows whose target IS an annotation)`,
          )
        }
      } catch (kdaErr: any) {
        log.warn("kotlin decorates annotation guard failed", { error: kdaErr?.message })
      }
      // ── C#: DECLARE THE EXTERNALS THE ANALYZER PROVED, PER ROW ─────────────────────────────
      //
      // C# was the last top-15 language with NO STORE, so it had no coverage row at all. Measured
      // on the rebuilt store (`.corpus2/newtonsoft`, commit 52fa3ae): edges 101,831 · resolved
      // 30,135 · external 0 · by-design 58,927 · GAP 12,769.
      //
      // The zero is the anomaly. `real-csharp-analyzer.ts` writes NO `isExternalTarget` marker, so
      // a row that IS a `using System.IO;` directive — the analyzer states this in the row's own
      // `metadata.isUsingDirective = 1` — sat in INTERNAL_UNRESOLVED, the column that means
      // "nobody has looked", when the analyzer had already said what the construct was.
      //
      // THE SCOPE IS THE LANGUAGE FACT, NOT A NAME SHAPE: a C# `using` directive binds a NAMESPACE,
      // never a declaration by leaf name. So a using row whose path no project namespace declares
      // (and which is not a PARENT of one) cannot be project code. Measured: 2,071 rows carry the
      // mark, 1,892 are claimable and 179 name a namespace the project does partially contain
      // (`System.Runtime.Serialization` 124, `System.Diagnostics` 54, `System.Runtime` 1) — those
      // stay in the GAP because the namespace tree makes them genuinely ambiguous.
      //
      // FALSIFIED AGAINST SOURCE, NOT THE STORE: the corpus declares exactly three `System.*`
      // namespaces (System.Diagnostics.CodeAnalysis, System.Runtime.CompilerServices,
      // System.Runtime.Serialization.Formatters) — none of the claimed targets.
      //
      // It NEVER touches a bound row (`target_symbol_id IS NULL`), so `resolved` cannot move.
      try {
        const csx = applyCSharpExternalDeclaration(rawDb as any, projectId)
        if (csx.declared > 0) {
          _log.log(
            `        csharp external declaration: declared ${csx.declared} of ${csx.scanned} scanned ` +
              `(refuted by an exact project namespace ${csx.refutedExact}, parent-of-project ${csx.refutedParent}, ` +
              `no target ${csx.noTarget})`,
          )
        }
      } catch (csxErr: any) {
        log.warn("csharp external declaration failed", { error: csxErr?.message })
      }
      // ORDERING: the rebind runs FIRST. `applyRustFieldCallRefusal` below clears EVERY field-call
      // binding, so a row that can be moved to a real function of the same name must be moved before
      // that refusal sees it. Otherwise recoverable bindings are withdrawn with the unrecoverable ones.
      try {
        const rfvm = applyRustFieldVsMethodRebind(rawDb as any, projectId)
        if (rfvm.scanned > 0) {
          _log.log(
            `        rust field-vs-method: rebound ${rfvm.rebound} of ${rfvm.scanned} ` +
              `(ambiguous signature ${rfvm.refusedAmbiguous})`,
          )
        }
      } catch (rfvmErr: any) {
        log.warn("rust field-vs-method rebind failed", { error: rfvmErr?.message })
      }
      // ── RUST: A `calls` ROW BOUND TO A STRUCT FIELD ───────────────────────────────────────────
      //
      // `real-rust-analyzer.ts:3761` emits SymbolKind.Property for every `field_declaration` and for
      // NOTHING ELSE, so on a Rust file `symbol_type='property'` means exactly "a struct field". The
      // resolver binds `receiver.name(...)` to it, asserting a FIELD was invoked.
      //
      // MEASURED (ripgrep, 157 files): 1,811 calls rows target a property; 163 distinct fields; ZERO
      // declared with a callable field type (`fn(`, `impl Fn`, `Box<dyn Fn>`, `&dyn Fn`, `Rc<dyn Fn>`,
      // `Arc<dyn Fn>`). Confirmed at source: `col1.len()` binds to `len: usize`
      // (crates/globset/src/lib.rs:321) — that is `str::len`, not a field of another file.
      //
      // Unlike kotlin, Rust's store records NO type for these symbols (0 of 1,498 properties carry a
      // return_type), so there is no evidence to keep any of them on. The structural fact — the symbol
      // IS a field_declaration — is the evidence, and it is stronger than a missing type.
      try {
        const rfr = applyRustFieldCallRefusal(rawDb as any, projectId)
        if (rfr.scanned > 0) {
          _log.log(`        rust calls-to-field refusal: withdrew ${rfr.withdrawn} of ${rfr.scanned} scanned`)
        }
      } catch (rfrErr: any) {
        log.warn("rust calls-to-field refusal failed", { error: rfrErr?.message })
      }
      // MULTI-LANGUAGE TYPE REFUSALS: an instantiation cannot name a value (scala), and a
      // production edge cannot name a test declaration (all lanes, direction-checked).
      //
      // MEASURED by running the module against the lanes' own stores: R 572 withdrawn
      // (resolved 19,502 -> 18,930), scala 20 instantiation-of-value + 122 production-to-test
      // (resolved 14,051 -> 13,909). The R and scala instantiation figures reproduce the lane's
      // independent simulations exactly. Confirmed at source: `Swagger.scala:346` is
      // `val File = Value("file")`, so the 20 withdrawn rows assert a VALUE is constructible.
      try {
        const mlr = applyMultiLangTypeRefusals(rawDb as any, projectId)
        if (mlr.withdrawn > 0) {
          _log.log(
            `        multi-lang type refusals: withdrew ${mlr.withdrawn} (instantiation-of-value ${mlr.instantiationOfValue}, production-to-test ${mlr.productionToTest})`,
          )
        }
      } catch (mlrErr: any) {
        log.warn("multi-lang type refusals failed", { error: mlrErr?.message })
      }
      // ── A CORRECT REFUSAL IS NOT A COMPLETE OUTCOME ─────────────────────────────────────────
      //
      // `applyMultiLangTypeRefusals` withdraws any edge whose target is a declaration in a TEST
      // file, and the verdict is right about the BINDING. But it refuses and stops: on the
      // TypeScript store it withdrew 38,936 rows in one pass.
      //
      // Asking the question it does not ask — was there a better candidate? — gives 1,304 rows
      // where EXACTLY ONE production declaration of the same name exists. 796 of 865 distinct
      // refused names have a production declaration somewhere; `$clear`, `$reveal`, `map`, `keys`
      // are each declared in production (`mainThreadDiagnostics.ts`, `extHost.protocol.ts`) AND in
      // a test file. The guard refused because the row's bound target happened to be the test copy.
      //
      // The kotlin, rust and java lanes each built exactly this pass for exactly this shape, and
      // recovered 2,703 rows between them that a refusal alone would have discarded. The kotlin
      // header states the ordering rule: "This runs BEFORE the refusal... Run the other way round,
      // the refusal withdraws the recoverable rows along with the unrecoverable ones."
      //
      // HERE THE ORDER IS INVERTED, and that is the point of the difference: this pass needs the
      // refusal to have run first, because the refusal is what clears `target_symbol_id` and writes
      // the policy that identifies a refused row. Running it first would see nothing.
      //
      // ONLY UNAMBIGUOUS ROWS MOVE. 33,462 rows have several production candidates and stay
      // refused — rebinding those would be the arbitrary pick among peers this campaign exists to
      // remove — and 799 have none. Both counts are reported rather than folded into a total.
      try {
        const ptr = applyProductionToTestRebind(rawDb as any, projectId)
        if (ptr.rebound > 0) {
          _log.log(
            `        production-to-test rebind: recovered ${ptr.rebound} of ${ptr.scanned} refused ` +
              `(kept ambiguous ${ptr.keptAmbiguous}, no production candidate ${ptr.keptNoCandidate})`,
          )
        }
      } catch (ptrErr: any) {
        log.warn("production-to-test rebind failed", { error: ptrErr?.message })
      }
      // ── THE SAME COMPLETION, FOR THE NON-CODE-TARGET REFUSAL ────────────────────────────────
      //
      // `refused-non-code-target-language` withdraws a row whose BOUND target is declared in a doc
      // language. The premise is sound — a spelling appearing only in an API-doc page is not what a
      // call means — but the binder's mistake was picking the DOC symbol, and refusing the edge
      // discards a true fact along with the false one.
      //
      // MEASURED on kotlin, after the r1 fix surfaced this population:
      //     names declared in BOTH a code language and a doc language:   213
      //     names declared ONLY in a doc language (correct refusal):       17
      //     names declared ONLY in code (wrong to refuse):                  0
      // `where`, `insert`, `append`, `integer` are SQL-builder methods in `exposed-core`; the
      // binder picked the HTML API-doc page that shares the spelling.
      //
      // Same discriminator as the pass above — uniqueness of the declaration among CODE symbols —
      // and it moves 592 rows while leaving 16,734 ambiguous ones correctly refused.
      try {
        const ncr = applyNonCodeTargetRebind(rawDb as any, projectId)
        if (ncr.rebound > 0) {
          _log.log(
            `        non-code-target rebind: recovered ${ncr.rebound} of ${ncr.scanned} refused ` +
              `(kept ambiguous ${ncr.keptAmbiguous}, no code candidate ${ncr.keptNoCandidate})`,
          )
        }
      } catch (ncrErr: any) {
        log.warn("non-code-target rebind failed", { error: ncrErr?.message })
      }
      // ── GO SAME-PACKAGE REBIND — the completion of the Go width guards and the r1 gauge ──────
      //
      // A Go package is a DIRECTORY: two files in one directory share a scope, and Go has no import
      // statement between them at all. `nomad/client/acl.go` and `nomad/client/client.go` are both
      // `package client`, neither imports the other, and acl.go uses `Client` from client.go freely.
      //
      // The Go guards therefore withdraw correctly when the analyzer bound a bare name to ANOTHER
      // package's declaration, but they discard the correct same-package answer sitting beside it.
      // MEASURED on the nomad store after the r1 gauge fix: 81,509 repairable unbound Go rows, of
      // which **15,271 have exactly one declaration in the caller's own directory** — zero
      // ambiguity, so restoring them is not a guess. The other 66,238 split into 10,188 with several
      // candidates (ambiguity is never resolved by picking a winner) and 56,050 with none.
      //
      // Runs AFTER the guards and AFTER the r1 gauge, because it repairs rows they unbound; running
      // earlier would have nothing to repair. Idempotent by construction — a restored row loses its
      // withdrawal policy, so a second pass selects nothing.
      try {
        const gsr = applyGoSamePackageRebind(rawDb as any, projectId)
        if (gsr.rebound > 0) {
          _log.log(
            `        go same-package rebind: recovered ${gsr.rebound} of ${gsr.scanned} ` +
              `(kept ambiguous ${gsr.ambiguous}, no same-package candidate ${gsr.noSamePackageCandidate})`,
          )
        }
      } catch (gsrErr: any) {
        log.warn("go same-package rebind failed", { error: gsrErr?.message })
      }
      // ── GO EXTERNAL-QUALIFIER DISPOSITION — a refusal that read as "unknown" for a provable case ──
      //
      // The qualified binder matches a qualifier against the calling file's INTERNAL imports
      // (`is_external = 0` by construction — it exists to bind to a declaration this project holds).
      // An EXTERNAL package qualifier can therefore never match, and the row is refused as
      // `refused-unvalidated-qualifier` — a policy that reads as "we could not check the qualifier"
      // when the file's own import statement proves exactly what it is.
      //
      // MEASURED on the nomad store: of 49,574 such rows, 43,612 correctly match no internal AND no
      // external import (a variable or unknown qualifier — the refusal is honest and they STAY in the
      // gap), and 5,962 name an external package: shoenig/test/must 2,631, testify/require 1,721,
      // testify/assert 261, hashicorp/go-memdb 219. Verified at source (client_test.go:48 imports
      // testify/require). Those become declared-external on the import edge, which is the same proof
      // shape as the stdlib arm and the import arm — no project declaration is fabricated.
      try {
        const geq = applyGoExternalQualifierDisposition(rawDb as any, projectId)
        if (geq.disposed > 0) {
          _log.log(
            `        go external-qualifier: declared ${geq.disposed} of ${geq.scanned} ` +
              `(kept honest refusals ${geq.noExternalQualifier}, internal-qualified ${geq.internalQualifier})`,
          )
        }
      } catch (geqErr: any) {
        log.warn("go external-qualifier disposition failed", { error: geqErr?.message })
      }
      // ── GO FIELD-TYPE EXTERNAL — the field's DECLARED TYPE names a package outside the project ──
      //
      // 2,015 unbound selector rows have a receiver that IS a declared field, so
      // `brain_symbol.return_type` already holds its type. The stdlib arm consumes that evidence only
      // when the type's package is a STANDARD-LIBRARY top-level; everything else it declines, and no
      // other pass looked. MEASURED on the nomad store: 165 of them name a package the CALLING FILE
      // imports from outside the project — 78 standard-library sub-package (`net/rpc`, `os/exec`,
      // `crypto/x509`), 87 third-party module (`google.golang.org/grpc`, `hashicorp/raft`).
      //
      // The proof chain, visible in three file:line references:
      //     client/rpc.go:42      c.rpcServer.ServeRequest(codec)
      //     client/client.go:269  rpcServer     *rpc.Server
      //     client/rpc.go:10      "net/rpc"
      // Every link is store data. Ambiguity is refused: 1,660 rows whose field name has more than one
      // declared type are left alone, never resolved by picking a winner.
      //
      // THE TWO CLAIMS STAY DISTINGUISHABLE. `brain_import.is_external=1` means "outside this
      // project", which INCLUDES the standard library's sub-packages; those are Go's own library, not
      // a third-party dependency, and a reader must be able to tell which a row carries. So the policy
      // value stays the registered `declared-external` (a novel string would trip
      // `unregisteredPolicySql()`, the very drift detector this lane reported as a defect) and the
      // claim lives in `externalClaimKind` + a distinct `externalProvenance`.
      try {
        const gfe = applyGoFieldTypeExternal(rawDb as any, projectId)
        if (gfe.disposedStdlibSub + gfe.disposedThirdParty > 0) {
          _log.log(
            `        go field-type external: stdlib-sub ${gfe.disposedStdlibSub}, third-party ${gfe.disposedThirdParty} ` +
              `(kept ambiguous ${gfe.ambiguousFieldType}, no import proof ${gfe.noImportProof})`,
          )
        }
      } catch (gfeErr: any) {
        log.warn("go field-type external failed", { error: gfeErr?.message })
      }
      // TYPESCRIPT i13 SCOPING REFUSAL. A TypeScript module is CLOSED: a cross-file reference is
      // legal only if the source file can REACH the target's module - by importing it, by
      // importing a barrel that re-exports it, by a namespace alias that resolves to it, or
      // because the name is ambient. When none hold, the file cannot name that declaration.
      //
      // This is the lane's measurement that i13-ranked, not r1, is the larger source of wrong TS
      // bindings (r1 320 references, i13 624). MEASURED by running it on the 1,215,428-row
      // vscode-complete store: 376 withdrawn of 32,508 scanned. It fails closed - if the corpus
      // root cannot be derived from `brain_file` it withdraws NOTHING - so it is safe to call
      // unconditionally and costs one query on projects with no TypeScript.
      try {
        const tsI13 = applyI13ScopingRefusal(rawDb as any, projectId)
        if (tsI13.withdrawn > 0) {
          _log.log(`        typescript i13 scoping: withdrew ${tsI13.withdrawn} of ${tsI13.scanned}`)
        }
      } catch (tsErr: any) {
        log.warn("typescript i13 scoping refusal failed", { error: tsErr?.message })
      }
      // JS SAME-FILE PREFERENCE RUNS AFTER THE r1 REFUSAL, DELIBERATELY, and the order is
      // load-bearing: r1 only ever UNBINDS - it answers "this target is wrong", never "here is
      // the right one". A row r1 withdrew may still have a same-file declaration that IS the
      // correct answer, so this pass must be able to SEE those withdrawals. Measured by the
      // javascript lane: 450 of moment's rebinds and 321 of express's came from rows r1 had
      // withdrawn, and every one was correct (WRONG unchanged on both corpora).
      //
      // JS SAME-FILE PREFERENCE. A bare identifier in a CommonJS module cannot mean another
      // module's non-exported declaration, so a same-file declaration is the only candidate -
      // unrefutable, not merely preferred. It repairs BOTH bound-cross-file rows AND rows the r1
      // refusal correctly withdrew while a real same-file answer existed (r1 only ever UNBINDS;
      // it answers "this target is wrong", never "here is the right one").
      //
      // MEASURED by the lane on its three surviving corpora: 821 rows rebound, and the number of
      // NEW wrong rows is zero on every one of them (moment OK 5,455->5,905 WRONG 297->297;
      // lodash 666->702 / 152->152; express 587->925 / 62->62). Its seeded falsification shows
      // the ambiguity guard bites (a second declaration blocks the rebind) and a control that
      // still rebinds the unique cases.
      // ── THE IMPORT IS THE EVIDENCE, AND NOBODY READ IT ────────────────────────────────────────
      //
      // `applyJsImportProvableRebind` was built, gated and measured, and NEVER CALLED — the third
      // guard today in that condition (see S-7). A file writes `import { get } from './get-set'` and
      // later calls `get(...)`; `brain_import` records `imported_name='get'` WITH
      // `resolved_symbol_id=<the exact symbol>`, and the `calls`/`uses` row for `get` sat unbound
      // because the name pass never consults the file's own resolved import table.
      //
      // MEASURED on four corpora by the javascript lane: 18 moment + 18 express + 0 lodash rows in
      // exactly this shape. Small — and it is evidence rather than inference, which is the point:
      // the target is the exact symbol id the import resolver already recorded, not a name match.
      //
      // RUNS BEFORE `applyJsSameFilePreference`, DELIBERATELY, and the ordering is load-bearing:
      // the two passes can both claim a row where a file imports a name AND declares it. Lexical
      // scope says the LOCAL declaration wins, that case belongs to the same-file preference, and
      // this pass refuses it itself (it will not bind when the name is shadowed by a local
      // declaration). Running it first means the more specific import fact is applied before the
      // same-file heuristic can pick a nearer file by rank.
      // ── BINDING-RESOLUTION PASS WIRED: namespace / default / CommonJS members ──────────────
      //
      // `src/ast/binding-resolution.ts` (with `buildBindingIndex`) resolves a row whose file's
      // OWN import clause proves the target module. It covers the shapes the name model cannot:
      // `import * as ns from './m'` → `ns.member()`, `import utils from './m'` → `utils.member()`,
      // `const r = require('./m')` → `r.member()`. The analyzer stamps every unknown-type receiver
      // `withdrawn-unproven-receiver` (the right withdrawal — the receiver's TYPE is unknown), and
      // this pass then resolves the member through the IMPORT that IS proven.
      //
      // MEASURED on a 3-file fixture before the wire: `ns.isFunction(x)` and `utils.isFunction(x)`
      // were both `withdrawn-unproven-receiver`, target NULL, though the import named `./utils`
      // and `utils` exports `isFunction`. After the wire both bind to `utils.ts:isFunction`.
      //
      // Scoped to the JavaScript/TypeScript FAMILY languages: the index and planner read JS/TS
      // import shapes (namespace / default / require) and must not rewrite another lane's rows.
      // `vue` is included (round 5, TS-R-060): a Vue SFC's script block is delegated to the TS
      // analyzer (`sfcDelegated`), its rows live on the `.vue` file, and the file's own
      // `brain_import` rows use the same specifier shapes. Leaving `vue` out of this list left
      // every SFC import bind unresolved — measured on the fresh element-plus store: 13,151
      // vue-source rows unbound, 1,008 vue files with 7,006 calls at only 1,207 resolved.
      //
      // ── THIS ORDER IS LOAD-BEARING: owner channel FIRST, binding-resolution SECOND (JA-B03) ──
      //
      // The owner channel runs inside `resolveRelationships` above (`claimOwnerCarryingTargets`
      // at its two sites), BEFORE this block. Its FIRST statement is a set-based withdrawal of
      // every row carrying `javascriptUnresolvedReceiver`/`typescriptUnresolvedReceiver`/
      // `phpMemberReference` — and that withdrawal has NO `target_symbol_id` test, so it NULLs
      // even a row that a previous pass had bound. Measured on a two-file fixture
      // (`main.js` with `import * as ns from './lib.js'; ns.get(); ns.put()` + `f(obj){obj.get()}`),
      // with the store reset and the two passes run in reverse:
      //     binding-resolution FIRST → attached 3 (g, h, i → lib.js)
      //     owner claim SECOND     → withdrew 3: h and i (namespace members) went back to NULL
      //     final state: only `g` (bare `get()`) stayed bound
      // In the shipped order the owner claim withdraws the unproven-receiver rows, and this block
      // then rebinds the ones the IMPORT proves (`ns.get` → `lib.js:get`, `ns.put` → `lib.js:put`,
      // basis `import-namespace`), while a member call whose receiver is NOT an import binding is
      // refused by the planner's `if (receiver) continue` guard (binding-resolution.ts) and stays
      // `withdrawn-unproven-receiver` — measured: `obj.get()` stays NULL, `ns.get()` resolves.
      // A `--post` re-run on the same store is idempotent: the owner withdrawal NULLs h/i and this
      // block re-attaches both (verified by a full `index --post` + read-back).
      // DO NOT "fix" this by moving this block before the owner claim: that measured to LOSE the
      // namespace-member bindings. (JA-B02, the member-call misbinding this ordering used to
      // expose, was fixed in the planner by the receiver guard, not by reordering.)
      try {
        const bindingIndex = buildBindingIndex(rawDb as any, projectId)
        const bound = resolveImportBoundTargets(rawDb as any, projectId, {
          index: bindingIndex.index,
          languages: ["javascript", "jsx", "typescript", "tsx", "vue", "python"],
        })
        if (bound.attached + bound.corrected > 0) {
          _log.log(
            `        import-bound binding resolution: attached ${bound.attached}, corrected ${bound.corrected} ` +
              `of ${bound.scanned} scanned (${bound.importBindings} import bindings in the index)`,
          )
        }
      } catch (brErr: any) {
        log.warn("import-bound binding resolution failed", { error: brErr?.message })
      }
      try {
        const jsImp = applyJsImportProvableRebind(rawDb as any, projectId)
        if (jsImp.rebound > 0) {
          _log.log(`        js import-provable rebind: rebound ${jsImp.rebound} of ${jsImp.scanned}`)
        }
      } catch (jsImpErr: any) {
        log.warn("js import-provable rebind failed", { error: jsImpErr?.message })
      }
      try {
        const jsSame = applyJsSameFilePreference(rawDb as any, projectId)
        if (jsSame.rebound > 0) {
          _log.log(`        js same-file preference: rebound ${jsSame.rebound} of ${jsSame.scanned}`)
        }
      } catch (jsErr: any) {
        log.warn("js same-file preference failed", { error: jsErr?.message })
      }
      // JS FILE-LEVEL SAME-FILE REBIND. `applyJsSameFilePreference` joins on
      // `source_symbol_id` (only symbol-scoped rows), so the whole FILE-LEVEL population
      // (`source_symbol_id IS NULL`) was structurally invisible to it — measured on the React
      // store as 19,336 of 20,023 wrong bindings (12,704 provably fixable by the same-file
      // proof). This pass closes exactly that half, with the same proof and guards: the row id
      // anchors the source file, the file declares the name exactly once, the name is not
      // import-bound there, the spelling is a bare identifier, and a reachable current target
      // is left alone. Runs AFTER `applyJsSameFilePreference` so it only sees what that pass
      // (and the name/r1 passes) left behind; it never re-points a symbol-scoped row.
      try {
        const jsFileLevel = applyJsFileLevelSameFileRebind(rawDb as any, projectId)
        if (jsFileLevel.rebound > 0) {
          _log.log(
            `        js file-level same-file rebind: rebound ${jsFileLevel.rebound} of ${jsFileLevel.scanned} scanned ` +
              `(ambiguous ${jsFileLevel.ambiguous}, import-bound ${jsFileLevel.importBound})`,
          )
        }
      } catch (jsFlErr: any) {
        log.warn("js file-level same-file rebind failed", { error: jsFlErr?.message })
      }
      // The same structural-referent arm the bounded path runs. Runs AFTER the name pass so it only
      // fills rows no name arm could reach (a document symbol is named by a PATH, which no other
      // lane declares).
      applyMarkdownStructuralReferents(rawDb as any, projectId, _log)
      // The file-claim arm: an edge whose analyzer statted the project file it names
      // (`metadata.importProjectFile`) is bound to that file's identity symbol. It is a
      // DIFFERENT reach than the name arms and than the markdown arm: a claim can point at any
      // language's file, and the row is otherwise unreachable because a path is not a name.
      applyFileClaimResolution(rawDb as any, projectId, _log)
      /**
       * ── TYPESCRIPT: THE GAP IS UNDECLARED EXTERNALITY, AND THE VOCABULARY IS SHIPPED ──────────
       *
       * Runs BEFORE `declareAnalyzerAssertedExternals` because both answer the same question — "is
       * this row reachable by anything in the project?" — and this arm has the stronger evidence:
       * a name that the project's OWN shipped `typescript/lib/*.d.ts` declares is external by
       * construction, not by assertion.
       *
       * MEASURED on the typescript store: the decisive join returns **0 of 6,947 by every spelling**
       * (exact, qualified_name, leaf-segment) — no name-matching resolver can find these, the GO
       * answer rather than the C# one. **3,150 of them name something a `lib.*.d.ts` declares**
       * (`WheelEvent`, `Navigator`, `Date.now`), which is undeclared externality; the vocabulary is
       * DERIVED at call time from the shipped files (1,922 names) and every claim cites one.
       *
       * TWO THINGS THIS PASS GETS RIGHT THAT A NAME TEST DOES NOT:
       *  1. Name-absence is NOT externality proof. `ISessionFileDiff` and `ProtocolURI` look like
       *     project names and ARE project code (`X as Alias`). Declaring those external would be the
       *     false-claim defect, so the vocabulary test is used, never the absence test.
       *  2. The shadow test is FILE-SCOPE, not project-wide. A project-wide test refuted
       *     `Date.getTime` because an unrelated file declares a symbol called `Date`, and a global is
       *     shadowed by a LOCAL declaration. File-scope costs 1,018 rows and that cost is the price
       *     of the claim being true.
       */
      // TYPESCRIPT ALIAS REBIND, WIRED INTO THE INDEXER (TS-R-001).
      //
      // It existed and was gated only in `script/apply-guards.ts` — a standalone script `bb index`
      // never invokes — so a normal index stored `import { basename as pathBasename } from './path'`
      // callers unresolved. The row's own import clause proves the binding; the pass reads it from
      // the source text (root derived from `brain_file.path - relative_path`, fail-closed).
      //
      // RUNS BEFORE the lib declaration arm, deliberately (the order `apply-guards.ts` already
      // carries): this pass BINDS, while the lib arm only relabels rows no resolver could bind. If
      // the lib arm ran first it would claim these rows external — a false claim about project code.
      try {
        const tsAlias = applyTypeScriptAliasRebind(rawDb as any, projectId)
        if (tsAlias.rebound > 0) {
          _log.log(
            `        typescript alias rebind: rebound ${tsAlias.rebound} of ${tsAlias.scanned} scanned ` +
              `(nested picks avoided ${tsAlias.nestedPickAvoided}, kept nested-only ${tsAlias.keptNestedOnly})`,
          )
        }
      } catch (tsAliasErr: any) {
        log.warn("typescript alias rebind failed", { error: tsAliasErr?.message })
      }
      // TYPESCRIPT NAMESPACE-QUALIFIED OWNER (TS-R-028): the analyzer stamps
      // ownerEvidence:"namespace" on `N.f()` / `N.x`; the shared owner channel's CLASS_LIKE excludes
      // namespace, so this TS-scoped pass binds it (single member of that namespace, callable for
      // a call, ambiguity declines). Runs after the alias arm and before the lib arm.
      try {
        const tsNs = resolveTypeScriptNamespaceOwners(rawDb as any, projectId)
        if (tsNs.bound > 0) {
          _log.log(`        typescript namespace owner: bound ${tsNs.bound} of ${tsNs.scanned} scanned`)
        }
      } catch (tsNsErr: any) {
        log.warn("typescript namespace owner failed", { error: tsNsErr?.message })
      }
      // TYPESCRIPT TSCONFIG PATH-ALIAS RESOLUTION (TS-B2-002). A `tsconfig.json` `paths` alias
      // (`@/lib/f` -> `src/lib/f`) is project code, but the analyzer's locality test marks it
      // external; this pass resolves the project's own path_aliases table to a real file and binds
      // the export the alias names (clearing the false external claim). RUNS BEFORE the lib arm:
      // it BINDS, while the lib arm only relabels unresolved rows external.
      try {
        const tsPathAlias = applyTypeScriptPathAliasResolution(rawDb as any, projectId)
        if (tsPathAlias.bound > 0 || tsPathAlias.importRowsCleared > 0) {
          _log.log(
            `        typescript path-alias resolution: bound ${tsPathAlias.bound}, cleared ${tsPathAlias.importRowsCleared} ` +
              `of ${tsPathAlias.scanned} scanned (ambiguous ${tsPathAlias.ambiguous}, not exported ${tsPathAlias.notExported})`,
          )
        }
      } catch (tsPathErr: any) {
        log.warn("typescript path-alias resolution failed", { error: tsPathErr?.message })
      }
      try {
        const tsLib = applyTypeScriptLibExternalDeclaration(rawDb as any, projectId)
        if (tsLib.declared > 0) {
          _log.log(
            `        typescript lib externals: declared ${tsLib.declared} of ${tsLib.scanned} ` +
              `(${tsLib.shadowedBySourceFile} refused as shadowed by a local declaration)`,
          )
        }
      } catch (tsLibErr: any) {
        log.warn("typescript lib external declaration failed", { error: tsLibErr?.message })
      }
      // TYPESCRIPT FIELD-ACCESS RESTORE, WIRED INTO THE INDEXER (TS-R-001).
      //
      // `applyP02BindingGates` statement 1a refused `isFieldAccess` rows; its own fix narrowed
      // that to cross-file only, but rows already withdrawn keep `bindingPolicy=refused-field-access`
      // with a NULL target and the fixed statement's outer predicate (`target_symbol_id IS NOT NULL`)
      // cannot reach them. This pass re-derives the same-file binding when the name has EXACTLY ONE
      // declaration in the calling file (the only provable field-access case). It runs AFTER the
      // gates — the gate is what wrote the policy — and it only ever RESTORES, never invents.
      try {
        const tsFar = applyTypeScriptFieldAccessRestore(rawDb as any, projectId)
        if (tsFar.restored > 0) {
          _log.log(
            `        typescript field-access restore: restored ${tsFar.restored} of ${tsFar.scanned} scanned ` +
              `(ambiguous ${tsFar.keptAmbiguous}, no declaration ${tsFar.keptNoDeclaration})`,
          )
        }
      } catch (tsFarErr: any) {
        log.warn("typescript field-access restore failed", { error: tsFarErr?.message })
      }
      // TYPESCRIPT EXTERNAL RECEIVER DISPOSITION, WIRED INTO THE INDEXER (TS-R-054/055/058,
      // round 4). Runs AFTER the binders and the alias/path-alias/lib arms and only labels rows
      // still unbound, so it can never outrank a proven binding: a call on an externally-typed
      // receiver (`dayjs().startOf()`, `Math.max()`) or through a barrel that re-exports an
      // external package is declared external with the reason that proves it, instead of sitting
      // an unmarked gap or a withdrawn-unproven-receiver. It never sets a target.
      try {
        const tsExt = applyTypeScriptExternalReceiverDisposition(rawDb as any, projectId)
        if (tsExt.declared + tsExt.libReceiver > 0) {
          _log.log(
            `        typescript external receivers: declared ${tsExt.declared} (owner ${tsExt.ownerExternal}, barrel ${tsExt.barrelExternal}), ` +
              `lib-global ${tsExt.libReceiver} of ${tsExt.libReceiverScanned} scanned`,
          )
        }
      } catch (tsExtErr: any) {
        log.warn("typescript external receiver disposition failed", { error: tsExtErr?.message })
      }
      // ── DECLARE THE EXTERNALS THE ANALYZER ALREADY ASSERTED ──────────────────────────────────
      //
      // LAST in the relationships phase, deliberately, and it can only ever be last: its entire
      // eligibility is "resolution examined this row and bound nothing". Running it earlier would
      // let it claim rows a later arm could have bound.
      //
      // It NEVER binds. It moves a row from INTERNAL-UNRESOLVED to DECLARED-EXTERNAL and writes no
      // `target_symbol_id`, so it cannot mask a miss — a row the resolver could have bound is
      // already bound and therefore not selected. And it refuses any row whose target spelling the
      // project declares under ANY symbol kind, so a lane that declares a name late is safe.
      //
      // WHY IT IS NOT A WRITE-TIME STAMP: the same analyzer flag means different things across
      // lanes (string's `emitCall` sets it unconditionally, including on rows that resolve), so
      // promoting at write time would stamp `declared-external` onto resolved rows. Deferring to
      // "still unbound" collapses the ambiguity into one honest question.
      //
      // MEASURED on the swift store: 1,395 GAP rows, all 1,395 naming no project declaration, every
      // sampled spelling platform surface (`UISplitViewController.viewControllers`, `Data.utf8`,
      // `URLError.Code`, `Publishers.CombineLatest`, `XCTestExpectation`). They were never misses.
      try {
        const asserted = declareAnalyzerAssertedExternals(rawDb as any, projectId)
        if (asserted.declared > 0) {
          _log.log(
            `        analyzer-asserted externals: declared ${asserted.declared} of ${asserted.scanned} scanned ` +
              `(${asserted.leftDeclared} left unbound and undeclared)`,
          )
        }
        /**
         * ── SWIFT STORE DISPOSITIONS: LAST, BY CONSTRUCTION ─────────────────────────────────────
         *
         * Its eligibility is "STILL UNBOUND after every resolution arm ran", so it must be the last
         * thing in the relationships phase — anything after it could still have bound a row it had
         * already declined, and the decline would then be a false statement about a bound edge.
         *
         * It does two things, both measured on a copy before being proposed:
         *  1. WITHDRAW `decorates` rows carrying the analyzer's own `isSwiftAttribute` marker. The
         *     test is the MARKER, never the spelling, so a future attribute edge that really does
         *     name a declaration is safe. Measured: 17 false bindings removed, all of which bound
         *     `@available(...)` to `private var available: Int` — a compiler attribute is not a
         *     stored property whatever it is called.
         *  2. DECLINE GAP rows whose name no symbol in the project carries, as
         *     `declined-target-not-in-corpus` — deliberately NOT `declared-external`, because an
         *     external claim asserts a manifest dependency and the Swift SDK is not one. Measured:
         *     1,399 rows, 0 of which name a project declaration.
         *
         * Swift's GAP does not close by resolving; 0 of 1,399 name anything this project holds. It
         * closes by SAYING SO, which is what criterion 1 asks for.
         */
        try {
          const swift = applySwiftStoreDispositions(rawDb as any, projectId)
          if (swift.decoratesWithdrawn > 0 || swift.gapDeclined > 0) {
            _log.log(
              `        swift dispositions: withdrew ${swift.decoratesWithdrawn} attribute bindings of ` +
                `${swift.decoratesBoundScanned} scanned; declined ${swift.gapDeclined} of ${swift.gapScanned} ` +
                `GAP rows as not-in-corpus (${swift.gapDeclaredInProject} left alone: the project declares them)`,
            )
          }
        } catch (swiftErr: any) {
          log.warn("swift store dispositions failed", { error: swiftErr?.message })
        }
      } catch (aaeErr: any) {
        log.warn("analyzer-asserted external declaration failed", { error: aaeErr?.message })
      }
      /**
       * ── FILE-LEVEL CONTAINMENT, MOVED HERE FROM `storeResults` WHERE IT WAS INERT ─────────────
       *
       * MEASURED, and I put it in the wrong place myself: I wired it immediately after
       * `applyContainmentRepair`, which is ALSO inside `storeResults`. `--post` enters at
       * `runPostProcessing` and never runs `storeResults`, so the pass was correct as a function and
       * a NO-OP in the product. The javascript lane measured it three ways — the pass's own policy
       * marker present on 0 rows, all 258 target rows still unbound after a full 11-phase post, and
       * the SAME committed module binding 258/258 when called directly against a copy of the
       * post-run store.
       *
       * This file had already warned about exactly this trap twice (r1 scoping at ~12463, the java
       * guards at ~13089), both moved here for the same reason. I copied an existing pass's
       * neighbourhood without first asking whether that neighbourhood runs on the path I meant to
       * use. The lesson is not "read the comments" — it is that a call site's VALIDITY depends on
       * which entry point reaches it, and an anchor chosen by proximity inherits an assumption
       * nobody checked.
       *
       * PLACEMENT: after the relationships phase, because its input is "unbound after resolution
       * ran" and its evidence is the row's own line coordinate against `brain_symbol.line_start`.
       *
       * THE DEFECT IT FIXES, measured on the javascript store: of 259 `contains` GAP rows, **258 are
       * FILE-LEVEL** (`source_symbol_id IS NULL`). Every containment resolver requires a source
       * symbol — `applyContainmentRepair` INNER JOINs `brain_symbol`, the ranked pass requires
       * `source_symbol_id IS NOT NULL` — so both arms were blind to all of them. Classification of
       * the whole 258: 61 declared exactly once in that file, 197 declared 2+ times with exactly one
       * at the row's own line, 0 undecidable. Scoped by `file_id` throughout, so it cannot
       * re-introduce the cross-file bug `cross-file-contains-refusal.ts` exists to prevent.
       */
      try {
        /**
         * ── FILE-LEVEL FIELD-ACCESS RESTORE (javascript), AFTER the relationships phase ────────
         *
         * Runs here because it must see only the RESIDUAL refused rows: the relationships phase
         * rebinds rows and rewrites metadata, which clears a stale policy as a side effect — measured
         * at 2,928 rows cleared by one post (4,696 -> 1,768). Running earlier would let this pass
         * restore rows that rebind is about to settle anyway.
         *
         * WHY IT CANNOT REUSE THE TYPESCRIPT MODULE, measured: `typescript-field-access-restore.ts`
         * selects with `JOIN brain_symbol ss ON ss.id = r.source_symbol_id`, and **1,334 of
         * javascript's 1,768 unbound rows are FILE-LEVEL** (source_symbol_id IS NULL). Calling it
         * with `["javascript","jsx"]` restores ZERO. Verified independently. Same structural blindness
         * that made `file-level-contains-binding.ts` necessary, one layer over.
         *
         * MEASURED on a clean copy: refused-field-access 1,768 -> 969 (-799), resolved +799,
         * by_design -799, **GAP UNCHANGED** (a relabel, not a coverage change). 806 scanned, 799
         * restored, 7 kept ambiguous; the 962 with no same-file declaration never entered `scanned` —
         * silent by design rather than counted as a near-miss.
         *
         * FALSIFIED BOTH WAYS and self-tested against the unfixed store first (it failed there, as it
         * must): a real file with a unique same-file declaration restores; a real file whose name is
         * declared nowhere in it stays refused; the 7 ambiguous stay refused.
         */
        try {
          const far = applyFileLevelFieldAccessRestore(rawDb as any, projectId)
          if (far.restored > 0) {
            _log.log(
              `        file-level field-access: restored ${far.restored} of ${far.scanned} scanned ` +
                `(ambiguous ${far.keptAmbiguous})`,
            )
          }
        } catch (farErr: any) {
          log.warn("file-level field-access restore failed", { error: farErr?.message })
        }
        const flc = applyFileLevelContainsBinding(rawDb as any, projectId)
        if (flc.bound > 0) {
          _log.log(`        file-level contains: bound ${flc.bound} of ${flc.scanned} scanned`)
        }
      } catch (flcErr: any) {
        log.warn("file-level contains binding failed", { error: flcErr?.message })
      }
      // ── MEMBER-CALL NAME-ONLY DOWNGRADE (java / python) ─────────────────────────────────────
      //
      // A call through a receiver whose type nothing established is a NAME-COINCIDENCE candidate,
      // not a resolved edge. The analyzers record the receiver chain (`javaCallExpression`,
      // `qualified`) and the name arms bind the leaf to whichever declaration carries that name —
      // `list.add(x)` → an unrelated class's `add`, `dict.get()` → another module's `get`. The
      // owner's review found this in Java (`list.add`, `collection.get`, `.getName()`,
      // `.toString()`) and Python (`dict.get`, `.items()`). The row keeps its target so the
      // candidate is visible, but its basis becomes `name-only` and its tier `inferred` — every
      // read surface (evidence_tier, bb_graph, bb_impact) then shows it as a candidate, never as
      // a resolved dependency. Proven bindings (import-, owner-, structural families) are untouched.
      try {
        // Rust joins the list (review 2026-12-26, RUST-B-04): the Rust analyzer emits receiver
        // calls with `metadata.qualified` and no owner/receiverType evidence, so the same
        // name-coincidence binding must be downgraded to a candidate like Java's and Python's.
        const nameOnly = applyMemberCallNameOnlyRefusal(rawDb as any, projectId, ["java", "python", "rust"])
        if (nameOnly.downgraded > 0) {
          _log.log(
            `        member-call name-only downgrade: ${nameOnly.downgraded} of ${nameOnly.scanned} ` +
              `(proven ${nameOnly.skippedProven}, no receiver ${nameOnly.skippedNoReceiver})`,
          )
        }
      } catch (nonErr: any) {
        log.warn("member-call name-only refusal failed", { error: nonErr?.message })
      }
      /**
       * ── THE LAST NORMALISATION OF THE RELATIONSHIPS PHASE: NO SETTLED ROW MAY CARRY A DISPOSITION ──
       *
       * MEASURED (ledger §65): **62,444 dart rows were RESOLVED while still carrying a `refused-%`
       * policy**, because the pass that binds does not clear the policy it left behind. Attributed by
       * who bound them: r1-qualified-name 45,258 · i13-ranked 8,466 · r2-bare-name 1,038. It broke a
       * census by double-counting them in `resolved` AND `by_design`, producing **GAP = −39,012** — a
       * negative count — while the contract still closed, because the double-count sat on both sides.
       *
       * THESE TWO CALLS WERE WIRED ONLY INTO `script/apply-guards.ts`, WHICH IS A STANDALONE SCRIPT
       * THAT `bb index` NEVER INVOKES. The dart lane caught it against my own commit message: that
       * message claimed this ran "as the last normalisation" and the indexer was not in the call-site
       * list at all. **A guard that exists only in a script nobody runs does not guard anything** —
       * the same defect this campaign found four times in `storeResults` vs `runPostProcessing`.
       *
       * ORDER: `clearPolicyOnBoundRows` first (the broad repair, every policy shape), then
       * `clearStaleWithdrawalOnBoundRows` (the narrow one). Both move no bucket — a bound row counts
       * as resolved before its policy is read — and both are idempotent.
       */
      try {
        const polOnBound = clearPolicyOnBoundRows(rawDb as any, projectId)
        if (polOnBound.cleared > 0) {
          _log.log(
            `        disposition policy on bound rows: cleared ${polOnBound.cleared} of ` +
              `${polOnBound.contradictory} (a settled row may not assert it was refused)`,
          )
        }
        const wdOnBound = clearStaleWithdrawalOnBoundRows(rawDb as any, projectId)
        if (wdOnBound.cleared > 0) {
          _log.log(`        stale withdrawal on bound rows: cleared ${wdOnBound.cleared}`)
        }
      } catch (normErr: any) {
        log.warn("bound-row policy normalisation failed", { error: normErr?.message })
      }
      recordPhase("relationships", Date.now() - _t, "ok")
      // IDX-023: publish what the phase repaired, as ONE number derived from the store.
      const unboundAfterRelationships = Number(
        (rawDb
          .prepare(
            "SELECT COUNT(*) AS c FROM brain_relationship WHERE project_id = ? AND target_symbol_id IS NULL AND target_external IS NOT NULL",
          )
          .get(projectId) as any)?.c ?? 0,
      )
      repairedEdges = Math.max(0, unboundBeforeRelationships - unboundAfterRelationships)
      unresolvedAfterResolve = unboundAfterRelationships
      // The plan's own numbers ride the phase line because the scaling gate
      // (`script/perf/verify-scaling-linear.ts`) parses THIS line: it has to read
      // what the pass did, not a replica of what some plan was expected to do.
      // `plan=none` and `largest-intermediate=-1` report the pass not running —
      // absent evidence, which the gate rejects, never a zero that reads as a
      // perfect score.
      _log.log(`  ✓ resolved in ${Date.now()-_t}ms [plan=${relStats?.plan ?? "none"} largest-intermediate=${relStats ? relStats.largestIntermediate : -1}]`)
      try {
        const crossLanguage = Number(
          (rawDb.prepare("SELECT COUNT(*) AS c FROM brain_relationship WHERE project_id = ? AND is_cross_language = 1").get(projectId) as any)?.c ?? 0,
        )
        if (crossLanguage > 0) _log.log(`        cross-language: ${crossLanguage.toLocaleString()} edges`)
      } catch {}
    } catch (relErr: any) {
      recordPhase("relationships", Date.now() - _t, "failed")
      log.warn("relationship resolution failed", { error: relErr?.message })
    }

    // ── CROSS-LANGUAGE EVIDENCE, AS ITS OWN PHASE (ledger I1 + I7). ──────────
    //
    // It used to be the last statement of `resolveRelationships`, 423 lines
    // after a `CREATE TEMP TABLE ... ROW_NUMBER() OVER` that throws SQLITE_FULL
    // on a real corpus, inside one `try` whose `catch` rethrows. Measured on this
    // repository: `is_cross_language = 1` on 0 of 1,577,443 edges — the write
    // never executed on any run that finished.
    //
    // Running it here is what makes the write UNREACHABLE-PROOF rather than
    // merely reordered: a relationships-phase failure is caught six lines above
    // and cannot touch this block, and a failure HERE is recorded as its own
    // failed phase plus a persisted outcome row. That second part is I7: a zero
    // produced by a failed computation and a zero produced by an empty
    // population must not look the same, and they only differ if the outcome is
    // written down where `bb_health` and `bb_cross_language` can read it.
    _t = Date.now()
    try {
      const xl = applyCrossLanguageEvidence(rawDb as any, projectId)
      if (xl.unavailable) {
        recordPhase("crossLanguage", Date.now() - _t, "failed")
        writeCrossLanguagePhaseOutcome(rawDb as any, projectId, { unavailable: xl.unavailable })
        _log.log(`  ⚠ cross-language evidence UNAVAILABLE: ${xl.unavailable}`)
      } else {
        recordPhase("crossLanguage", Date.now() - _t, "ok")
        writeCrossLanguagePhaseOutcome(rawDb as any, projectId, xl)
        // The two numbers side by side, always, because the interesting fact is
        // the RATIO: how many edges have endpoints in different language
        // families, and how many of those a stored record actually justifies.
        // The old stamp reported the first number as if it were the second.
        _log.log(
          `  ✓ cross-language: ${xl.totalFlagged.toLocaleString()} evidenced of ${xl.languageConflicts.toLocaleString()} language-conflicting edges` +
            ` [${(Object.entries(xl.marked) as Array<[string, number]>)
              .filter(([, n]) => n > 0)
              .map(([m, n]) => `${m}=${n.toLocaleString()}`)
              .join(" ") || "no mechanism fired"}]` +
            (xl.cleared > 0 ? `, cleared ${xl.cleared.toLocaleString()} unevidenced` : "") +
            // XL-6: a bounded closure must SAY it was bounded. Without this the include-chain
            // reach reads as complete when the walk hit its depth ceiling, which is how a
            // floor gets mistaken for the whole set.
            (xl.chainDepthExhausted > 0
              ? ` [include-chain depth ceiling reached on ${xl.chainDepthExhausted.toLocaleString()} edge(s) — the closure is a FLOOR]`
              : ""),
        )
      }
      // TWO-PLANE MODEL: pair the analyzer-emitted BRIDGE FACTS on their contract
      // keys and record the cluster coverage (which present languages emitted no
      // fact). Runs after the evidence pass so the legacy mechanism-level rows are
      // already settled; it writes only brain_bridge_link and never touches
      // brain_relationship.
      try {
        const pair = pairStoredBridgeFacts(rawDb as any, projectId)
        if (pair.facts > 0) {
          _log.log(
            `  ✓ cross-language bridges: ${pair.facts.toLocaleString()} fact(s), ${pair.links.toLocaleString()} link(s)` +
              ` [${(Object.entries(pair.byMechanism) as Array<[string, number]>)
                .filter(([, n]) => n > 0)
                .map(([m, n]) => `${m}=${n}`)
                .join(" ") || "none"}]` +
              (pair.languagesWithoutFacts.length > 0
                ? ` · no-fact languages: ${pair.languagesWithoutFacts.join(",")}`
                : ""),
          )
        }
      } catch (pairErr: any) {
        log.warn("bridge fact pairing failed", { error: pairErr?.message })
      }
    } catch (xlErr: any) {
      recordPhase("crossLanguage", Date.now() - _t, "failed")
      try {
        writeCrossLanguagePhaseOutcome(rawDb as any, projectId, { unavailable: xlErr?.message ?? String(xlErr) })
      } catch {}
      log.warn("cross-language evidence phase failed", { error: xlErr?.message })
      _log.log(`  ⚠ cross-language evidence FAILED: ${xlErr?.message ?? xlErr}`)
    }

    // Enrich relationships with architectural reasoning (Phase 1+2)
    try {
      const { enrichRelationships } = await import("../brain/brain-relationship-enrichment")
      _log.log("  [2/10] enriching relationships (the why: role, pattern, layer, criticality)…")
      _t = Date.now()
      const enrichResult = await enrichRelationships(projectId, (step: string, pct: number) => {
        // `\r` + erase-code only rewrites a line on a real terminal. Written to a
        // pipe or log file it emits one unerasable fragment per step — the
        // "Enriching: reading 0%[KEnriching: counting 0%[K..." smear. Off a TTY,
        // report only at meaningful milestones so the log stays readable.
        const isTTY = Boolean(process.stderr.isTTY)
        if (isTTY) {
          _log.write(`\r  Enriching: ${step} ${pct}%\x1b[K`)
        } else if (pct === 100 || pct % 25 === 0) {
          _log.write(`  enriching ${step} ${pct}%\n`)
        }
      })
      recordPhase("enrichment", Date.now() - _t, "ok")
      _log.log(`  ✅ Enriched ${enrichResult.enriched.toLocaleString()} relationships (${enrichResult.patternsFound.toLocaleString()} patterns) in ${Date.now()-_t}ms`)
      try {
        const patternRows = rawDb
          .prepare(
            `SELECT json_extract(metadata, '$.pattern') AS pattern, COUNT(*) AS count
               FROM brain_relationship
              WHERE project_id = ? AND metadata IS NOT NULL AND json_valid(metadata)
                AND json_extract(metadata, '$.pattern') IS NOT NULL
              GROUP BY pattern ORDER BY count DESC LIMIT 6`,
          )
          .all(projectId) as Array<{ pattern: string; count: number }>
        if (patternRows.length > 0) {
          _log.log(`        patterns: ${patternRows.map((row) => `${row.pattern} ${Number(row.count).toLocaleString()}`).join(" · ")}`)
        }
      } catch {}
      {
        // EN-3: `enrichmentCoverage()` existed with ZERO production callers, so the corrected
        // metric was never displayed by any surface — the fix added a right answer nobody read.
        // Reported here, which is the pass that produces the rows it describes.
        const notes: string[] = []
        try {
          const { enrichmentCoverage } = await import("../brain/brain-relationship-enrichment")
          const cov = enrichmentCoverage(rawDb as any, projectId)
          if (cov.eligible > 0) {
            notes.push(
              `context ${cov.percent}% of ${cov.eligible.toLocaleString()} reachable rows` +
                (cov.danglingSources > 0 ? ` (${cov.danglingSources.toLocaleString()} sources dangle)` : ""),
            )
          }
        } catch { /* the coverage note is informational; never fail the pass for it */ }
        const extra = enrichResult as typeof enrichResult & { danglingSources?: number; unresolvedTargets?: number; truncated?: boolean }
        if (extra.danglingSources) notes.push(`${extra.danglingSources.toLocaleString()} dangling sources`)
        if (extra.unresolvedTargets) notes.push(`${extra.unresolvedTargets.toLocaleString()} unresolved targets`)
        if (extra.truncated) notes.push("pass truncated")
        if (notes.length > 0) _log.log(`        ⚠ ${notes.join(", ")} — declared, not hidden`)
      }
    } catch (enrichErr) {
      recordPhase("enrichment", Date.now() - _t, "failed")
      log.warn("relationship enrichment failed", { error: enrichErr })
    }

    _log.log("  [3/10] computing gravity scores…")
    _t = Date.now()
    try {
      await calculateGravityScores(projectId)
      recordPhase("gravity", Date.now() - _t, "ok")
      _log.log(`  ✓ gravity in ${Date.now()-_t}ms`)
    } catch (gravityErr: any) {
      recordPhase("gravity", Date.now() - _t, "failed")
      log.warn("gravity scores failed", { error: gravityErr?.message })
    }

    // Taint and health are independent phases: each records its own timing
    // and outcome so a failure in one never mislabels the other.
    _log.log("  [4/10] analyzing taint flows & security…")
    _t = Date.now()
    try {
      // M72 default: the spec engine's leads are written by the store phase and
      // need no cross-symbol stitching (Phase-1 leads are intra-symbol). The
      // legacy resolver is gated with the writer that feeds it.
      if (securityLegacyEnabled()) {
        await withHeartbeat("taint analysis", () => resolveCrossSymbolTaints(projectId))
      }
      recordPhase("taint", Date.now() - _t, "ok")
      try {
        // M72 default: report the SPEC ENGINE's persisted leads, and say so when
        // the store is initialized but empty (0 is a fact about specs/engine, not
        // silence). The legacy table is only counted under the rollback gate, so a
        // stale pre-M72 brain_taint_flow cannot be printed as current output.
        const security = readSecurityFlows(rawDb, projectId, { limit: 1 })
        if (!security.initialized) {
          _log.log(`        security: ${security.message}`)
        } else {
          _log.log(`        security leads: ${security.total.toLocaleString()} (tier leads; not findings)`)
        }
        if (securityLegacyEnabled()) {
          const taintFlows = Number(
            (rawDb.prepare("SELECT COUNT(*) AS c FROM brain_taint_flow WHERE project_id = ?").get(projectId) as any)?.c ?? 0,
          )
          if (taintFlows > 0) _log.log(`        legacy taint flows (rollback): ${taintFlows.toLocaleString()}`)
        }
      } catch {}
    } catch (postErr: any) {
      recordPhase("taint", Date.now() - _t, "failed")
      log.warn("post-indexing taint analysis failed", { error: postErr?.message })
    }
    const taintMs = Date.now() - _t
    _log.log("  [5/10] computing project health…")
    _t = Date.now()
    try {
      await withHeartbeat("project health", async () => (await import("./project-health")).computeAndStoreProjectHealth(projectId))
      recordPhase("health", Date.now() - _t, "ok")
    } catch (healthErr: any) {
      recordPhase("health", Date.now() - _t, "failed")
      log.warn("post-indexing health computation failed", { error: healthErr?.message })
    }
    _log.log(`  ✓ taint(${taintMs}ms) + health(${Date.now()-_t}ms)`)

    // Lightweight post-index integrity validation (4 fast checks)
    _log.log("  [6/10] integrity & freshness…")
    try {
      _t = Date.now()
      const { runIndexHealthCheck } = await import("../brain/brain-index-health")
      // Embeddings are still being written in the background at this point; the coverage check must
      // not grade a half-drained table as "no vectors, keyword-only". Defer it, and let the CLI print
      // the authoritative health line after the drain (measured lie, 2026-11-01).
      const embeddingsStillDraining = embeddingDrainPending()
      const health = await withHeartbeat("integrity checks", () => runIndexHealthCheck(projectId, { deferEmbeddingCoverage: embeddingsStillDraining }))
      recordPhase("integrity", Date.now() - _t, "ok")
      integrityHealth = health.overallHealth
      _log.log(`  ✓ health check in ${Date.now()-_t}ms`)
      const warnCount = health.checks.filter((c) => c.status !== "ok").length
      if (health.deferredEmbeddingCoverage) {
        _log.log(
          `  · index health: ${health.overallHealth}% — embedding coverage deferred until the embedding drain finishes`,
        )
      } else if (warnCount > 0) {
        _log.log(`  ⚠️  Index health: ${health.overallHealth}% — ${warnCount} warnings (run bb_health(integrity=true) for details)`)
        for (const c of health.checks.filter((c) => c.status === "error")) {
          _log.log(`    ❌ ${c.name}: ${c.description}`)
        }
      } else {
        _log.log(`  ✅ Index health: 100% — all checks passed`)
      }
    } catch (healthErr) {
      recordPhase("integrity", Date.now() - _t, "failed")
      log.warn("post-index health check failed", { error: healthErr })
    }

    // M50.A2 (#764): promote legacy dense vectors to their binary form before
    // ANALYZE (the update is a write, so stats must be refreshed after it).
    // Bounded by a wall-clock budget: a huge legacy index is completed over
    // successive post runs instead of blocking this one, and the remaining
    // count is always declared. Rows whose JSON is not a dense numeric vector
    // are never touched (they keep working through the JSON path).
    _log.log("  [7/10] vector blobs…")
    _t = Date.now()
    try {
      const vb = await withHeartbeat("vector blob backfill", () => backfillEmbeddingBlobs(projectId))
      recordPhase("vectorBlobs", Date.now() - _t, "ok")
      _log.log(
        `  ✓ vector blobs: ${vb.promoted.toLocaleString()}/${vb.scanned.toLocaleString()} promoted in ${Date.now()-_t}ms` +
          (vb.remaining > 0 ? ` (${vb.remaining.toLocaleString()} legacy rows remain${vb.budgetExhausted ? "; budget reached, continues next post run" : ""})` : ""),
      )
    } catch (vbErr: any) {
      recordPhase("vectorBlobs", Date.now() - _t, "failed")
      log.warn("vector blob backfill failed", { error: vbErr?.message })
    }

    // D1/D2/D3 (index-integrity ledger): the `brain_import` lane, resolved.
    //
    // The store writes brain_import rows and nothing ever read them back for
    // resolution, so 10,672 internal rows carried `resolved_symbol_id = NULL`
    // and 21,945 external rows carried `package_name = NULL`. `resolveImportLane`
    // is the one decider for that table (specifier -> file -> symbol, and the
    // package root for external rows); it lives beside `resolveImportTargets`
    // because both answer "what does this import name", and a second copy of
    // those rules is exactly what that file was factored out to prevent.
    //
    // Runs AFTER relationship resolution (the graph is settled) and BEFORE
    // ANALYZE (this writes, so stats must be refreshed after it).
    _log.log("  [8/10] resolving the import lane…")
    _t = Date.now()
    try {
      const lane = resolveImportLane(rawDb as any, String(projectId))
      recordPhase(
        "importLane",
        Date.now() - _t,
        // A phase's outcome describes whether IT could do its job, not how much work
        // remained for someone else. The first cut reported `failed` whenever nothing was
        // written, so a SECOND run over an already-settled table — the normal steady state,
        // and the exact thing the idempotency guard makes common — was marked failed and
        // pushed the whole run to `partial` (measured: a post that resolved everything on
        // run 1 reported `importLane 373480ms failed` on run 2 having correctly written
        // nothing). "Nothing left to do" is `ok`; `failed` is reserved for the decider
        // throwing, which the catch below records. The refusal counts ride the log line,
        // so an operator still sees the remainders.
        "ok",
      )
      _log.log(
        `  ✓ import lane: ${lane.internalResolved.toLocaleString()} symbol(s), ` +
          `${lane.packageNamed.toLocaleString()} package name(s) of ${lane.scanned.toLocaleString()} row(s)` +
          (lane.resolvedViaReExport > 0 ? ` (${lane.resolvedViaReExport.toLocaleString()} via re-export)` : "") +
          (lane.internalFileUnresolved + lane.internalSymbolUnresolved > 0
            ? ` — ${lane.internalFileUnresolved.toLocaleString()} specifier(s) name no indexed file, ${lane.internalSymbolUnresolved.toLocaleString()} name no symbol`
            : ""),
      )
    } catch (laneErr: any) {
      recordPhase("importLane", Date.now() - _t, "failed")
      log.warn("import lane resolution failed", { error: laneErr?.message })
    }

    // B1/B2/B3 (index-integrity ledger): the content-search trigram index.
    //
    // `brain_symbol_content_fts` was EMPTY on every project: the only caller of
    // `rebuildContentSearchIndex` was a manual maintenance script, and the three
    // sync triggers only DELETE the readiness marker in `_meta` — they never
    // insert a row. `mode=content` therefore always ran the SQL full scan while
    // `detectFts5` reported the accelerator available.
    //
    // Installation is a WRITE, so it belongs to the indexer's maintenance pass
    // and not to any read path: `rebuildContentSearchIndex` owns the DDL
    // (`contentFtsSchema`) and writes `_meta` only after every row is inserted,
    // which is what makes the read path's O(1) readiness check honest. A store
    // without FTS5 compiled in is not an error — the rebuild throws and the
    // phase records `failed` while content search keeps its complete SQL path.
    //
    // The build is O(symbols), so it runs LAST but before ANALYZE. It is
    // deliberately NOT skipped when symbols did not change: the rebuild is the
    // only writer, so a `--post` on an unchanged project is exactly the
    // remediation for a marker a symbol mutation cleared.
    _log.log("  [9/10] content-search index (FTS5 trigram)…")
    _t = Date.now()
    try {
      const { rebuildContentSearchIndex } = await import("../intelligence/search/content-search")
      const fts = await withHeartbeat("content-search index", () => rebuildContentSearchIndex(projectId as any))
      recordPhase("contentFts", Date.now() - _t, "ok")
      _log.log(
        `  ✓ content-search index: ${fts.indexed.toLocaleString()} row(s) of ${fts.symbolCount.toLocaleString()} symbol(s) in ${Date.now()-_t}ms`,
      )
    } catch (ftsErr: any) {
      // Absent FTS5 is a declared absence, not a broken index: the phase is
      // `failed` so the run is never called complete, and content search keeps
      // answering through the complete SQL path.
      recordPhase("contentFts", Date.now() - _t, "failed")
      log.warn("content-search index build failed (content search falls back to its SQL path)", { error: ftsErr?.message })
    }

    // M50.A2 (#764): refresh planner statistics after every full post-pass.
    // All bulk writes are done by this point, so the stats describe the final
    // row counts. Without this, the query planner guesses — and the measured
    // guess on real DBs was a full brain_symbol scan per graph hop (~15s per
    // bb_graph call; bb_patterns timed out at 45s). With sqlite_stat1 present
    // the same hops are sub-millisecond. Measured one-time cost: ~8s on a
    // 4.8GB/168k-symbol DB, fully covered by the single-flight index lock.
    _log.log("  [10/10] planner stats (ANALYZE)…")
    _t = Date.now()
    try {
      rawDb.exec("ANALYZE")
      recordPhase("analyze", Date.now() - _t, "ok")
      _log.log(`  ✓ planner stats (ANALYZE) in ${Date.now()-_t}ms`)
    } catch (analyzeErr: any) {
      recordPhase("analyze", Date.now() - _t, "failed")
      log.warn("planner stats (ANALYZE) failed", { error: analyzeErr?.message })
    }
  } catch (err) {
    log.warn("failed to compute project health or resolve taints", { error: err })
  }

  // IDX-023: the repair counts ride the answer, so a caller can tell a post that REPAIRED the
  // derived surface from one that had nothing to do. They are counted from the store at the phase
  // boundary, so the answer reports what happened rather than replaying an arm's own claim.
  return { phases, totalMs: Date.now() - start, integrityHealth, repairedEdges, unresolvedAfterResolve }
  } finally {
    if (lock) await lock.release().catch(() => {})
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// M40.A2: BOUNDED post-processing for incremental runs.
//
// The full post-pass rewrites every relationship/symbol row — O(project) —
// which is why incremental runs skipped it and left derived data stale
// (or worse: INSERT OR REPLACE resets re-parsed symbols' gravity_score, and
// storeResults deletes cross-file edges TARGETING re-parsed files without a
// way to rebuild them). This pass fixes exactly what the incremental run
// touched, and nothing else:
//
//   1. in-edge repair   — edges from OTHER files into re-parsed files were
//                         deleted by storeResults; restore them from the
//                         pre-parse snapshot and re-resolve their targets.
//   2. relationships    — resolve only rows still unresolved (re-parsed +
//                         repaired rows). Full-scan temp tables, targeted updates.
//   3. enrichment       — scoped: only relationships SOURCING from touched
//                         symbols. Global in-degree stays exact.
//   4. gravity          — scoped: touched symbols (INSERT OR REPLACE reset
//                         their scores) + edge targets whose in-degree changed.
//   5. taint            — unresolved flows only (full query, targeted updates).
//   6. health           — SQL aggregates (no row rewrites); measured, documented.
//   7. deleted purge    — DB rows for files no longer on disk (incremental
//                         discovery never learns about deletions otherwise).
//
// Boundedness: the WRITE cost (the dominant O(project) term of the full pass)
// scales with touched symbols/edges, not project size. Read-only aggregates
// are measured and reported per-phase so the gate can verify the claim.
// ═══════════════════════════════════════════════════════════════════════════

// G6: the language->role classification, at MODULE scope because two call sites now ask it:
// the parse-time file write, and the per-run backfill that keeps the derived columns
// honest for files this run did not re-parse. A set declared inside one function cannot
// serve the other, and a second copy is how the two answers start disagreeing.
const DOC_LANGUAGES = new Set(["markdown", "mdx", "rst", "asciidoc", "text", "latex", "tex", "org"])
const CONFIG_LANGUAGES = new Set(["json", "yaml", "toml", "ini", "xml", "hcl", "terraform", "properties", "dotenv"])

/** One cross-file edge INTO a to-be-re-parsed file, captured before storeResults deletes it. */
export interface InEdgeSnapshotRow {
  /** UNION (main): the row's own primary key — the re-point matches on it, and without it a repair can
   *  only re-insert a copy (which is what this branch's old repair did). */
  id: string
  /** WHOSE ROWS THESE ARE, as the store's own deletes define it: a row is re-emitted by a re-stored
   *  file's store exactly when its SOURCE SYMBOL is one of that file's symbols (`storeResults`'s
   *  `deleteFileRelationships`). Those rows survive the run only through the repair's EXACT pass —
   *  the pointer restore — because the store re-decided their target from the re-parsed file alone,
   *  and the guessing passes below would replace that decision with a proximity/name guess. Set by
   *  `snapshotInEdges`; a row with no source symbol (a file-level row) is NOT owned by the store and
   *  is therefore not exempt from either pass. */
  own_source: boolean
  source_symbol_id: string | null
  /** UNION (main): the symbol the row pointed at when it was CAPTURED. Pass 1 restores this exactly,
   *  instead of re-resolving by name — a name match can pick a DIFFERENT same-named symbol. */
  target_symbol_id: string | null
  /** What to re-point by when that symbol no longer exists: the row's own `target_external` spelling,
   *  or the target symbol's name when it carried no spelling (some resolved rows have none). */
  target_name: string | null
  /** THE DERIVED FLAGS, captured WITH the pointer they belong to. `is_cross_file` is written by every
   *  resolution arm from the resolved target's file, and the STORE's own insert path writes it from
   *  its own rule (own file -> 0) — so a pointer restored without its flags leaves a row claiming a
   *  same-file target it does not have. MEASURED (`script/m14/verify-store-path-parity.ts`): with the
   *  exact pass restoring the pointer alone, 1,675 of 9,563 rows kept a flag their captured target
   *  contradicts. The three are restored verbatim, because the symbol the row pointed at is the same
   *  symbol after the restore — nothing about them needs to be re-derived. */
  is_cross_file: number | null
  is_cross_language: number | null
  bridge_mechanism: string | null
  relationship_type: string
  confidence: number
  context: string | null
  line_number: number | null
  /** Pre-computed enrichment (layerFlow/criticality/pattern/...). Global in-degree is preserved by the scoped pass, so restoring verbatim is exact. */
  metadata: string | null
}

/**
 * Capture every relationship whose TARGET lives in one of the given files
 * (source is in a different file — those edges die when the file re-parses).
 * Must run BEFORE parsing: storeResults deletes them.
 */
export async function snapshotInEdges(projectId: ProjectID, fileIds: string[]): Promise<InEdgeSnapshotRow[]> {
  if (fileIds.length === 0) return []
  const rawDb = await BrainDatabase.getRawInstance(projectId)
  const rows: InEdgeSnapshotRow[] = []
  const CHUNK = 500
  for (let i = 0; i < fileIds.length; i += CHUNK) {
    const chunk = fileIds.slice(i, i + CHUNK)
    const placeholders = chunk.map(() => "?").join(",")
    // UNION (main): the capture carries the row's ID and its captured TARGET POINTER, and it no
    // longer filters out rows whose `target_external` is empty — it falls back to the target
    // symbol's NAME for those. Main's measurement of why: of the rows that changed payload after a
    // re-index, some "existed nowhere at all" precisely because this filter dropped them.
    //
    // AND THE COMMENT LIVES OUT HERE ON PURPOSE: a JS `//` line inside a SQL template literal is not
    // a comment to either parser — tsc reported TS1005 on it, and SQLite would have rejected the
    // statement. This is the same class as the backtick-in-a-template-literal hazard that has cost
    // this fleet several runs; the compiler caught this one because it is inside a .ts file's string.
    // CAPTURE EVERY ROW POINTING INTO A RE-STORED FILE, including the ones whose own file also went
    // through the store. The `NOT IN` that used to sit here said "rows this run re-emits do not need
    // the repair", and that is false in a multi-file run: the re-emission happens when the OWNER
    // file's batch is stored, and a DIFFERENT touched file's store clears the pointer afterwards
    // (`ON DELETE SET NULL`) — nothing re-emits the row a second time, so the pointer is gone with
    // no repair covering it. MEASURED (`script/m14/verify-store-path-parity.ts`, svelte draw of
    // 120 files): 102 of 9,563 rows lost their resolved target on a same-source re-index, every one
    // of them a row whose SOURCE is in a re-stored file and whose TARGET is in another one — the
    // population the old predicate dropped on the floor, and 87 more rows were re-emitted under a
    // different id and so were never matched at all. The flag carries the classification the two
    // kinds need (exact-only vs guessable); it is not a second reason to skip a row.
    const part = rawDb.prepare(`
      SELECT r.id, r.source_symbol_id, r.target_symbol_id,
             COALESCE(NULLIF(r.target_external, ''), t.name) AS target_name,
             r.is_cross_file, r.is_cross_language, r.bridge_mechanism,
             r.relationship_type, r.confidence, r.context, r.line_number, r.metadata,
             (CASE WHEN r.source_symbol_id IN (SELECT id FROM brain_symbol WHERE file_id IN (${placeholders}))
                   THEN 1 ELSE 0 END) AS own_source
      FROM brain_relationship r
      JOIN brain_symbol t ON t.id = r.target_symbol_id
      WHERE r.project_id = ?
        AND t.file_id IN (${placeholders})
    `).all(...chunk, projectId, ...chunk) as any[]
    for (const r of part) {
      rows.push({
        id: String(r.id),
        own_source: Number(r.own_source) === 1,
        source_symbol_id: r.source_symbol_id ?? null,
        target_symbol_id: r.target_symbol_id ?? null,
        target_name: r.target_name ?? null,
        is_cross_file: typeof r.is_cross_file === "number" ? r.is_cross_file : null,
        is_cross_language: typeof r.is_cross_language === "number" ? r.is_cross_language : null,
        bridge_mechanism: typeof r.bridge_mechanism === "string" ? r.bridge_mechanism : null,
        relationship_type: r.relationship_type,
        confidence: typeof r.confidence === "number" ? r.confidence : 0.5,
        context: r.context ?? null,
        line_number: r.line_number ?? null,
        metadata: typeof r.metadata === "string" ? r.metadata : null,
      })
    }
  }
  return rows
}

/**
 * UNION (src/ast batch): this function is MAIN's, PORTED WHOLE, because the two sides are two DESIGNS
 * of the same repair rather than two edits of one:
 *
 *   THIS BRANCH  re-INSERTED the snapshot row as unresolved (target NULL, `:m40` id suffix) and let the
 *                resolution phase re-resolve it BY NAME.
 *   MAIN         UPDATEs the surviving row in place: pass 1 restores the captured target POINTER
 *                (exact, never by name), pass 2 re-binds by name ONLY for rows whose symbol is
 *                genuinely gone, within the touched files. Its own doc calls this branch's shape
 *                "the old repair" and records why it was replaced: measured with
 *                `script/m14/verify-store-path-parity.ts`, **187 of 10,171 rows stored a different
 *                payload after a re-index, 185 of them is_cross_file** — "a name match can pick a
 *                DIFFERENT same-named symbol, which is the divergence this change exists to remove".
 *
 * MAIN'S DOC IS KEPT VERBATIM BELOW, and the caller was ported with it (fileIds/out).
 */

/**
 * Put back the target POINTER of every snapshot row that the store re-stored
 * over. The row itself was never deleted (see the note in `storeResults`), so
 * this is an UPDATE of the rows that are still there, in two passes:
 *
 *   1. EXACT — the row pointed at symbol S, and S is still in the index. This is
 *      the ordinary case (an unchanged file's symbol ids are a function of file,
 *      name and line), and it must NOT go through name resolution: a name match
 *      can pick a DIFFERENT same-named symbol, which is the divergence this
 *      change exists to remove. Measured before it existed
 *      (`script/m14/verify-store-path-parity.ts`): 187 of 10,171 rows stored a
 *      different payload after a re-index, 185 of them `is_cross_file` and 112
 *      `target`, and 652 rows existed nowhere at all.
 *      THE ROW'S DERIVED FLAGS COME BACK WITH IT. `is_cross_file` is written by
 *      every resolution arm from the resolved target's FILE, and the store's own
 *      insert path writes it from its rule (own file -> 0); a pointer put back
 *      without its flags leaves the row asserting a same-file target it does not
 *      have. MEASURED once the exact pass started reaching the rows the store had
 *      re-emitted: 1,675 of 9,563 rows kept a flag their restored target
 *      contradicts (`script/m14/verify-store-path-parity.ts`, check 3a). The
 *      three are restored verbatim rather than re-derived, because the symbol the
 *      row pointed at is the SAME symbol after the restore.
 *
 *   2. BY NAME — only for the rows whose symbol is genuinely gone (a symbol
 *      really did move or vanish in the re-stored file). These re-bind within
 *      the touched files only, by qualified_name first then name, lowest id
 *      breaking ties, matching the store's own `resolveTargetStmt` proximity
 *      order. When `fileIds` is not given, this pass is skipped and such rows
 *      are reported as still-unresolved rather than guessed at.
 *      RESTRICTED to the rows the store does NOT re-emit (`own_source = 0`): a
 *      row whose own file was re-stored was already given a target by that
 *      store's own resolution, and pass 2 could only replace it with a
 *      same-named stranger elsewhere in the touched set.
 *
 * Pass 1 has no such restriction, and that asymmetry is the whole point: for a
 * row the store re-emits, the EXACT pointer is the only thing the run destroyed.
 * A batch over several files clears the pointer of a row whose SOURCE file was
 * stored BEFORE its TARGET file was — the store re-emitted the row with its
 * resolution, and the later batch's symbol delete cleared it. Nothing re-emits
 * it again, so the pointer restore is the only writer that can put it back.
 *
 * M59/#821 stays enforced, and it MOVES. A legacy index's stored `line_number =
 * 0` used to be healed on the way back in because the old repair re-INSERTED the
 * row (the inserted copy carried NULL). Nothing is inserted now, so the heal is a
 * statement of its own — `healLegacyZeroLines` below — over EVERY captured row,
 * not just the re-pointed ones: a row whose target symbol is gone never reaches
 * either UPDATE, and the old shape healed it as a side effect of inserting. See
 * `script/m59/verify-legacy-zero-heal.ts`.
 *
 * Returns the number of rows re-pointed. `stillUnresolved` and
 * `healedZeroLines` are written to `opts.out` so a caller can report the
 * remainder and the heal instead of hiding them.
 */
// M59/#821: exported for the legacy-zero-heal gate (verify-legacy-zero-heal.ts) —
// the repair path is the one place a pre-M59 index's stored 0 could re-enter the DB.
export async function repairInEdges(
  projectId: ProjectID,
  snapshot: InEdgeSnapshotRow[],
  opts: {
    fileIds?: string[]
    out?: { stillUnresolved?: number; healedZeroLines?: number; importResolvedInEdges?: number }
  } = {},
): Promise<number> {
  if (snapshot.length === 0) return 0
  const rawDb = await BrainDatabase.getRawInstance(projectId)
  const now = Date.now()
  rawDb.run(`DROP TABLE IF EXISTS temp._m40_inbound`)
  rawDb.run(`CREATE TEMP TABLE _m40_inbound (rel_id TEXT PRIMARY KEY, target_id TEXT, target_name TEXT, own_source INTEGER NOT NULL DEFAULT 0, xfile INTEGER, xlang INTEGER, bridge TEXT)`)
  const ins = rawDb.prepare(`INSERT OR IGNORE INTO _m40_inbound (rel_id, target_id, target_name, own_source, xfile, xlang, bridge) VALUES (?, ?, ?, ?, ?, ?, ?)`)
  const tx0 = rawDb.transaction((rows: InEdgeSnapshotRow[]) => {
    for (const r of rows) {
      if (r.target_symbol_id) ins.run(r.id, r.target_symbol_id, r.target_name, r.own_source ? 1 : 0, r.is_cross_file, r.is_cross_language, r.bridge_mechanism)
      else ins.run(r.id, null, r.target_name, r.own_source ? 1 : 0, r.is_cross_file, r.is_cross_language, r.bridge_mechanism)
    }
  })
  tx0(snapshot)

  let repaired = 0
  try {
    // ── pass 1: exact ──────────────────────────────────────────────────────
    // `s.id = i.target_id` is the guard that makes this exact: the row is only
    // touched when the symbol it already pointed at is still in the index.
    const exact = rawDb.prepare(`
      UPDATE brain_relationship
         SET target_symbol_id = i.target_id,
             is_cross_file = COALESCE(i.xfile, 0),
             is_cross_language = i.xlang,
             bridge_mechanism = i.bridge,
             time_updated = ?
        FROM _m40_inbound i
        JOIN brain_symbol s ON s.id = i.target_id
       WHERE brain_relationship.id = i.rel_id
         AND brain_relationship.project_id = ?
         AND brain_relationship.target_symbol_id IS NULL
    `).run(now, projectId)
    repaired += exact.changes

    // ── pass 2: by name, inside the touched files only ──────────────────────
    if (opts.fileIds && opts.fileIds.length > 0) {
      rawDb.run(`CREATE TEMP TABLE IF NOT EXISTS _m40_touched (id TEXT PRIMARY KEY, name TEXT, qualified_name TEXT)`)
      rawDb.run(`DELETE FROM _m40_touched`)
      for (let i = 0; i < opts.fileIds.length; i += 500) {
        const chunk = opts.fileIds.slice(i, i + 500)
        const ph = chunk.map(() => "?").join(",")
        rawDb.prepare(`INSERT OR IGNORE INTO _m40_touched (id, name, qualified_name)
                       SELECT id, name, qualified_name FROM brain_symbol WHERE project_id = ? AND file_id IN (${ph})`).run(projectId, ...chunk)
      }
      // Same two-pass shape as the store's own name resolution: qualified name
      // first (its rows win), bare name filling the rest, MIN(id) tie-break so
      // the same input always yields the same target.
      rawDb.run(`CREATE TEMP TABLE IF NOT EXISTS _m40_match (rel_id TEXT PRIMARY KEY, symbol_id TEXT)`)
      rawDb.run(`DELETE FROM _m40_match`)
      const matchFilter = `r.project_id = ? AND r.target_symbol_id IS NULL AND i.own_source = 0`
      rawDb.prepare(`INSERT OR IGNORE INTO _m40_match (rel_id, symbol_id)
        SELECT j.rel_id, MIN(j.symbol_id) FROM (
          SELECT r.id AS rel_id, t.id AS symbol_id
          FROM brain_relationship r JOIN _m40_inbound i ON i.rel_id = r.id
          JOIN _m40_touched t ON t.qualified_name = i.target_name
          WHERE ${matchFilter}
        ) j GROUP BY j.rel_id`).run(projectId)
      rawDb.prepare(`INSERT OR IGNORE INTO _m40_match (rel_id, symbol_id)
        SELECT j.rel_id, MIN(j.symbol_id) FROM (
          SELECT r.id AS rel_id, t.id AS symbol_id
          FROM brain_relationship r JOIN _m40_inbound i ON i.rel_id = r.id
          JOIN _m40_touched t ON t.name = i.target_name
          WHERE ${matchFilter}
        ) j GROUP BY j.rel_id`).run(projectId)
      const byName = rawDb.prepare(`
        UPDATE brain_relationship
           SET target_symbol_id = m.symbol_id,
               time_updated = ?
          FROM _m40_match m
         WHERE brain_relationship.id = m.rel_id
           AND brain_relationship.project_id = ?
           AND brain_relationship.target_symbol_id IS NULL
      `).run(now, projectId)
      repaired += byName.changes
    }

    // ── pass 3: the shared `<module>:<item>` resolver, scoped to the rows this
    // call captured ────────────────────────────────────────────────────────
    // A re-stored file's symbols MOVE (an inserted line shifts every id), so
    // pass 1 cannot land (the id it captured is gone) and pass 2 cannot either
    // when the row spells its target the way its own language writes an export:
    // a JS/TS `imports` row spells `./module:name`, which is not any symbol's
    // `name` or `qualified_name`. MEASURED (`js-repoint-miss-probe.ts`): a
    // 5-file project whose hub gained a line lost all 6 of its inbound
    // `imports` rows (14 → 10 edges into the hub) with `repairedInEdges = 8`, and
    // A2 surfaced the same shape at scale — 3995 of 15994 in-edges lost, ALL of
    // them this form. `resolveImportTargets` is the decider the full pass uses
    // for it (M60/JD2), so this is a call, not a fourth copy of the rules; the
    // id scope is what keeps a `--changed` run's writes inside its own scope.
    //
    // Skipped outright when no captured row carries a `:` spelling AND is not
    // re-emitted by its own file's store — the common (bare-name) case must not
    // pay for a project-wide read it cannot use. `own_source` rows are excluded
    // for pass 2's reason: the store already decided them, and this decider would
    // be a second writer over a decision the run did not destroy.
    if (snapshot.some((r) => !r.own_source && (r.target_name ?? "").includes(":"))) {
      try {
        const ids = new Set(snapshot.filter((r) => !r.own_source).map((r) => r.id))
        const imp = resolveImportTargets(rawDb as any, projectId, { onlyRowIds: ids })
        if (imp.resolved > 0) repaired += imp.resolved
        if (opts.out) opts.out.importResolvedInEdges = imp.resolved
      } catch {
        // A project without the import tables must not fail an index run over a
        // relationship class that is a bonus; the remainder is counted below.
      }
    }

    // ── M59/#821 heal — scoped to exactly the rows this call captured ───────
    // A pre-M59 index holds rows stored with `line_number = 0`. The old repair
    // healed them by re-inserting the row; nothing is inserted now, so the zero
    // would have survived on every row that is NOT re-pointed (target symbol
    // gone, spelling unmatched). `line_number = 0` is never a real line — the
    // store's own contract is 1-based or NULL — so NULL is the honest value, and
    // the heal is bounded to the captured population: a legacy zero on a row
    // this run never touched is left for the run that does.
    const healed = rawDb.prepare(`
      UPDATE brain_relationship
         SET line_number = NULL, time_updated = ?
       WHERE project_id = ? AND line_number = 0
         AND id IN (SELECT rel_id FROM _m40_inbound)
    `).run(now, projectId)
    // Reported through `opts.out`, not logged here: this function has no logger
    // of its own (the caller's `_log` is call-scoped), and a module-level
    // function must not reach for one — the first cut of this heal did, and the
    // ReferenceError it threw after the UPDATEs left the caller's counters at
    // zero while the DB was already changed. One writer, one reporter.
    if (opts.out) opts.out.healedZeroLines = healed.changes

    // The FK clears a removed target without clearing its derived cross-file
    // flag. A surviving unresolved inbound edge no longer has a target file.
    rawDb.prepare(`
      UPDATE brain_relationship SET is_cross_file = 0
      WHERE project_id = ? AND target_symbol_id IS NULL AND is_cross_file != 0
        AND id IN (SELECT rel_id FROM _m40_inbound)
    `).run(projectId)

    // What is left is the honest remainder: the row survives, its symbol is
    // gone, and no symbol of the re-stored files answers to its spelling.
    // COUNTED OVER THE ROWS THIS REPAIR IS THE ONLY WRITER FOR (`own_source = 0`):
    // a captured row whose own file was re-stored is handed to the run's deciders
    // (phase 2b) next, and a count taken here would report the same row as both a
    // repair failure and a decider success — the kind of double number this file
    // has been burned by before.
    const left = rawDb.prepare(`
      SELECT COUNT(*) c FROM brain_relationship r JOIN _m40_inbound i ON i.rel_id = r.id
       WHERE r.project_id = ? AND r.target_symbol_id IS NULL AND i.own_source = 0
    `).get(projectId) as any
    if (opts.out) opts.out.stillUnresolved = Number(left?.c ?? 0)
  } finally {
    rawDb.run(`DELETE FROM _m40_inbound`)
  }
  return repaired
}

/**
 * Purge DB rows for files that no longer exist on disk. Incremental discovery
 * only sees files present on disk — a deleted file's rows would otherwise
 * linger forever as orphans (symbols/relationships/taints pointing nowhere).
 * Returns the number of files purged.
 */
/**
 * W19 — is this project-relative path excluded by the repository's own ignore files?
 *
 * Split out so the answer is one function with one meaning, and so the purge cannot
 * drift from discovery a second time. Returns false whenever the question cannot be
 * answered (no matcher, empty path, or a throw): "unknown" must never mean "delete".
 */
function isPathIgnoredForPurge(relativePath: string, matcher: any): boolean {
  if (!matcher) return false
  if (relativePath.length === 0) return false
  try {
    return matcher.ignores(relativePath) === true
  } catch {
    return false
  }
}

export async function purgeDeletedFiles(projectId: ProjectID, projectPath: string): Promise<number> {
  const rawDb = await BrainDatabase.getRawInstance(projectId)
  const rows = rawDb.prepare(`SELECT id, path FROM brain_file WHERE project_id = ?`).all(projectId) as any[]
  const { existsSync } = await import("fs")
  const { canonicalProjectRoot } = await import("./scoped-path")
  // THE PURGE MUST JUDGE PATHS THE WAY THE STORE WROTE THEM, AND THE WAY THE PROJECT IS ROOTED.
  //
  // This used to be `existsSync(r.path)` with r.path taken on trust and relative paths resolved
  // against the PROCESS CWD. A scoped `--file src/util/math.ts` run stored that relative spelling;
  // the next run from another directory therefore judged the LIVE file deleted and removed its
  // symbols, relationships and embeddings (reproduced 2026-11-01: 11 files → 10, exit 0). Two fixes:
  //   1. resolve a relative row against the PROJECT root, and heal it to the absolute spelling the
  //      rest of the index uses, so the anomaly cannot survive one more run;
  //   2. never delete a row whose path resolves outside the project — a row that names another tree
  //      is a different defect (already refused by the write paths), and deleting local files is not
  //      a repair for it.
  const projectRoot = canonicalProjectRoot(projectPath)
  // One composite matcher for the whole purge, built from the SAME files discovery reads.
  // Root `.gitignore` then root `.bbignore` (boundary-respecting; enough for a repository
  // whose scope rules are declared at the root). Failure to load yields null, and a null
  // matcher ignores nothing — an ignore error must never delete rows.
  let ignoreRoot: any = null
  try {
    const ignoreMod = (await import("ignore")).default as any
    const ig = ignoreMod({ ignorecase: false })
    const { readFileSync } = await import("fs")
    for (const name of [".gitignore", ".bbignore"]) {
      try {
        ig.add(readFileSync(path.join(projectRoot, name), "utf8"))
      } catch {
        /* absent or unreadable: not a reason to stop */
      }
    }
    ignoreRoot = ig
  } catch {
    ignoreRoot = null
  }
  const deadIds: string[] = []
  const ignoredIds: string[] = []
  const healed: Array<{ id: string; path: string; relative: string }> = []
  let keptOutside = 0
  for (const r of rows) {
    const raw = typeof r.path === "string" ? r.path : ""
    if (raw.length === 0) continue
    const absolute = path.isAbsolute(raw) ? raw : path.resolve(projectRoot, raw)
    const inside = absolute === projectRoot || absolute.startsWith(projectRoot + path.sep)
    if (!inside) {
      keptOutside++
      continue
    }
    let exists = false
    try {
      exists = existsSync(absolute)
    } catch {
      exists = false
    }
    if (exists) {
      if (!path.isAbsolute(raw)) healed.push({ id: r.id, path: absolute, relative: path.relative(projectRoot, absolute) })
      // ── W19: A FILE THAT BECAME IGNORED IS AS GONE AS A DELETED ONE ──────
      //
      // This loop asked exactly one question: does the file still exist on disk?
      // It never asked the other one — is this file still IN SCOPE? So a path that
      // a later `.gitignore`/`.bbignore` rule excluded stayed in the index forever,
      // and the ignore files that DID govern discovery were never reconciled against
      // what was already stored.
      //
      // Measured on this checkout: 338 files under `.cpp-corpus/` — a directory
      // `.gitignore:168` ignores — were still indexed, carrying 5,287 symbols and
      // 12,222 edges. That is 96% of the entire c/cpp/csharp lane's symbols coming
      // from a subtree the repository explicitly declares is not its source, and it
      // is why `bb_ask` answered with DuckDB/Catch2 internals. The asymmetry is the
      // proof it is a missing reconciler rather than an unsupported feature: the
      // walker reads these same ignore files at discovery time (see the `.gitignore`
      // / `.bbignore` handling in the walker below), so it knows how to apply them —
      // it just never applied them to rows already in the store.
      //
      // Deliberately conservative: only a POSITIVE ignore verdict makes a row dead.
      // A path the ignore files do not mention, or an unreadable/unparseable ignore
      // file, keeps the row (an ignore failure must never delete data).
      const relForIgnore = path.relative(projectRoot, absolute).split(path.sep).join("/")
      if (relForIgnore.length > 0 && !relForIgnore.startsWith("..")) {
        if (isPathIgnoredForPurge(relForIgnore, ignoreRoot)) {
          deadIds.push(r.id)
          ignoredIds.push(r.id)
          continue
        }
      }
      continue
    }
    deadIds.push(r.id)
  }
  if (healed.length > 0) {
    const heal = rawDb.prepare(`UPDATE brain_file SET path = ?, relative_path = ? WHERE id = ?`)
    const txHeal = rawDb.transaction((items: Array<{ id: string; path: string; relative: string }>) => {
      for (const h of items) heal.run(h.path, h.relative, h.id)
    })
    txHeal(healed)
    log.info("purgeDeletedFiles: healed relative brain_file.path rows to absolute", { count: healed.length })
  }
  if (keptOutside > 0) {
    log.warn("purgeDeletedFiles: refused to purge rows whose path is outside the project", { count: keptOutside, projectRoot })
  }
  if (deadIds.length === 0) return 0
  const deleteRelBySource = prepareOwnedRelationshipDelete(rawDb)
  const deleteRelByTarget = rawDb.prepare(`DELETE FROM brain_relationship WHERE target_symbol_id IN (SELECT id FROM brain_symbol WHERE file_id = ?)`)
  const deleteTaints = rawDb.prepare(`DELETE FROM brain_taint_flow WHERE source_symbol_id IN (SELECT id FROM brain_symbol WHERE file_id = ?) OR sink_symbol_id IN (SELECT id FROM brain_symbol WHERE file_id = ?)`)
  const deleteSymbols = rawDb.prepare(`DELETE FROM brain_symbol WHERE file_id = ?`)
  const deleteImports = rawDb.prepare(`DELETE FROM brain_import WHERE file_id = ?`)
  const deleteFile = rawDb.prepare(`DELETE FROM brain_file WHERE id = ?`)
  const tx = rawDb.transaction((ids: string[]) => {
    for (const id of ids) {
      deleteRelBySource.run(projectId, id, id.slice(projectId.length + 1))
      deleteRelByTarget.run(id)
      deleteTaints.run(id, id)
      // M72: same contract as the legacy taint delete above — a purged file's
      // rows must not outlive it in brain_security_flow.
      deleteSecurityFlowsForFile(rawDb, projectId, id)
      deleteSymbols.run(id)
      deleteImports.run(id)
      deleteFile.run(id)
    }
  })
  tx(deadIds)
  // R4 class: a removal nobody reports is a removal nobody can audit. The purge used to
  // return only a total, so "338 files left the index because they became IGNORED" and
  // "338 files left because they were deleted" were indistinguishable in every log and
  // every record. Report the split.
  if (deadIds.length > 0) {
    log.info("purged files", {
      total: deadIds.length,
      deletedFromDisk: deadIds.length - ignoredIds.length,
      excludedByIgnoreFile: ignoredIds.length,
    })
  }
  return deadIds.length
}

export interface BoundedPostProcessingResult {
  phases: PostProcessingPhaseTiming[]
  totalMs: number
  repairedInEdges: number
  purgedDeletedFiles: number
  touchedSymbols: number
  /** Rows THIS RUN stored whose target was decided by the shared resolution
   *  deciders over the complete tables — the four name arms (own-file then
   *  project-wide) plus the `<module>:<item>` resolver — scoped to the files it
   *  re-stored. Separate from `repairedInEdges`, which measures rows the FK had
   *  already cleared; this counts the rows with no decider at all before this
   *  phase existed. 0 on a run whose deciders had nothing to bind. */
  resolvedStoredEdges: number
  /** Captured in-edges that could NOT be re-pointed and survive as unresolved
   *  rows (their target symbol is genuinely gone). `repairInEdges` has written
   *  this since M40 and the phase logged it; it was never RETURNED, so a caller
   *  reading the run's own report could not see the remainder. */
  stillUnresolvedInEdges: number
  /** Pre-M59 rows (`line_number = 0`) healed to NULL by this run's repair
   *  (M59/#821). Written by the repair, logged in the phase, and — before this —
   *  absent from the result the caller sees: the M59 gate reads
   *  `derived.healedZeroLines` and read `undefined` while the heal itself worked. */
  healedZeroLines: number
  /** In-edges re-pointed through the shared `<module>:<item>` resolver. */
  importResolvedInEdges: number
}

/**
 * The bounded incremental post-pass. `snapshot` must come from snapshotInEdges
 * taken BEFORE the parse; `touchedFiles` are the absolute paths re-parsed this run.
 */
export async function runBoundedPostProcessing(
  projectId: ProjectID,
  opts: {
    projectPath: string
    touchedFiles: string[]
    snapshot: InEdgeSnapshotRow[]
    logger?: { log: (...args: any[]) => void; write: (s: string) => void }
  },
): Promise<BoundedPostProcessingResult> {
  const _log = opts.logger ?? { log: (...args: any[]) => console.log(...args), write: (s: string) => process.stdout.write(s) }
  const start = Date.now()
  const phases: PostProcessingPhaseTiming[] = []
  const recordPhase = (name: PostProcessingPhaseTiming["name"], ms: number, outcome: PostProcessingPhaseTiming["outcome"]) => {
    phases.push({ name, ms, outcome })
  }

  const touchedFileIds = opts.touchedFiles.map((f) => `${projectId}:${path.relative(opts.projectPath, f)}`)
  const rawDb = await BrainDatabase.getRawInstance(projectId)

  // Touched symbol ids (post-parse, deterministic) + edge targets whose
  // in-degree changed (gravity scope must include them).
  let touchedSymbols: string[] = []
  for (let i = 0; i < touchedFileIds.length; i += 500) {
    const chunk = touchedFileIds.slice(i, i + 500)
    const placeholders = chunk.map(() => "?").join(",")
    const rows = rawDb.prepare(`SELECT id FROM brain_symbol WHERE project_id = ? AND file_id IN (${placeholders})`).all(projectId, ...chunk) as any[]
    touchedSymbols.push(...rows.map((r) => r.id))
  }
  const targets: string[] = []
  for (let i = 0; i < touchedSymbols.length; i += 500) {
    const chunk = touchedSymbols.slice(i, i + 500)
    const placeholders = chunk.map(() => "?").join(",")
    const rows = rawDb.prepare(`SELECT DISTINCT target_symbol_id AS t FROM brain_relationship WHERE project_id = ? AND source_symbol_id IN (${placeholders}) AND target_symbol_id IS NOT NULL`).all(projectId, ...chunk) as any[]
    targets.push(...rows.map((r) => r.t))
  }
  const gravityScope = Array.from(new Set([...touchedSymbols, ...targets]))

  // 1. in-edge repair
  let repairedInEdges = 0
  let resolvedStoredEdges = 0
  let stillUnresolvedInEdges = 0
  let healedZeroLines = 0
  let importResolvedInEdges = 0
  const repairOut: { stillUnresolved?: number; healedZeroLines?: number; importResolvedInEdges?: number } = {}
  {
    const _t = Date.now()
    try {
      // UNION (main): the repair UPDATEs surviving rows in place and needs the touched FILE ids for
      // its by-name pass, plus an out-object so the remainder and the legacy-zero heal are REPORTED
      // rather than hidden. This branch's caller passed neither.
      repairedInEdges = await repairInEdges(projectId, opts.snapshot, { fileIds: touchedFileIds, out: repairOut })
      recordPhase("relationships", Date.now() - _t, "ok")
      if (repairedInEdges > 0) _log.log(`  bounded: re-pointed ${repairedInEdges} cross-file edge(s) into re-parsed files`)
      if ((repairOut.stillUnresolved ?? 0) > 0) _log.log(`  bounded: ${repairOut.stillUnresolved} in-edge(s) survive unresolved (target symbol gone; named in the index report)`)
      if ((repairOut.healedZeroLines ?? 0) > 0) _log.log(`  bounded: healed ${repairOut.healedZeroLines} legacy zero line(s) (M59/#821)`)
      if ((repairOut.importResolvedInEdges ?? 0) > 0) _log.log(`  bounded: ${repairOut.importResolvedInEdges} in-edge(s) re-pointed by the <module>:<item> resolver`)
      stillUnresolvedInEdges = repairOut.stillUnresolved ?? 0
      healedZeroLines = repairOut.healedZeroLines ?? 0
      importResolvedInEdges = repairOut.importResolvedInEdges ?? 0
    } catch (e: any) {
      recordPhase("relationships", Date.now() - _t, "failed")
      log.warn("bounded in-edge repair failed", { error: e?.message })
    }
  }

  // 2. relationship resolution — SCOPED: repaired in-edges target symbols in
  // touched files by construction, so a temp table of just those symbols
  // resolves them in O(touched). storeResults' final flush already resolved
  // the re-parsed file's own new edges (skipResolution=false on the last batch).
  {
    const _t = Date.now()
    try {
      if (touchedFileIds.length > 0) {
        rawDb.run(`CREATE TEMP TABLE IF NOT EXISTS _m40_touched (id TEXT PRIMARY KEY, name TEXT, qualified_name TEXT)`)
        rawDb.run(`DELETE FROM _m40_touched`)
        for (let i = 0; i < touchedFileIds.length; i += 500) {
          const chunk = touchedFileIds.slice(i, i + 500)
          const placeholders = chunk.map(() => "?").join(",")
          rawDb.prepare(`INSERT OR IGNORE INTO _m40_touched (id, name, qualified_name) SELECT id, name, qualified_name FROM brain_symbol WHERE project_id = ? AND file_id IN (${placeholders})`).run(projectId, ...chunk)
        }
        // M40.A4 portable + set-based. #738 root cause: the original single
        // correlated INSERT..SELECT referenced the outer column r.target_external
        // inside the subquery's ORDER BY. Bun's SQLite 3.53 accepts that; Node's
        // better-sqlite3 bundles 3.49.2, which REJECTS it ("no such column:
        // r.target_external") — and production `bin/bb` runs under Node, so every
        // CLI index failed this phase and marked itself partial. All verifier
        // gates ran under bun, which is how it survived. Replacement (proven
        // equivalent on BOTH runtimes by script/m54/probe-738-sqlite.ts):
        // two-pass JOIN + INSERT OR IGNORE — pass A matches qualified_name (its
        // rows win via OR IGNORE), pass B fills bare-name matches; MIN(t.id)
        // preserves the original's deterministic lowest-id tie-break. No
        // correlated subquery, no outer-column reference anywhere.
        rawDb.run(`CREATE TEMP TABLE IF NOT EXISTS _m40_match (rel_id TEXT PRIMARY KEY, symbol_id TEXT)`)
        rawDb.run(`DELETE FROM _m40_match`)
        const m40RelFilter = `r.project_id = ?
            AND r.target_symbol_id IS NULL AND r.target_external IS NOT NULL AND r.target_external != ''
            AND r.id LIKE '%:m40'`
        rawDb.prepare(`INSERT OR IGNORE INTO _m40_match (rel_id, symbol_id)
          SELECT j.rel_id, MIN(j.symbol_id) FROM (
            SELECT r.id AS rel_id, t.id AS symbol_id
            FROM brain_relationship r JOIN _m40_touched t ON t.qualified_name = r.target_external
            WHERE ${m40RelFilter}
          ) j GROUP BY j.rel_id`).run(projectId)
        rawDb.prepare(`INSERT OR IGNORE INTO _m40_match (rel_id, symbol_id)
          SELECT j.rel_id, MIN(j.symbol_id) FROM (
            SELECT r.id AS rel_id, t.id AS symbol_id
            FROM brain_relationship r JOIN _m40_touched t ON t.name = r.target_external
            WHERE ${m40RelFilter}
          ) j GROUP BY j.rel_id`).run(projectId)
        rawDb.prepare(`
          UPDATE brain_relationship
          SET target_symbol_id = m.symbol_id,
              time_updated = strftime('%s','now') * 1000
          FROM _m40_match m
          WHERE brain_relationship.id = m.rel_id
            AND brain_relationship.project_id = ?
            AND m.symbol_id IS NOT NULL
        `).run(projectId)
      }
      recordPhase("relationships", Date.now() - _t, "ok")
    } catch (e: any) {
      recordPhase("relationships", Date.now() - _t, "failed")
      log.warn("bounded relationship resolution failed", { error: e?.message })
    }
  }

  // 2b. resolution of the rows THIS RUN STORED — the deciders the full pass runs
  // ─────────────────────────────────────────────────────────────────────────
  // The store's insert path decides only what a row's own file proves (J12): a
  // cross-file name is deferred to the passes that read the COMPLETE tables. A
  // full index runs them; a bounded run ran none of them, so a re-stored file's
  // own cross-file edge had no decider and stayed NULL — the store then held a
  // `calls` row with no target for a symbol the project resolves, and a graph
  // read answers it as "nothing calls this" with `truncated: false`.
  // MEASURED before this phase (`script/m65/probe-refresh-resolution.ts`): a
  // two-file fixture's cross-file call went 1 bound row → 2 unresolved rows on
  // a `reindexFilesParallel` refresh of the calling file, 0 bound to the target.
  //
  // These are CALLS to the shared deciders, not rules copied here: the name
  // strategies (own file → project, all four arms, in the full pass's order) and
  // the `<module>:<item>` import resolver. Reads are project-wide and
  // writes are scoped to changed files and importers of changed modules.
  if (touchedFileIds.length > 0) {
    const _t = Date.now()
    try {
      // A newly available module can resolve rows in files that were not parsed
      // in this run. Use the resolver's own path candidates to find those importers.
      const touchedPaths = new Set(opts.touchedFiles.map(file => path.relative(opts.projectPath, file).split(path.sep).join("/")))
      const resolutionFileIds = [...new Set([...touchedFileIds, ...relativeImporterFileIds(rawDb, projectId, touchedPaths)])]
      // The shared resolvers bind several SQL parameters per file. Bound each
      // batch so a widely imported module cannot exhaust SQLite's parameter limit.
      for (let i = 0; i < resolutionFileIds.length; i += 400) {
        const sourceFileIds = resolutionFileIds.slice(i, i + 400)
        // Same refutation on the bounded path: an incremental run's project index is a
        // subset, so its analyzer's locality verdict answers `unknown` for a module the
        // store holds as internal. See `refuteUnprovableExternalClaims`.
        try {
          refuteUnprovableExternalClaims(rawDb as any, projectId)
        } catch {}
        const named = resolveNameTargets(rawDb as any, projectId, { sourceFileIds })
        const dotted = resolveDottedTargets(rawDb as any, projectId, { sourceFileIds })
        const imports = resolveImportTargets(rawDb as any, projectId, { onlySourceFileIds: sourceFileIds })
        // Keep the full pass's order. The ranked pass can correct an earlier candidate.
        const ranked = resolveRankedBareNameTargets(rawDb as any, projectId, { sourceFileIds })
        resolvedStoredEdges += named.resolved + dotted.resolved + imports.resolved + ranked.resolved
      }
      if (resolvedStoredEdges > 0) {
        _log.log(`  bounded: resolved ${resolvedStoredEdges} relationship row(s) in changed files or their importers`)
      }
      recordPhase("relationships", Date.now() - _t, "ok")
    } catch (e: any) {
      recordPhase("relationships", Date.now() - _t, "failed")
      log.warn("bounded stored-row resolution failed", { error: e?.message })
    }
  }

  // Match the full pass's authoritative receiver channel after name-based
  // repair. A changed or deleted base can affect callers in untouched files,
  // including previously unresolved calls, so receiver lookup reads across the
  // project. Reconciliation writes only targets that actually changed; it does
  // not clear and rewrite every owner-carrying relationship on each refresh.
  {
    const _t = Date.now()
    try {
      const owners = resolveMemberTargetsByOwner(rawDb as any, projectId, { reconcile: true })
      // RUBY-SCOPED, AND DELIBERATELY A SEPARATE PASS RATHER THAN A WIDER `CLASS_LIKE`.
      //
      // `resolveMemberTargetsByOwner` resolves a receiver-carrying row only against owners in
      // CLASS_LIKE = [class, interface, trait, enum], which is the kind filter the php reason-census
      // priced. Ruby's `Sinatra::Helpers`, `Sinatra::ContentFor` and a test harness's
      // `RouteAddedTest` are `symbol_type='module'`, so every such row misses the owner lookup and
      // keeps a withdrawal it should not have. Measured: 49 withdrawn ruby rows have a target
      // declared under the same owner in the same file, 45 of them module-owned.
      //
      // Widening CLASS_LIKE would move php/ts/js/java/python in the same commit; this pass's only
      // door is `lower(sf.language)='ruby'`, so no other language can change. See
      // `ruby-module-owner-resolution.ts` for the rule and the measured decline counts (181 of 287
      // module-owned rows stay declined because several modules share the owner spelling).
      let _rubyMod: any = null
      try {
        _rubyMod = resolveRubyModuleOwners(rawDb as any, projectId)
        if (_rubyMod.bound > 0) {
          log.info("ruby module-owner bindings", { bound: _rubyMod.bound, scanned: _rubyMod.scanned })
        }
      } catch (e: any) {
        log.warn("ruby module-owner resolution skipped", { error: e?.message ?? String(e) })
      }
      // The markdown lane's structural-referent arm. It resolves the two classes of markdown
      // referential edge whose referent is a TERMINAL FACT about the file model — a link whose
      // target IS a published document symbol named by its own relative_path, and a `#fragment`
      // the edge's own file declares as a heading — and it writes the gate's refusal half, with a
      // named reason, for every row it does not bind.
      //
      // WIRED HERE BECAUSE THE LANE DID NOT WIRE IT. The lane built and falsified this resolver but
      // left it reachable only from its own gate script, so its measured 277/461 was a measurement
      // of a script and not of the index. A resolver that no production path calls resolves
      // nothing, and reporting its number as a fix is the exact failure mode this campaign keeps
      // finding in other people's work.
      const overrides = reconcilePhpProjectOverrides(rawDb as any, projectId)
      const types = reconcilePhpTypeTargets(rawDb as any, projectId)
      const functions = reconcilePhpFunctionTargets(rawDb as any, projectId)
      touchedSymbols.push(...functions.changedSourceIds)
      gravityScope.push(...functions.changedSourceIds, ...functions.changedTargetIds)
      touchedSymbols.push(...types.changedSourceIds)
      gravityScope.push(...types.changedSourceIds, ...types.changedTargetIds)
      touchedSymbols.push(...overrides.changedSourceIds)
      gravityScope.push(...overrides.changedSourceIds, ...overrides.changedTargetIds)
      if (overrides.insertedOrUpdated || overrides.withdrawn) _log.log(`  bounded: reconciled ${overrides.insertedOrUpdated} PHP override(s), withdrew ${overrides.withdrawn}`)
      if (owners.reconciledChanges) _log.log(`  bounded: reconciled ${owners.reconciledChanges} receiver-owned relationship row(s)`)

      // SC-6: ancestry recovered from heritage EDGES because the stored column was empty.
      // Report it, because the whole point of the fallback is that the class graph exists for
      // languages whose `super_types` never fills — and a silent fallback is indistinguishable
      // from "the column was already fine".
      if (owners.heritageFilledFromEdges) {
        _log.log(`  bounded: derived ancestry from extends/implements edges for ${owners.heritageFilledFromEdges} class-like symbol(s) with no stored super_types`)
      }
      recordPhase("relationships", Date.now() - _t, "ok")
    } catch (e: any) {
      recordPhase("relationships", Date.now() - _t, "failed")
      log.warn("bounded receiver resolution failed", { error: e?.message })
    }
  }

  // ── 2e. `is_cross_file` for every relationship row this run touched ──────
  //
  // THE DEFECT THIS CLOSES (found by M65's refresh-parity, 2026-12-17). A bounded
  // refresh wrote a CROSS-FILE edge with `is_cross_file = 0`. Not a lost call and
  // not a missing target — the endpoints, the line and the binding basis were all
  // correct; only the flag lied. Measured on a two-file TypeScript fixture:
  //
  //   full index:  {"t":"imports","cf":1,"s":"src/b.ts","g":"src/a.ts:refTargetTs"}
  //   refreshed:   {"t":"imports","cf":0,"s":"src/b.ts","g":"src/a.ts:refTargetTs"}
  //
  // WHY IT MATTERS MORE THAN A FLAG. `src/brain/cross-file.ts` records that this
  // column is what the enrichment pass renders as the agent-readable sentence
  // "across files", and what `bb_migrate` (as `isCrossFile`) and `bb_visualize`
  // read. A row that says "same file" about a cross-file target is a stored
  // falsehood a reader cannot tell from a fact — the same class of harm IDX-016/
  // IDX-017 were opened for.
  //
  // WHY IT WAS STILL WRONG AFTER `cross-file.ts` EXISTED. That module's own header
  // argues the rule must be stated ONCE, because "a rule spelled once per writer is
  // N chances to forget". The rule was stated once — and then adopted by exactly one
  // writer (`member-owner-resolution.ts`). The path that stores a REFRESHED file's
  // rows carried none, so its rows kept the default 0. Grepping for the shared helper
  // is how that stays invisible: the defect is an ABSENCE of a call, which no grep for
  // a call can find.
  //
  // So the reconciliation lives at the END of the pass rather than inside each
  // writer: every row whose SOURCE or TARGET this run re-parsed now has its flag
  // re-derived from the same `crossFileSql` the one correct writer uses. That is
  // one statement, it covers writers that do not exist yet, and a new resolver
  // cannot reintroduce this by forgetting — there is nothing to remember.
  //
  // SCOPE, NOT A TABLE SWEEP: only rows with an endpoint in a re-parsed file. A
  // full pass already derives the flag correctly for every row it writes, and
  // rewriting the whole table on each edit would be a different (and much larger)
  // change than the one this defect needs.
  {
    const _t = Date.now()
    try {
      if (touchedFileIds.length > 0) {
        // The touched file ids go through a temp table so a wide refresh cannot
        // exhaust SQLite's bound-parameter limit in this statement.
        rawDb.run(`CREATE TEMP TABLE IF NOT EXISTS _cf_touched (id TEXT PRIMARY KEY)`)
        rawDb.run(`DELETE FROM _cf_touched`)
        const insert = rawDb.prepare(`INSERT OR IGNORE INTO _cf_touched (id) VALUES (?)`)
        for (const id of touchedFileIds) insert.run(id)
        const touchedSymbolsSql = `(SELECT id FROM brain_symbol WHERE file_id IN (SELECT id FROM _cf_touched))`
        // FILE-LEVEL ROWS NEED THEIR OWN TERM, and that is the shape this defect was
        // found on. When the analyzer's actor is a MODULE (a file-level
        // `imports`/`exports`/`uses`), `source_symbol_id` is NULL and `source_external`
        // carries the path. A symbol-id-only scope matched nothing for exactly the rows
        // that were wrong, and the first version of this fix changed zero rows for that
        // reason. `source_external` holds a project-relative `brain_file.relative_path`.
        const touchedPathsSql = `(SELECT relative_path FROM brain_file WHERE id IN (SELECT id FROM _cf_touched))`
        const inScope = `(source_symbol_id IN ${touchedSymbolsSql} OR target_symbol_id IN ${touchedSymbolsSql}
              OR source_external IN ${touchedPathsSql} OR target_external IN ${touchedPathsSql})`
        // The SAME expression the one correct writer uses. `crossFileSql` keeps an
        // undecidable row's previous value rather than asserting "same file" over an
        // endpoint it cannot resolve (the second half of IDX-016).
        const sql = crossFileSql()
        const changed = rawDb
          .prepare(`UPDATE brain_relationship SET is_cross_file = ${sql} WHERE project_id = ? AND ${inScope} AND is_cross_file IS NOT ${sql}`)
          .run(projectId)
        const fixed = Number(changed?.changes ?? 0)
        if (fixed > 0) _log.log(`  bounded: re-derived is_cross_file on ${fixed} touched relationship row(s)`)
        recordPhase("relationships", Date.now() - _t, "ok")
      }
    } catch (e: any) {
      recordPhase("relationships", Date.now() - _t, "failed")
      log.warn("bounded is_cross_file reconciliation failed", { error: e?.message })
    }
  }

  // 3. enrichment — scoped to touched sources
  {
    const _t = Date.now()
    try {
      const { enrichRelationships } = await import("../brain/brain-relationship-enrichment")
      await enrichRelationships(projectId, undefined, { sourceSymbolIds: touchedSymbols })
      recordPhase("enrichment", Date.now() - _t, "ok")
    } catch (e: any) {
      recordPhase("enrichment", Date.now() - _t, "failed")
      log.warn("bounded enrichment failed", { error: e?.message })
    }
  }

  // ── 3a. THE BINDING GATES, WHICH THIS ARM NEVER RAN (L1/W2) ────────────────
  //
  // XL-4: THE ORDER IN THIS COMMENT WAS WRONG, AND THE CODE FOLLOWED IT.
  //
  // It said the full pass runs the gates BEFORE `applyCrossLanguageEvidence`. Measured at
  // HEAD, the full pass does the OPPOSITE — `applyCrossLanguageEvidence` at :7027, then
  // `applyP02BindingGates` at :7038. An independent verifier caught the inversion and I
  // reproduced it, so this arm had the order backwards relative to the pass it claims to
  // mirror, inside the very block added to make the two agree.
  //
  // The difference is not cosmetic. A gate that runs BEFORE evidence judges a row no
  // mechanism has certified yet, so it WITHDRAWS the hand-off and the evidence pass then has
  // nothing left to certify. A/B on identical fixture state: gate-first leaves bound 1 -> 0;
  // evidence-first leaves bound 1 with mechanism 1.
  //
  // The block now runs AFTER the evidence pass (below), which is what "in the full pass's own
  // order" actually means. This bounded arm also previously never called EITHER gate, so a
  // `--changed` run stored and CERTIFIED bindings the full pass refuses — that part was
  // correct and is kept.
  //
  // MEASURED on this index (7,291 files / 776,577 edges): `is_cross_language = 1`
  // on 2 edges, but the population whose ENDPOINTS sit in different languages is
  // 763 — dominated by exactly what the gate exists to refuse:
  //   - 74 bash -> typescript, every one a shell BUILTIN bound to a TS symbol
  //     (`cat` 28, `tail` 37, `dirname` 3, `basename` 2, `cp` 2, HOME, TS)
  //   - 266 typescript -> markdown, the literal string `Number` binding to the
  //     TypeScript `Number` type (edge count 298 on the `references` label)
  //   - 232 typescript -> javascript build artifacts
  // Replaying this gate's own predicate over the current store returns 314 `calls`
  // rows it WOULD unbind — they are bound because this arm never asked.
  //
  // Called here, in the full pass's own order and as the same functions (not a
  // copy), scoped to the changed files and their importers. Idempotent.
  // The full pass records no separate phase for the gates — they are part of the
  // relationships phase's own accounting, so this arm records none either.

  // 3b. macro binding + cross-language evidence, SCOPED to what this run touched.
  //
  // A bounded run re-stores a changed file's rows unresolved-then-resolved; its
  // macro calls and its cross-language flags are derived data like any other and
  // go stale in exactly the same way. Both passes are idempotent and both take a
  // scope, so the work is O(touched) rather than a project sweep — and the same
  // code, not a second implementation, is what runs.
  {
    const _t = Date.now()
    try {
      const macroBind = applyMacroIncludeBinding(rawDb as any, projectId)
      if (macroBind.scanned > 0 && (macroBind.reboundDirect + macroBind.reboundTransitive + macroBind.reboundByOrder + macroBind.unresolvedNotReachable) > 0) {
        _log.log(
          `  bounded: macro include-graph binding — ${macroBind.reboundDirect} direct, ${macroBind.reboundTransitive} transitive, ` +
            `${macroBind.reboundByOrder} by order, ${macroBind.unresolvedNotReachable} withdrawn as unreachable`,
        )
      }
      const xl = applyCrossLanguageEvidence(rawDb as any, projectId, { touchedFileIds })
      recordPhase("crossLanguage", Date.now() - _t, xl.unavailable ? "failed" : "ok")
      if (xl.unavailable) {
        writeCrossLanguagePhaseOutcome(rawDb as any, projectId, { unavailable: xl.unavailable })
        _log.log(`  ⚠ bounded cross-language evidence UNAVAILABLE: ${xl.unavailable}`)
      } else if (xl.totalFlagged > 0) {
        _log.log(`  bounded: cross-language evidence — ${xl.totalFlagged} evidenced edge(s) in this project`)
      }
    } catch (e: any) {
      recordPhase("crossLanguage", Date.now() - _t, "failed")
      try {
        writeCrossLanguagePhaseOutcome(rawDb as any, projectId, { unavailable: e?.message ?? String(e) })
      } catch {}
      log.warn("bounded cross-language evidence failed", { error: e?.message })
    }
    // Re-pair bridge facts project-wide (cheap: reads the facts table). A bounded
    // index changes one file's facts; the link table is derived data, so re-derive
    // it rather than leaving stale links pointing at withdrawn facts.
    try {
      pairStoredBridgeFacts(rawDb as any, projectId)
    } catch (pairErr: any) {
      log.warn("bounded bridge fact pairing failed", { error: pairErr?.message })
    }
  }


  if (touchedFileIds.length > 0) {
    try {
      applyP02PackageScopedBinding(rawDb as any, projectId)
      const boundedGateStats = applyP02BindingGates(rawDb as any, projectId)
      if (boundedGateStats.unbound > 0) {
        _log.log(`  bounded: binding gates withdrew ${boundedGateStats.unbound} name-coincidence binding(s)`)
      }
      // ── ORDER FIX (2026-12-17): THE REFERENT RESOLVERS RUN AFTER THE GATES ────
      //
      // `applyFileClaimResolution`'s own contract says "It runs AFTER `applyP02BindingGates` on
      // both paths, deliberately. Gate 1 withdraws a binding whose target lives in a non-code
      // language, and a document file's identity symbol IS such a target, so running before the
      // gate would have every binding withdrawn on the next pass." The full path obeys that.
      // The BOUNDED path did not — it called both resolvers ~200 lines earlier, BEFORE the
      // gates — so a refresh bound a markdown `uses` edge to its document symbol and then had
      // the gate withdraw it, storing `refused-non-code-target-language` where a full index of
      // the same source stores a BOUND row. Measured on the two-file markdown fixture:
      //   full    uses|a.md -> bound
      //   refresh uses|a.md -> refused-non-code-target-language
      // That is the parity defect m65 reports for markdown, and it is a consequence of call
      // order rather than of either arm being wrong.
      applyMarkdownStructuralReferents(rawDb as any, projectId, _log)
      applyFileClaimResolution(rawDb as any, projectId, _log)
      // The `contains` line-hint pass, which lived only in the full pass — so a refresh
      // re-stored a changed file's `contains` rows unresolved and nothing ever bound them.
      const containsBound = applyContainsLineHint(rawDb as any, projectId)
      if (containsBound > 0) _log.log(`  bounded: bound ${containsBound} \`contains\` row(s) by the line hint`)
      // BOUNDED-PATH BINDING RESOLUTION (TS-R-055 parity, round 4): the full path runs
      // `buildBindingIndex` + `resolveImportBoundTargets` before its TS passes; the bounded path
      // had only `applyFileClaimResolution`, so an import-bound edge (and the workspace-package
      // specifier binding TS-R-055 adds) was attached by a full index and never re-attached by a
      // `--changed` refresh. Same order as the full path: gates first, then the binders.
      try {
        const bBindingIndex = buildBindingIndex(rawDb as any, projectId)
        const bBound = resolveImportBoundTargets(rawDb as any, projectId, {
          index: bBindingIndex.index,
          // PY-R5-02: the FULL path passes python here; the bounded path did not, so a
          // `--changed` refresh of a Python file dropped the import-bound bindings the full
          // pass makes and left them NULL until a full re-index. Same list at both sites.
          languages: ["javascript", "jsx", "typescript", "tsx", "vue", "python"],
        })
        if (bBound.attached + bBound.corrected > 0) {
          _log.log(
            `  bounded: import-bound binding resolution attached ${bBound.attached}, corrected ${bBound.corrected} ` +
              `of ${bBound.scanned} scanned`,
          )
        }
      } catch (e: any) { log.warn("bounded import-bound binding resolution failed", { error: e?.message }) }
      // TYPESCRIPT STORE PASSES ON THE BOUNDED PATH (TS-B-008).
      //
      // These five run on the full post-processing path but not on a `--changed` refresh, so a
      // refreshed file left alias-rebound, same-file field-access, i13-scoping, lib-external and
      // super-self-binding rows unapplied until the next full post. Each pass is idempotent (it
      // selects rows in the state no earlier arm settled, and a rerun acts on 0), and each is
      // project-scoped but cheap on a store with no TS: one indexed query. They run in the same
      // relative order as the full path: i13 -> alias (BINDS, before the lib arm) -> lib externals
      // -> field-access restore (after the gates that wrote the policy) -> super self-binding.
      try {
        const bI13 = applyI13ScopingRefusal(rawDb as any, projectId)
        if (bI13.withdrawn > 0) _log.log(`  bounded: typescript i13 scoping withdrew ${bI13.withdrawn} of ${bI13.scanned}`)
      } catch (e: any) { log.warn("bounded typescript i13 failed", { error: e?.message }) }
      try {
        const bAlias = applyTypeScriptAliasRebind(rawDb as any, projectId)
        if (bAlias.rebound > 0) _log.log(`  bounded: typescript alias rebind rebound ${bAlias.rebound} of ${bAlias.scanned}`)
      } catch (e: any) { log.warn("bounded typescript alias rebind failed", { error: e?.message }) }
      try {
        const bNs = resolveTypeScriptNamespaceOwners(rawDb as any, projectId)
        if (bNs.bound > 0) _log.log(`  bounded: typescript namespace owner bound ${bNs.bound} of ${bNs.scanned}`)
      } catch (e: any) { log.warn("bounded typescript namespace owner failed", { error: e?.message }) }
      try {
        const bPathAlias = applyTypeScriptPathAliasResolution(rawDb as any, projectId)
        if (bPathAlias.bound > 0 || bPathAlias.importRowsCleared > 0)
          _log.log(`  bounded: typescript path-alias bound ${bPathAlias.bound}, cleared ${bPathAlias.importRowsCleared}`)
      } catch (e: any) { log.warn("bounded typescript path-alias resolution failed", { error: e?.message }) }
      try {
        const bLib = applyTypeScriptLibExternalDeclaration(rawDb as any, projectId)
        if (bLib.declared > 0) _log.log(`  bounded: typescript lib externals declared ${bLib.declared} of ${bLib.scanned}`)
      } catch (e: any) { log.warn("bounded typescript lib externals failed", { error: e?.message }) }
      try {
        const bFar = applyTypeScriptFieldAccessRestore(rawDb as any, projectId)
        if (bFar.restored > 0) _log.log(`  bounded: typescript field-access restore restored ${bFar.restored} of ${bFar.scanned}`)
      } catch (e: any) { log.warn("bounded typescript field-access restore failed", { error: e?.message }) }
      try {
        const bExt = applyTypeScriptExternalReceiverDisposition(rawDb as any, projectId)
        if (bExt.declared + bExt.libReceiver > 0)
          _log.log(
            `  bounded: typescript external receivers declared ${bExt.declared} (owner ${bExt.ownerExternal}, barrel ${bExt.barrelExternal}), ` +
              `lib-global ${bExt.libReceiver} of ${bExt.libReceiverScanned}`,
          )
      } catch (e: any) { log.warn("bounded typescript external receiver disposition failed", { error: e?.message }) }
      try {
        const bSuper = applySuperSelfBindingRefusal(rawDb as any, projectId, ["kotlin", "java", "typescript", "tsx", "python"])
        if (bSuper.scanned > 0) _log.log(`  bounded: super self-binding withdrew ${bSuper.withdrawn} of ${bSuper.scanned}`)
      } catch (e: any) { log.warn("bounded super self-binding failed", { error: e?.message }) }
    } catch (e: any) {
      log.warn("bounded binding gates failed", { error: e?.message })
    }

    // ── JAVA GUARDS ON THE BOUNDED PATH (JAVA-R-B-005, review 2026-12-26) ────────────────
    //
    // The full pass runs nine `applyJava*` arms; the `--changed` arm ran NONE, so an
    // incremental refresh left stale Java bindings and refusals untouched until a full
    // re-post. The arms are idempotent and project-scoped (they select by
    // `target_symbol_id IS NOT NULL` and policy), so they are safe to run here; the
    // java-existence probe keeps a non-Java project from paying for them. Order is the full
    // pass's own order (`:13785-14098`).
    try {
      const hasJava = rawDb
        .prepare(`SELECT 1 AS x FROM brain_file WHERE project_id = ? AND language = 'java' LIMIT 1`)
        .get(projectId)
      if (hasJava) {
        applyJavaSuperSelfBindingRefusal(rawDb as any, projectId)
        applyJavaStaticImportPrecedenceGuard(rawDb as any, projectId)
        applyJavaOverrideSelfEdgeRefusal(rawDb as any, projectId)
        applyJavaCrossReactorRefusal(rawDb as any, projectId)
        applyJavaOverrideDeclaringTypeRebind(rawDb as any, projectId)
        applyJavaStaticReceiverRebind(rawDb as any, projectId)
        applyJavaUntypedReceiverRefusal(rawDb as any, projectId)
        applyJavaStaticCrossFileReceiverRebind(rawDb as any, projectId)
        applyJavaFieldVsMethodRebind(rawDb as any, projectId)
        applyJavaExternalDeclaration(rawDb as any, projectId)
      }
    } catch (e: any) {
      log.warn("bounded java guard passes failed", { error: e?.message })
    }
    // The analyzer-asserted-external pass runs on BOTH paths, for the reason every other arm in
    // this file records: a resolver wired to one index path is a correct answer nobody reaches.
    // Here it is LAST in the relation phase, after the gates above and after the bounded
    // resolution arms, because its whole eligibility is "resolution examined this row and bound
    // nothing" — running earlier would let it claim rows a later arm could still have bound.
    try {
      const asserted = declareAnalyzerAssertedExternals(rawDb as any, projectId)
      if (asserted.declared > 0) {
        _log.log(
          `  bounded: analyzer-asserted externals declared ${asserted.declared} of ${asserted.scanned} scanned`,
        )
      }
    } catch (e: any) {
      log.warn("bounded analyzer-asserted external declaration failed", { error: e?.message })
    }
  }
  // ── PY-B-002: THE RELATIONSHIP GUARDS RUN ON THE BOUNDED PATH TOO ────────────────────────────
  //
  // `runPostProcessing` runs r1 scoping, the Python receiver-root and qualified-base refusals, the
  // member-call name-only downgrade and the bound-row policy normalisation after resolution; the
  // `--changed` / refresh path ran NONE of them. A refreshed file therefore re-stored
  // `r1-qualified-name` / `r2-bare-name` / receiver-root rows the full pass withdraws or
  // downgrades, so the store's honesty depended on which run had written the last row — measured
  // on a two-file probe: full index stores `d.get` as `name-only`, a `--changed` refresh of the
  // caller re-stores it as `r2-bare-name`.
  //
  // The guards are the same functions, not copies, and they are idempotent: each acts only on rows
  // whose stored evidence contradicts the rule, so re-running them over untouched files can only
  // repair a row that was already wrong, never move a correct one. That is the property that makes
  // a project-wide guard safe here where the bounded path's scoped arms (`resolveNameTargets`
  // et al.) are not — those bind NULL targets and must stay scoped. This mirrors the full pass's
  // own order (resolution -> gates -> refusals -> refusals on the written evidence -> name-only ->
  // bound-row normalisation), with the already-scoped owner channel and P02 gates above.
  try {
    const r1Bounded = applyR1ScopingRefusal(rawDb as any, projectId)
    if (r1Bounded.withdrawn > 0 || r1Bounded.rebound > 0) {
      _log.log(
        `  bounded: r1 scoping withdrew ${r1Bounded.withdrawn}, rebound ${r1Bounded.rebound}, of ${r1Bounded.scanned} unscoped bare-leaf bindings`,
      )
    }
  } catch (e: any) {
    log.warn("bounded r1 scoping refusal failed", { error: e?.message })
  }
  try {
    const pyRootB = deriveProjectRoot(rawDb as any, projectId)
    const pyRecvB = applyPythonReceiverRootRefusal(rawDb as any, projectId, pyRootB ? { corpusRoot: pyRootB } : {})
    if (pyRecvB.withdrawn > 0) {
      _log.log(
        `  bounded: python receiver-root withdrew ${pyRecvB.withdrawn} of ${pyRecvB.scanned} ` +
          `(type-mismatch ${pyRecvB.withdrawnTypeMismatch}, no-class-owner ${pyRecvB.withdrawnNoClassOwner}, ` +
          `unknown-receiver ${pyRecvB.withdrawnUnknownReceiver}; kept ${pyRecvB.kept})`,
      )
    }
  } catch (e: any) {
    log.warn("bounded python receiver-root refusal failed", { error: e?.message })
  }
  try {
    const pyRootQ = deriveProjectRoot(rawDb as any, projectId)
    const pyQualB = applyPythonQualifiedBaseRefusal(rawDb as any, projectId, pyRootQ ? { corpusRoot: pyRootQ } : {})
    if (pyQualB.withdrawn > 0) {
      _log.log(
        `  bounded: python qualified-base withdrew ${pyQualB.withdrawn} of ${pyQualB.scanned} ` +
          `(kept ${pyQualB.kept}, unresolved ${pyQualB.skippedUnresolved})`,
      )
    }
  } catch (e: any) {
    log.warn("bounded python qualified-base refusal failed", { error: e?.message })
  }
  try {
    const nameOnlyB = applyMemberCallNameOnlyRefusal(rawDb as any, projectId, ["java", "python"])
    if (nameOnlyB.downgraded > 0) {
      _log.log(
        `  bounded: member-call name-only downgrade ${nameOnlyB.downgraded} of ${nameOnlyB.scanned} ` +
          `(proven ${nameOnlyB.skippedProven}, no receiver ${nameOnlyB.skippedNoReceiver})`,
      )
    }
  } catch (e: any) {
    log.warn("bounded member-call name-only refusal failed", { error: e?.message })
  }
  try {
    const polB = clearPolicyOnBoundRows(rawDb as any, projectId)
    if (polB.cleared > 0) {
      _log.log(`  bounded: disposition policy on bound rows cleared ${polB.cleared} of ${polB.contradictory}`)
    }
    const wdB = clearStaleWithdrawalOnBoundRows(rawDb as any, projectId)
    if (wdB.cleared > 0) _log.log(`  bounded: stale withdrawal on bound rows cleared ${wdB.cleared}`)
  } catch (e: any) {
    log.warn("bounded bound-row policy normalisation failed", { error: e?.message })
  }

  // 4. gravity — scoped to touched symbols + changed in-degree targets
  {
    const _t = Date.now()
    try {
      await calculateGravityScores(projectId, { symbolIds: gravityScope })
      recordPhase("gravity", Date.now() - _t, "ok")
    } catch (e: any) {
      recordPhase("gravity", Date.now() - _t, "failed")
      log.warn("bounded gravity failed", { error: e?.message })
    }
  }

  // 5. taint — legacy cross-symbol resolution (rollback only; see
  // resolveCrossSymbolTaints' own gate). Phase-1 leads are intra-symbol and need
  // no stitching, so the default path has nothing to do here.
  {
    const _t = Date.now()
    try {
      if (securityLegacyEnabled()) await resolveCrossSymbolTaints(projectId)
      recordPhase("taint", Date.now() - _t, "ok")
    } catch (e: any) {
      recordPhase("taint", Date.now() - _t, "failed")
      log.warn("bounded taint resolution failed", { error: e?.message })
    }
  }

  // 6. health — SQL aggregates, no per-row rewrites (measured, not assumed)
  {
    const _t = Date.now()
    try {
      await (await import("./project-health")).computeAndStoreProjectHealth(projectId)
      recordPhase("health", Date.now() - _t, "ok")
    } catch (e: any) {
      recordPhase("health", Date.now() - _t, "failed")
      log.warn("bounded health computation failed", { error: e?.message })
    }
  }

  // 7. deleted-file purge
  let purgedDeletedFiles = 0
  {
    const _t = Date.now()
    try {
      purgedDeletedFiles = await purgeDeletedFiles(projectId, opts.projectPath)
      recordPhase("integrity", Date.now() - _t, "ok")
      if (purgedDeletedFiles > 0) _log.log(`  bounded: purged ${purgedDeletedFiles} deleted file(s) from the index`)
    } catch (e: any) {
      recordPhase("integrity", Date.now() - _t, "failed")
      log.warn("bounded deleted-purge failed", { error: e?.message })
    }
  }

  // 8. the import lane (D1/D2/D3)
  //
  // A re-parsed file's `brain_import` rows were just re-inserted with
  // `resolved_symbol_id`/`package_name` NULL, and nothing on any incremental
  // path ever filled them — the same "derived data goes stale after --changed"
  // class this function exists to close. Scoped by construction rather than by
  // a WHERE clause: the pass resolves only rows that are still NULL, so a
  // project-wide call costs one table read and writes only what the run broke.
  //
  // It is reported as a phase because it WRITES; a failure here must not leave
  // the run reading `complete`.
  {
    const _t = Date.now()
    try {
      const lane = resolveImportLane(rawDb as any, String(projectId))
      recordPhase("importLane", Date.now() - _t, "ok")
      if (lane.internalResolved + lane.packageNamed > 0) {
        _log.log(
          `  bounded: import lane — ${lane.internalResolved} symbol(s), ${lane.packageNamed} package name(s)`,
        )
      }
    } catch (e: any) {
      recordPhase("importLane", Date.now() - _t, "failed")
      log.warn("bounded import lane resolution failed", { error: e?.message })
    }
  }

  return {
    phases,
    totalMs: Date.now() - start,
    repairedInEdges,
    purgedDeletedFiles,
    touchedSymbols: touchedSymbols.length,
    resolvedStoredEdges,
    stillUnresolvedInEdges,
    healedZeroLines,
    importResolvedInEdges,
  }
}

// Dir-mode change detection scoped to a subdirectory, always computed against
// the PROJECT ROOT so stored file keys never move. Driving the walk from a
// subdirectory used to re-key every row ("mod.ts" instead of "src/mod.ts"),
// which duplicated files and symbols and corrupted scoped reads.
//
// TWO RULES MAKE A DELETE SAFE, and both exist because a directory walk is a
// PARTIAL view of the corpus, never the whole of it:
//
//   1. A row may be marked deleted ONLY when the file is genuinely absent from
//      disk (stat says ENOENT). Walk absence is not evidence of deletion: a
//      skip rule, an unreadable directory, a file that grew past the parse
//      limit or a symlink all produce "not seen" for a file that is still
//      there. This check used to be absent, and an edit anywhere in a tree
//      containing vendor/ silently purged every stored vendor file (walk
//      skipped the directory, deletion was inferred from not seeing it).
//   2. The walk's skip set must match what DISCOVERY indexes. `vendor` is
//      deliberately not skipped by discovery — it is first-party source in Go
//      and in repositories that keep curated code under src/vendor — so it is
//      not skipped by this walk either. A name that is a build directory in
//      one ecosystem and source in another cannot be judged by the name alone,
//      which is why rule 1 is the invariant and the skip list is only a cost
//      optimisation.
const DIR_WALK_SKIP_DIRS = new Set([".git", "node_modules", "dist", "build", "out", "coverage", ".next", "target", "__pycache__", ".venv", "venv"])
const DIR_WALK_SIZE_LIMIT = 5 * 1024 * 1024

/** True unless the path is provably GONE. Unreadable is not gone: only ENOENT deletes a row. */
async function stillOnDisk(absolutePath: string): Promise<boolean> {
  try {
    await stat(absolutePath)
    return true
  } catch (e: any) {
    return e?.code !== "ENOENT"
  }
}

export async function collectDirChanges(
  projectId: ProjectID,
  root: string,
  dir: string,
): Promise<FileChange[]> {
  const rawDb = await BrainDatabase.getRawInstance(projectId)
  const rows = rawDb
    .prepare(`SELECT path, last_modified, size_bytes FROM brain_file WHERE project_id = ?`)
    .all(projectId) as { path: string; last_modified: number; size_bytes: number }[]
  const stored = new Map(rows.map((r) => [r.path, r]))
  const changes: FileChange[] = []
  // Test seam (BB_TEST_HOOKS=1 only) that reproduces the OLD behaviour exactly:
  // `vendor` skipped by the walk AND deletion inferred from walk absence. The gate
  // for the deletion guard flips it on to prove the guard is load-bearing.
  const legacyWalkDelete = process.env.BB_TEST_HOOKS === "1" && process.env.BB_TEST_DIR_DELETE_BY_WALK === "1"
  const seen = new Set<string>()
  const walk = async (d: string): Promise<void> => {
    let entries
    try { entries = await readdir(d, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      if (e.isDirectory()) {
        if (DIR_WALK_SKIP_DIRS.has(e.name)) continue
        if (legacyWalkDelete && e.name === "vendor") continue
        await walk(path.join(d, e.name))
        continue
      }
      if (!e.isFile()) continue
      const p = path.join(d, e.name)
      let st
      try { st = await stat(p) } catch { continue }
      if (st.size > DIR_WALK_SIZE_LIMIT) continue
      seen.add(p)
      // A candidate the indexer would DECLINE is not a change: reporting it would
      // make a settled tree answer `candidates: N, processed: 0` on every call
      // (measured: 80 such paths on a real 564-file corpus) and an agent would
      // read that as work found. Eligibility is the indexer's own gate.
      if (!hasValidExtension(p) || shouldSkip("/" + path.relative(root, p))) continue
      const row = stored.get(p)
      if (!row) changes.push({ path: p, type: "added" })
      else if (Math.floor(row.last_modified) !== Math.floor(st.mtimeMs) || row.size_bytes !== st.size) changes.push({ path: p, type: "modified" })
    }
  }
  const base = path.resolve(dir)
  await walk(base)
  const basePrefix = base.endsWith(path.sep) ? base : base + path.sep
  // Rule 1 above: walk absence is NOT deletion. Only the seam above can restore
  // the old inference, and it is never reachable in a normal run.
  for (const p of stored.keys()) {
    if (!p.startsWith(basePrefix) || seen.has(p)) continue
    if (legacyWalkDelete || !(await stillOnDisk(p))) changes.push({ path: p, type: "deleted" })
  }
  return changes
}

export async function reindexFilesParallel(
  projectId: ProjectID,
  projectPath: string,
  changes: FileChange[],
  // Optional logger forwarded to indexProjectParallel. LSP-safety-critical:
  // the DEFAULT logger writes progress to process.stdout, which corrupts
  // JSON-RPC framing on any stdio server embedding the indexer (the editor
  // client dies with "Header must provide a Content-Length property" —
  // found live by M25.E5). stdio callers MUST pass a stderr logger.
  options?: { logger?: { log: (...args: any[]) => void; write: (s: string) => void } },
): Promise<{ indexed: number; deleted: number; errors: number; /** Files the caller named that the indexer declined — unsupported or binary
   *  types, and files whose parse produced nothing. It used to be indistinguishable
   *  from a file that was indexed: a binary file answered `indexed: 0, deleted: 0,
   *  errors: 0`, which to a caller is indistinguishable from "already current". */
  skipped: number; skippedReason?: string; /** Named files that are already current: mtime+size match the stored row AND their sha256 equals the stored file_hash. Counted instead of re-parsed. */
  unchanged: number; /** Named files the indexer will not take at all (unsupported extension / skip rule). */
  declined: number; /** True when a WAL checkpoint ran after this write run (best effort; see index-space.ts). */
  walCheckpointed: boolean; /** WHICH files failed and WHY. The delegated
   *  `indexProjectParallel` has always collected `{ file, error }` per failure and
   *  returned it; reindexFilesParallel counted them and dropped them. A write tool
   *  reporting "3 errors" tells its caller nothing it can act on — not which file,
   *  not whether to retry, and not whether the failure is transient. Bounded, so a
   *  large failure cannot become a large payload. */
  errorDetail: Array<{ file: string; error: string }>; derived?: { pass: string; phases: PostProcessingPhaseTiming[]; repairedInEdges: number; touchedSymbols: number; resolvedStoredEdges: number; stillUnresolvedInEdges: number; healedZeroLines: number; importResolvedInEdges: number } }> {
  // M68: normalise the project root ONCE, here, so every `path.relative` in this
  // function and in storeResults agrees with what the INITIAL index wrote.
  //
  // The defect this fixes was found through bb_edit and is the worst in this file.
  // A caller may spell the project root either way — `/var/folders/X` or
  // `/private/var/folders/X` are the same directory on macOS — and the initial
  // index and the incremental reindex were being handed DIFFERENT spellings by
  // different callers. `storeResults` then computed
  //
  //   fileId        = `${projectId}:${path.relative(projectPath, filePath)}`   (correct)
  //   relative_path = filePath.replace(projectPath, "").replace(/^\//, "")     (broken)
  //
  // so a reindex of an already-indexed file produced a fileId matching no
  // existing row: every DELETE hit zero rows and the INSERT created a SECOND
  // brain_file row filed under the absolute path. The file then appeared twice,
  // its symbols appeared twice, and the second bb_edit on that file failed for
  // good with "symbol is ambiguous". MEASURED: editing one symbol left
  //
  //   brain_file    src/a.ts                  (original)
  //                var/folders/.../src/a.ts  (duplicate)
  //   brain_symbol  alpha  x2
  //
  // and no bb_edit gate saw it, because every one of them edits each symbol once.
  //
  // `realpathSync` is the operation that collapses the two spellings to one. It
  // is applied HERE rather than at each call site because seven callers pass this
  // path and one of them passing it differently is all it takes — bb_edit was the
  // only one that realpath'd it, and it was enough to break the whole incremental
  // path for that project.
  const realProjectPath = realpathSync(projectPath)
  const result: { indexed: number; deleted: number; errors: number; skipped: number; skippedReason?: string; unchanged: number; declined: number; walCheckpointed: boolean; errorDetail: Array<{ file: string; error: string }>; derived?: { pass: string; phases: PostProcessingPhaseTiming[]; repairedInEdges: number; touchedSymbols: number; resolvedStoredEdges: number; stillUnresolvedInEdges: number; healedZeroLines: number; importResolvedInEdges: number } } = { indexed: 0, deleted: 0, errors: 0, skipped: 0, unchanged: 0, declined: 0, walCheckpointed: false, errorDetail: [] }

  // M43.P1 (#656): deletion writes AND the delegated parse+post run are ONE
  // lock scope — a concurrent indexer must never interleave between our
  // deletes and the re-parse. indexProjectParallel gets the handle so it does
  // not re-acquire (no deadlock); we release in the finally below.
  const lock = await acquireIndexLock(projectId, { kind: "reindex" })
  try {
  const deleted = changes.filter((c) => c?.type === "deleted")
  let deletedSnapshot: InEdgeSnapshotRow[] = []
  if (deleted.length > 0) {
    try {
      const rawDb = await BrainDatabase.getRawInstance(projectId)
      deletedSnapshot = await snapshotInEdges(projectId, deleted.map(change =>
        `${projectId}:${path.relative(realProjectPath, change.path)}`))
      const deleteSymbols = rawDb.prepare(`DELETE FROM brain_symbol WHERE file_id = ?`)
      const deleteImports = rawDb.prepare(`DELETE FROM brain_import WHERE file_id = ?`)
      const deleteFile = rawDb.prepare(`DELETE FROM brain_file WHERE id = ?`)
      const deleteRelationships = prepareOwnedRelationshipDelete(rawDb)
      const deleteTaints = rawDb.prepare(`
        DELETE FROM brain_taint_flow 
        WHERE source_symbol_id IN (SELECT id FROM brain_symbol WHERE file_id = ?)
           OR sink_symbol_id IN (SELECT id FROM brain_symbol WHERE file_id = ?)
      `)

      const tx = rawDb.transaction(() => {
        for (const change of deleted) {
          const relativePath = path.relative(realProjectPath, change.path)
          const fileId = `${projectId}:${relativePath}`
          deleteRelationships.run(projectId, fileId, relativePath)
          deleteTaints.run(fileId, fileId)
          // M72: a deleted file's security leads are removed with it, before the
          // symbol rows that the delete resolves through are removed.
          deleteSecurityFlowsForFile(rawDb, projectId, fileId)
          deleteSymbols.run(fileId)
          deleteImports.run(fileId)
          deleteFile.run(fileId)
          result.deleted++
        }
      })
      tx()
    } catch (error) {
      log.error("failed to delete files from index", { error })
      result.errors++
    }
  }

  // A NAMED file is not automatically a CHANGED file. `skipDiscovery` below hands
  // the named list straight to the parser, which bypasses the incremental
  // mtime+size check that a discovery-driven run applies — so asking
  // bb_index for an already-current file re-parsed it (measured: 11.8 s for a
  // one-line file that had not changed, and `outcome: "indexed"` forever, so the
  // documented no-op answer could never occur). Partition here, with the SAME
  // fast path discovery uses (floor(mtimeMs) + size_bytes), and confirm with the
  // stored sha256 because an edit that keeps both size and the millisecond can
  // otherwise be missed: unchanged only when all three agree.
  const named = changes.filter((c) => c?.type !== "deleted")
  const eligible = named.filter((c) => hasValidExtension(c.path) && !shouldSkip("/" + path.relative(realProjectPath, c.path)))
  result.declined = named.length - eligible.length
  let toIndex = eligible.map((c) => c.path)
  // A test seam (reachable only behind BB_TEST_HOOKS=1) restores the old
  // always-reparse behaviour so the no-op gate can be shown to go red.
  const testReparseNamed = process.env.BB_TEST_HOOKS === "1" && process.env.BB_TEST_INDEX_REPARSE_NAMED === "1"
  if (toIndex.length > 0 && !testReparseNamed) {
    const rawDb = await BrainDatabase.getRawInstance(projectId)
    const rows = rawDb
      .prepare(`SELECT path, last_modified, size_bytes, file_hash FROM brain_file WHERE project_id = ? AND path IN (${toIndex.map(() => "?").join(",")})`)
      .all(projectId, ...toIndex) as Array<{ path: string; last_modified: number; size_bytes: number; file_hash: string | null }>
    const storedByName = new Map(rows.map((row) => [row.path, row]))
    const changed: string[] = []
    for (const candidate of toIndex) {
      const row = storedByName.get(candidate)
      let st: { mtimeMs: number; size: number } | null = null
      try {
        st = await stat(candidate)
      } catch {
        st = null
      }
      if (!row || !st) {
        changed.push(candidate)
        continue
      }
      const metadataMatches = Math.floor(row.last_modified) === Math.floor(st.mtimeMs) && row.size_bytes === st.size
      if (metadataMatches && st.size <= DIR_WALK_SIZE_LIMIT) {
        const { createHash } = await import("crypto")
        const { readFile } = await import("fs/promises")
        const contentHash = createHash("sha256").update(await readFile(candidate)).digest("hex").slice(0, 16)
        if (row.file_hash && row.file_hash === contentHash) {
          result.unchanged++
          continue
        }
      }
      changed.push(candidate)
    }
    toIndex = changed
  }

  if (toIndex.length > 0) {
    try {
      const rawDb = await BrainDatabase.getRawInstance(projectId)
      // M40.A3: capture in-edges BEFORE parsing (storeResults deletes them),
      // then the incremental run inside applies the bounded post-pass — so
      // bb_edit / LSP / MCP file-mode leave derived data consistent, not just
      // re-parsed. Snapshot cost folds into this call (pre-parse window).
      const touchedFileIds = toIndex.map((f) => `${projectId}:${path.relative(realProjectPath, f)}`)
      const snapshot = await snapshotInEdges(projectId, touchedFileIds)
      const indexResult = await indexProjectParallel(projectId, realProjectPath, {
        files: toIndex,
        isIncremental: true,
        skipDiscovery: true,
        lock,
        ...(options?.logger ? { logger: options.logger } : {}),
      })
      result.indexed = indexResult.successFiles
      result.errors += indexResult.errorFiles
      // `skippedFiles` was being computed by the delegated run and thrown away.
      // It is the difference between "this file is not indexable" and "this file
      // is already current", and the report could not tell them apart.
      result.skipped += indexResult.skippedFiles ?? 0
      // The per-file failures the delegated run already collected. Bounded at 20
      // with the true total still in `errors`, so a caller learns which file to
      // look at without a pathological failure becoming a huge answer.
      for (const e of indexResult.errors ?? []) {
        if (result.errorDetail.length >= 20) break
        result.errorDetail.push({ file: String(e.file ?? "?"), error: String(e.error ?? "unknown") })
      }
      if ((indexResult.skippedFiles ?? 0) > 0 && result.indexed === 0) {
        result.skippedReason = `${indexResult.skippedFiles} of the requested file(s) hold nothing the indexer extracts (binary or unsupported type)`
      }
      // Bounded-pass telemetry (surfaced to tool callers; never silent).
      result.derived = {
        pass: indexResult.summary?.derivedPass ?? "deferred",
        phases: indexResult.phases?.postProcessingPhases ?? [],
        repairedInEdges: indexResult.m40Bounded?.repairedInEdges ?? 0,
        touchedSymbols: indexResult.m40Bounded?.touchedSymbols ?? 0,
        resolvedStoredEdges: indexResult.m40Bounded?.resolvedStoredEdges ?? 0,
        stillUnresolvedInEdges: indexResult.m40Bounded?.stillUnresolvedInEdges ?? 0,
        healedZeroLines: indexResult.m40Bounded?.healedZeroLines ?? 0,
        importResolvedInEdges: indexResult.m40Bounded?.importResolvedInEdges ?? 0,
      }
      // `deferred` means the heavy phases were not run for this call. It is
      // published in `derived.pass` and there is nothing to count, so the
      // `result.errors += 0` that used to stand here was a statement about
      // intent dressed as a statement about the count.
    } catch (error) {
      log.error("failed to reindex files", { error })
      result.errors++
    }
  }
  // Deletion-only updates do not enter the parsing branch. Their surviving
  // callers and importers still need repair and receiver reconciliation.
  if (result.deleted > 0) {
    try {
      const bounded = await runBoundedPostProcessing(projectId, {
        projectPath: realProjectPath,
        touchedFiles: deleted.map(change => change.path),
        snapshot: deletedSnapshot,
        ...(options?.logger ? { logger: options.logger } : {}),
      })
      const prior = result.derived
      const phases = [...(prior?.phases ?? []), ...bounded.phases]
      const partial = phases.some(phase => phase.outcome === "failed")
      result.derived = {
        pass: partial ? "partial" : "bounded",
        phases,
        repairedInEdges: (prior?.repairedInEdges ?? 0) + bounded.repairedInEdges,
        touchedSymbols: (prior?.touchedSymbols ?? 0) + bounded.touchedSymbols,
        resolvedStoredEdges: (prior?.resolvedStoredEdges ?? 0) + bounded.resolvedStoredEdges,
        stillUnresolvedInEdges: (prior?.stillUnresolvedInEdges ?? 0) + bounded.stillUnresolvedInEdges,
        healedZeroLines: (prior?.healedZeroLines ?? 0) + bounded.healedZeroLines,
        importResolvedInEdges: (prior?.importResolvedInEdges ?? 0) + bounded.importResolvedInEdges,
      }
      // SC-25 (third site): this arm set `partial` with NO reason at all, so a `--changed`
      // run that failed a phase produced a status carrying no evidence of what failed. The
      // bounded arm knows which phases it ran; when one fails it names it.
      if (partial) {
        const failedPhases = (bounded.phases ?? []).filter((p: any) => p.outcome === "failed").map((p: any) => p.name)
        await BrainDatabase.updateIndexStatus(projectId, {
          status: "partial",
          ...(failedPhases.length > 0
            ? {
                errors: failedPhases.map((name: string) => ({
                  phase: name,
                  message: `bounded post-processing phase "${name}" failed — this part of the index is incomplete or stale`,
                  timestamp: Date.now(),
                })),
              }
            : {}),
        })
      }
    } catch (error) {
      log.error("failed to repair relationships after file deletion", { error })
      result.errors++
    }
  }

  // The CLI reclaims the WAL at the end of a run; this path never did, so every
  // agent-fresh reindex left the write WAL to grow until the next full CLI
  // index. Best effort: a refused checkpoint (another reader holds a snapshot)
  // is reported as false, never as success.
  if (result.indexed > 0 || result.deleted > 0) {
    try {
      const rawDb = await BrainDatabase.getRawInstance(projectId)
      result.walCheckpointed = checkpointWal(rawDb)
    } catch {
      result.walCheckpointed = false
    }
  }
  } finally {
    await lock.release().catch(() => {})
  }

  return result
}

// ============================================================================
// STATISTICS
// ============================================================================

export async function getIndexingStats(projectId: ProjectID) {
  const { eq, sql } = await import("drizzle-orm")
  const { BrainFileTable, BrainSymbolTable, BrainRelationshipTable } = await import("../brain/brain.sql")

  const db = await BrainDatabase.getInstance(projectId)

  const [fileCount] = await db
    .select({ count: sql<number>`count(*)` })
    .from(BrainFileTable)
    .where(eq(BrainFileTable.project_id, projectId))

  const [symbolCount] = await db
    .select({ count: sql<number>`count(*)` })
    .from(BrainSymbolTable)
    .where(eq(BrainSymbolTable.project_id, projectId))

  const [relationshipCount] = await db
    .select({ count: sql<number>`count(*)` })
    .from(BrainRelationshipTable)
    .where(eq(BrainRelationshipTable.project_id, projectId))

  return {
    files: Number(fileCount?.count || 0),
    symbols: Number(symbolCount?.count || 0),
    relationships: Number(relationshipCount?.count || 0),
  }
}
