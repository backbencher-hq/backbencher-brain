<!--
Author: Muhammad Ishaq Khan

WHAT THIS DOCUMENT IS — the environment variables that change query-index behaviour: operational knobs, test-only injection, and per-analyzer claim flags.
WHO IT IS FOR — an operator indexing a real project (or running the gates) who needs to know which knob is safe, which is diagnostics-only, and what each one changes.
EDIT TOGETHER WHEN THIS CHANGES — the `process.env.BB_*` reads in src/ast/index-lock.ts, src/ast/auto-refresh.ts, src/ast/index-status.ts, src/ast/parallel-indexer.ts and their gates (script/m43/verify-a3-flag-semantics.ts, script/m40/verify-a9-purge.ts).
-->

# Environment variables that change indexing

This page documents the `BB_*` knobs read by the indexer and by the language analyzers that the other
indexing pages do not cover. Precedence, defaults and the embedding resolver are documented in
`docs/indexing/embeddings.md`; worker/queue variables are in `docs/indexing/troubleshooting.md`; the
resume/checkpoint variables are in `docs/indexing/resume.md`. Everything here is read by `src/`.

There are three classes, and the class matters more than the name:

1. **Operational knobs** — safe to set; they change cost/latency, not what the index claims.
2. **Test-only injection** — only a gate sets these; they deliberately corrupt or freeze a run to prove
   the failure path. Never export them in a shell that indexes a real project.
3. **Analyzer claim flags** — default OFF and **byte-identical when off**. Each flag enables one
   metadata claim inside one language analyzer; its lane's gate verifies the claim. Turning a flag on
   without that gate's evidence is how a claim ships unverified.

## Operational knobs

| Variable | Default | What it does |
| --- | --- | --- |
| `BB_DB_FLUSH_CHUNK` | `20` | Files per store-batch flush during indexing. Lowering it (e.g. `4`) bounds how long one store block can hold the event loop, at the cost of more commits; raising it amortizes commit overhead. This is a throughput/latency knob, not a correctness one. |
| `BB_EMBEDDING_DRAIN_WAIT_MS` | `300000` | How long `bb index` waits for the background embedding queue after the index itself is complete. The wait is announced before it starts; on timeout the remaining queue count is reported and semantic search is declared partial for those symbols. Raise it for slow providers, lower it for CI. |
| `BB_INDEX_VACUUM` | unset | `=0` disables the post-wipe `VACUUM` that `reclaimSpace` runs after a `--force` reindex. The index is correct either way; the file keeps the pages the wipe freed. Useful when a very large `--force` must finish quickly on a disk with room to spare. |
| `BB_DEBUG_DOTTED` | unset | `=1` prints the error when `resolveDottedTargets` (dotted import-path resolution) fails. Off by design: a dotted import that cannot be resolved is a data limitation, not a crash, and must not spam every run. |
| `BB_SQLITE_TEMP_STORE` | unset | Optional SQLite tuning: `MEMORY`/`FILE`/`DEFAULT` (or 0–2) sets the connection's `temp_store`. Off by default so a small install pays no extra memory. Measured on the apollo-server derived pass: temp_store=MEMORY + a 128 MB page cache reduced the pass 2.57 s → 2.46 s (relationships 1,449 → 1,287 ms, −11%); no full-index win was demonstrated at that corpus size, so the default is unchanged and the knob is for large databases. |
| `BB_SQLITE_CACHE_MB` | unset | Optional per-connection page cache in MiB (1–4096), applied as `cache_size = -<n*1024>` KiB. Same experiment as above; invalid/out-of-range values are ignored rather than guessed (`script/verify-sqlite-tuning.ts`). |
| `BB_INDEX_LOCK_GRACE_MS` | `10000` ms | How long an unreadable `.index.lock` (a 0-byte file from a kill between create and write, a corrupt payload, a full disk) is left alone before it is reclaimed. Inside the window nothing can prove a creator finished, so the acquire is refused; after it, no live creator can still be mid-write. The default is the ternary fallback at `src/ast/index-lock.ts:196` (`Number.isFinite(raw) && raw >= 0 ? raw : 10_000`); `=0` reclaims an unreadable lock immediately. Measured with the variable unset on a lockfile holding an unparseable payload: age 9 s is refused, age 11 s is reclaimed. |
| `BB_INDEX_LOCK_CROSS_HOST_TTL_MS` | `86400000` (24 h) | How long a lock written by ANOTHER host is honoured before it is reclaimed. A pid from another machine means nothing locally, so it is judged by age only; lower it only on a shared data directory whose writers are known to be short-lived. |
| `BB_STATUS_FSYNC` | unset | `=1` makes the live index-status checkpoint durable (fsync before rename) at the cost of a possible blocking fsync on every progress tick. The atomic rename already makes `kill -9` survivable; this is power-loss durability only. |
| `BB_NO_AUTO_REFRESH` | unset | `=1` disables the inline auto-refresh that a READ path runs when it finds stale files within budget. A measurement must set this so a read never takes the index lock or writes. |
| `BB_AUTO_REFRESH_MAX_FILES` | `25` files | File-count budget for that inline repair; above it the read declines with the reason and answers from existing data with the staleness envelope. The default is the `AUTO_REFRESH_DEFAULTS.maxFiles` constant at `src/ast/auto-refresh.ts:47`, applied at `:68`; measured with the variable unset, `autoRefreshBudget()` returns `maxFiles: 25`. |
| `BB_AUTO_REFRESH_MAX_BYTES` | `2097152` (2 MiB) | Byte budget for the modified files of an inline repair; above it the read declines the repair rather than stalling. |
| `BB_AUTO_REFRESH_MAX_MS` | `15000` ms | Time budget for that inline repair, read at `src/ast/auto-refresh.ts:66` with the `AUTO_REFRESH_DEFAULTS.maxMs` fallback at `:47`. On expiry the repair is NOT aborted — killing a reindex mid-write is how a store ends up half-repaired — it is left running in the background and the read declines with `auto-refresh declined: the repair exceeded the <n>ms time budget (BB_AUTO_REFRESH_MAX_MS) …`, answering from existing data with the staleness envelope. |
| `BB_INDEX_CONCURRENCY` | unset | Worker count for the parse pool, overriding the built-in plateau `max(2, min(cpus - 1, 12))`. Bounded 1–64; the CLI's `bb index --concurrency <n>` sets the same number for one run. Lower it to keep a machine responsive, raise it only when the index is truly CPU-bound. |
| `BB_EMBEDDING_RUN_CACHE_MAX_BYTES` | `67108864` (64 MiB) | Byte budget for the run-scoped embedding dedupe map, read at `src/brain/semantic/engine.ts:329` with the `RUN_CACHE_DEFAULT_BYTES` fallback at `:325`. Identical embedding text is sent to the provider once per run and its vector copied to every symbol sharing it; no symbol is ever skipped. Bounded in bytes rather than entries because a 4,000-char snippet and a 4-char key cost wildly different amounts, and evicted LRU so the hottest repeated texts stay. `=0` disables the run cache entirely (the in-chunk dedupe still applies). Measured on the reference store: 0 → 258,631 provider inputs; 64 MiB → 195,853; 256 MiB → 189,975. The curve flattens after ~64 MiB, which is why that is the default. |
| `BB_EMBEDDING_TOKENS_PER_MINUTE` | `0` | Paces the embedding provider to a rolling one-minute token ceiling, read through `intFromEnv` at `src/brain/semantic/embedding-config.ts:151` (bounded 0–100,000,000). `0` (the default) means no pacing, so every provider behaves as before. Set it only for a provider that rate-limits: the client waits out the window instead of retrying into a sustained 429, which used to stop a whole pass after ~500 symbols. Cost is estimated at ~4 chars/token. |
| `BB_EXIT_WATCHDOG_MS` | `5000` | Bounds how long the exit guard waits for stdout to drain after a command has printed its report, read at `src/cli/exit-guard.ts:108`. If the process has not exited inside the window the guard forces the exit and warns on stderr that stdout did not drain or a handle is held. `=0` disables the watchdog. The timer is `unref()`d, so it can never itself be the reason a healthy process stays alive. |
| `BB_EXIT_DIAGNOSTICS` | unset | `=1` makes the exit guard print what was still keeping the event loop alive when it forced the exit, read at `src/cli/exit-guard.ts:87`. Explicitly incomplete: Node 22 reports stdio and sockets through `_getActiveHandles()` but NOT timers, so the line says "timers are not visible to this check" rather than guessing. Diagnostic only — never the reason a run hangs. |
| `BB_PAYLOAD_BUDGET_BYTES` | `262144` bytes | Transport budget for one MCP tool answer, read at `src/mcp/tools/shared.ts:164` with the `PAYLOAD_BUDGET_BYTES` fallback at `:158` (256 KiB). A payload over budget is cut in `data` and the cut is declared in the leading `summary` (`payload-byte-budget-exhausted`, `droppedRows`, `droppedByArray`). The budget bounds the data the caller reads, not the declaration that it was cut (8 KiB of envelope slack). Override only when the transport is not the default one. |
| `BB_EDIT_GOCACHE` | unset | `GOCACHE` for the `go build ./...` that `bb` runs to check an edit before and after applying it, read at `src/intelligence/edit/refactor-safety.ts:294`. When unset the cache directory is `<tmpdir>/bb-edit-go-build-cache`; `GOPROXY` is forced to `off` regardless, because a verification gate must not download anything to answer "does this tree compile". |
| `BB_EDIT_GOFLAGS` | unset | `GOFLAGS` for that same verification build, read at `src/intelligence/edit/refactor-safety.ts:295`. Defaults to `-mod=mod`; point it at a different module mode (for example `-mod=vendor`) when the tree under edit requires one. |
| `BB_SECURITY_LEGACY` | unset | `=1` re-enables the retired token co-occurrence security engine for one release, read at `src/mcp/tools/bb_security/handler.ts:339` and named by `SECURITY_LEGACY_ENV` in `src/intelligence/security/rebuild/store.ts:47`. Unset is the DEFAULT and the only path the spec engine writes: it reads leads from `brain_security_flow` and never re-presents a pre-M72 stored row. `=1` is a rollback switch for operators who must read the legacy table; it is not a feature and is scheduled for removal. |
| `BB_JS_FLOW_FALLBACK` | unset | `=0` disables the whole Flow fallback, read at `src/ast/engine.ts:3067`. Default (unset) means ENABLED: a `.js` file whose JS grammar parse has errors is re-parsed with the TypeScript/TSX grammar when the fallback tree parses clean, which is what recovers a `@flow`-typed file. This is a measurement control, not a feature flag — a fallback that cannot be switched off cannot be A/B measured, and production never sets it. |
| `BB_JS_PRAGMALESS_FALLBACK` | unset | `=0` disables ONLY the pragma-less half of that fallback, read at `src/ast/engine.ts:3070`: a file with no `@flow`/`@noflow` in its first 400 characters keeps its original error-recovery tree. Default (unset) means ENABLED. Exists so the `@flow` and pragma-less populations stay separately measurable; likewise a measurement control, not a feature flag. |
| `BB_STORE` | unset | Path to the `brain.db` the `small-langs-claim-census` lane measures against, read at `src/ast/small-langs-claim-census.ts:88`. When unset it uses the `DEFAULT_DB` constant at `:51`, which is one absolute path on the maintainer's machine — set `BB_STORE` to your own store before running that lane. Read-only: the lane never writes. |

| `BB_XL_RETIRE_SYNTHETIC` | unset (retirement ON) | `=0` opts OUT of suppressing the legacy synthetic cross-language `uses` rows whose mechanism + file pair the two-plane bridge model already links, read at `src/ast/cross-language-bridges.ts:262`. Default (unset) suppresses them, so the call graph no longer shows a synthetic edge beside the real bridge link. |
| `BB_FK_ENFORCE` | `ON` | SQLite foreign-key enforcement, applied as a connection-level pragma on EVERY open (read-only handles included) at `src/storage/db.node.ts:44` and the same policy in `db.bun.ts`, so the two runtimes share one default rather than merely happening to agree. `=0` turns enforcement OFF; it exists for stores written before the constraint existed, and an index built with it off can hold rows the constraint would have rejected. Not a performance knob — it decides whether referential damage is prevented or stored. |
| `BB_VECTOR_BLOB_BACKFILL_BUDGET_MS` | `30000` | Wall-clock ceiling for the vector-blob backfill inside the post-processing phase, read at `src/ast/parallel-indexer.ts:12800`. The backfill promotes JSON vectors into the blob form the scan prefers; when the budget runs out the remainder stays JSON-readable and the run reports the promotion count it achieved. Raise it on a store with a large un-promoted backlog; lowering it bounds how long that phase can take. |
| `BB_ENRICHMENT_MAX_ROWS` | internal cap | Row cap for the relationship-enrichment pass, read at `src/brain/brain-relationship-enrichment.ts:124`; an explicit `opts.maxRows` wins over it. `Infinity` is a declared opt-out. The cap keeps enrichment bounded on a large derived surface — rows past it keep their resolution and stay unenriched, which the phase reports rather than hides. |
| `BB_SKIP_ANALYZE` | unset | `=1` skips the `ANALYZE` that normally runs after an index, read at `src/brain/schema-ddl.ts:1172`. `ANALYZE` refreshes planner statistics; on a huge database or a busy disk it is the slowest single step of a run. Skipping it does not change any row — it only leaves the planner working from statistics that may predate the index, which can slow later queries. |
| `BB_EMBEDDING_CACHE_MAX` | `128` | Entries held in the embedding engine's in-process cache, read at `src/brain/semantic/engine.ts:219`. A cache knob only: it changes how many embed calls a run makes, never the vectors. Raise it when a batch re-embeds the same text repeatedly; the cost is memory. |
| `BB_ASK_SCAN_ORDER` | `hash` | `entity` restores the OLD deterministic prefix window over the embedding table, read at `src/intelligence/search/semantic-search.ts:770`. The default `hash` order samples across the table so a capped scan is a spread rather than a prefix. A measurement control: the answer declares which order ran and whether the set was capped. |
| `BB_ASK_SCAN_CODE_ONLY` | on (any value except `0`) | `=0` restores the full embedding pool, read at `src/intelligence/search/semantic-search.ts:771`. The default (on) restricts the pool to code kinds (the indexer's own `SymbolKind` minus the data kinds), because the corpus is mostly not code. Disabling it re-admits property/variable/constant rows; the answer reports the removed count only when the filter ran, so `=0` is declared as "no filter" rather than "nothing removed". |

## Test-only injection (gates only)

These exist so the failure paths are exercised on purpose. They are not production features.

| Variable | Used by | What it does |
| --- | --- | --- |
| `BB_TEST_FAIL_STORE_ONCE` | `script/perf/verify-store-failure-honesty.ts` | Makes the FIRST store batch throw. Proves a rolled-back batch is recovered, counted, and reported as an incomplete index rather than as a clean run. |
| `BB_TEST_FAIL_STORE_ALWAYS` | `script/perf/verify-store-failure-honesty.ts` | Makes EVERY store batch throw — the full-disk case. Proves the run exits non-zero and never claims `complete`. |
| `BB_TEST_FORCE_EDGE_RESOLVE` | edge-resolution A/B probes | Forces the legacy per-edge resolution arm of the bounded derived pass, for comparison against the current decider path. Changes derived rows by design; measurement only. |
| `BB_TEST_SKIP_EDGE_RESOLVE` | edge-resolution A/B probes | Skips the bounded edge-resolution pass entirely, for measurement. The index is left with unresolved edges it would otherwise re-point; never use it for an index you intend to query. |
| `BB_TEST_DIR_DELETE_BY_WALK` | `script/m43/` deletion-guard gate | `=1` (with `BB_TEST_HOOKS=1`) restores the OLD deletion inference: `vendor` is skipped by the directory walk AND absence from that walk is treated as "file deleted", read at `src/ast/parallel-indexer.ts:13646`. Flips the deletion guard on so the gate can prove the guard is load-bearing. Unset = the guard is active. Reachable only behind `BB_TEST_HOOKS=1`, so it cannot fire on a real run by accident. |
| `BB_TEST_INDEX_REPARSE_NAMED` | no-op gate | `=1` (with `BB_TEST_HOOKS=1`) restores the old always-reparse behaviour for named files, read at `src/ast/parallel-indexer.ts:13802`, so the no-op gate can be shown to go red. Unset = a named file is skipped when `mtime`, `size` and `file_hash` all agree. Reachable only behind `BB_TEST_HOOKS=1`. |

| `BB_TEST_INDEX_LOCK_OFF` | `script/m40/`, lock gates | `=1` (with `BB_TEST_HOOKS=1`) disables the index lock so a gate can exercise a second concurrent opener without waiting, read at `src/ast/index-lock.ts:403`. Reachable only behind the umbrella switch, so a real run cannot take a lockless path by accident. |

Test-only variables are often read alongside `BB_TEST_HOOKS=1` (the umbrella switch documented in
`docs/indexing/troubleshooting.md`); a run with `BB_TEST_HOOKS=1` exported can take diagnostic
short-circuits inside MCP tool handlers and the worker fixtures.

## Analyzer claim flags (default OFF, byte-identical when off)

Each of these enables one **metadata claim** in one language analyzer. The analyzer's accepted output
(the lane's D1–D6 verdict) was measured with the flag off, so off means "no change of any kind". With
the flag on, the analyzer attaches declaration facts it can verify — never a new or suppressed row —
and the lane's gate is responsible for checking the claim.

| Variable | Analyzer | Claim it enables |
| --- | --- | --- |
| `BB_CPP_CITATION` | C++ | `metadata.languageNamespace` (+ strict-absent policy) on calls whose bare target is an exact committed standard-library root. |
| `BB_CPP_PACKAGE_SCOPE` | C++ | Package-scope claims for qualified spellings, but ONLY when the caller supplies the governing manifest's package names in `context.cppPackageScopePackages`; with no package list it emits nothing. |
| `BB_CPP_INDEX_CONSUME` | C++ | Consumes the project index's declaration facts (call provenance, heritage kind, inheritance-closed declaring base for overrides) onto rows the analyzer already emits. Requires an index whose `complete` flag is strictly true; metadata only, never a row change. **ON by default**; `BB_CPP_INDEX_CONSUME=0` is the kill-switch that reproduces the pre-consumption output. |
| `BB_CPP_LOCAL_RECEIVER` | C++ | The index-free receiver arm: attaches `metadata.owner` to a `calls` row whose receiver the language names without inference (a bare implicit-`this` callee in a member body, or a spelled `this->m()`), only when the file declares the enclosing class once, declares the member inside that class body, and no function-scope binding shadows the name. **ON by default**; `BB_CPP_LOCAL_RECEIVER=0` is the kill-switch. |
| `BB_DART_CITATION` | Dart | Namespace citation claims on rows whose bare target is an exact committed Dart SDK core-vocabulary name (`languageNamespace` + `"strict-absent"` policy on annotation rows and capitalized type-shaped targets). |
| `BB_KOTLIN_IMPORT_CLAIM` | Kotlin | Imported-binding claims derived from Kotlin import declarations. |
| `BB_PY_OWNER_MEMBER_ABSENT` | Python | Owner-member absence claims; fail-closed — without a COMPLETE project index it returns immediately, so the no-index arm is byte-identical. |
| `BB_RUBY_INDEX_CONSUME` | Ruby | Project-index consumption (overrides verification, declared constant paths for instantiates/extends/mixes_in). Fail-closed on an absent or incomplete index; calls are deliberately not touched. |
| `BB_JULIA_BIND_SHOW` | Julia (diagnostic) | An integer N: prints up to N one-binding key representatives while collapsing Julia bindings. This is read-only diagnostics; it does not change analyzer output. |
| `BB_C_TRACE` | C (diagnostic) | Set it to one identifier NAME, not to `1` — the read at `src/ast/real-c-analyzer.ts:3872` is `process.env.BB_C_TRACE === text`, so it fires only for a node whose text equals the value exactly. When it matches it writes one `TRACE <text> node.type=… parent=… line=… scope=…` line to stderr as the C analyzer classifies that node, which is how a disputed `references`/`uses` edge is traced to the node that produced it. Unset disables it; it never changes analyzer output. |

| `BB_CLEAN_DIAG` | any (diagnostic) | Prints one line per apply-merge decision the shared clean analyzer makes, read at `src/ast/real-clean-analyzer.ts:3328`. Read-only: it writes to stderr and changes no output row. |
| `BB_SOLIDITY_CASE_AUDIT` | Solidity (diagnostic) | `=1` enables the enum/constant case audit, read at `src/ast/real-solidity-analyzer.ts:969`: it reports name-case disputes it can prove from the declaration rather than silently normalizing them. Diagnostic; does not add or suppress rows. |
| `BB_WORKER_ECHO` | indexer (diagnostic) | `=1` echoes pool-worker stdout/stderr into the parent's log, read at `src/ast/parallel-indexer.ts:2533`. This is how a worker crash is attributed to the file that caused it; it changes logging only. |
| `BB_POOL_WORKER_SELFTEST` | pool (diagnostic) | `=1` makes a pool worker print a machine-readable self-test line and exit, read at `src/ast/pool-worker.ts:2536`. Used to prove the worker loads its grammars before an index depends on it. |
If you are not that analyzer's gate, leave these flags alone. A claim emitted without its gate's
evidence is exactly the failure mode these pages exist to prevent.
