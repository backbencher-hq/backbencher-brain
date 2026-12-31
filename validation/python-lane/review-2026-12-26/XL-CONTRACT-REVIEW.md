# Cross-language bridge contract — review (2026-12-27)

Scope: the two-plane cross-language bridge contract merged into this branch (`f004929ce`,
`9c3d3cf17`): `docs/CROSS-LANGUAGE-BRIDGE-CONTRACT.md`, `src/ast/bridge-contract.ts`,
`src/ast/bridge-extract.ts`, `src/ast/bridge-pairing.ts`, the `brain_bridge_fact` /
`brain_bridge_link` tables, `script/xl/verify-bridge-contract.mts`, and the pipeline wiring.

Gate: `npx tsx script/xl/verify-bridge-contract.mts` → 15/15 passed on the merged tree.
`bun run script/m14/run-fixtures.ts --lang python` → 91/0; tsc clean.

## What is good about the new model

- It separates **bridge facts** (contract mentions: route defines/requests, channel invoke,
  FFI bind, spawn, import, generated artifact) from **resolved symbol edges**
  (`brain_relationship`). A contract mention is no longer forced to be a `uses` row.
- The vocabulary is closed and facts carry `role`, `evidenceKind`, `certainty`, `witness`,
  `line`, and a `contractKey` for pairing mechanisms.
- `bridgeFactRefusal` requires a `contractKey` for http-contract/platform-channel/ffi/
  message-contract/abi-link, and refuses facts without a declared mechanism/role/evidence kind.
- `pairBridgeFacts` joins on the contract key, pairs only across DIFFERENT language families,
  and derives cardinality (1:1 / M:N) from the data.
- `pairStoredBridgeFacts` is idempotent for links (delete + re-insert per project).
- The language-cluster coverage report names present languages with zero facts, so partial
  coverage cannot look complete.

## Findings (Python-focused, with probes)

1. **`certainty: "candidate"` is NOT refused from pairing.** The doc says "If the only
   evidence is a shared name, the fact must be `candidate` and must not pair." Probe: two
   `http-contract` facts with `certainty: "candidate"` and the same contract key produce
   `pairBridgeFacts` length 1. `bridgeFactRefusal` also returns null for both. The contract
   promise is unimplemented; a candidate fact can materialise a link.

2. **Python subprocess is NOT extracted by the shared extractor.** `extractPythonRoutesAndRequests`
   handles routes and requests only. Probe on `subprocess.run(["python3", "tool.py"])` and
   `subprocess.run([sys.executable, "-m", "pkg.tool"])` → 0 facts. `extractJsSubprocess` exists
   for JS/TS but is not wired for Python. (The old `deriveBridgeEdges` Python spawn path does
   handle script literals and `-m`; the new contract's shared extractor does not.)

3. **Python ctypes/cffi FFI is NOT extracted by the shared extractor.** Probe on
   `ctypes.CDLL("native.so"); add_numbers = lib.add_numbers` → 0 facts. The contract vocabulary
   includes `ffi` and names ctypes in the doc, but `extractBridgeFact` has no Python FFI arm;
   `extractCSharpDllImport`/`extractCFunctions` cover C# and C. (My earlier `deriveBridgeEdges`
   Python ctypes arm is the only Python FFI source right now.)

4. **Python `url_prefix` / `APIRouter(prefix=)` composition is NOT in the new extractor.**
   Probe: `bp = Blueprint(..., url_prefix="/api")` + `@bp.route("/orders", methods=["POST"])`
   yields contract key `POST /orders`, not `POST /api/orders`. The old `deriveBridgeEdges`
   Python arm composes the prefix (fixed earlier); the new contract's fact carries the
   unprefixed path, so a request fact for `/api/orders` will not pair with it.

5. **Python relative import fact is malformed.** `from .util import helper` produces
   `import-path` fact with `to.name = "/util.py"` (from `txt.replace(/\./g, "/") + ".py"`).
   That is not a project-relative path a resolver can match; absolute dotted imports are not
   emitted at all (only `txt.startsWith(".")`).

6. **Python import-path facts are not filtered by target language family at extraction.**
   A relative Python import's target is a Python file (same family); `pairBridgeFacts.selfPair`
   refuses same-family, so it produces no link — fine. But the fact is still stored and counted
   in cluster coverage as a Python fact, which can mask a language with no real bridge.

7. **Stale fact cleanup on file deletion is incomplete.** The per-file delete
   `DELETE FROM brain_bridge_fact WHERE project_id = ? AND source_file = ?` runs only inside
   `if (facts.length > 0)`. If a file previously emitted facts and now emits none (or is
   deleted), its facts stay and keep pairing forever. Check: the delete is inside the
   `if (facts.length > 0)` block (`parallel-indexer.ts` ~8956-8958).

8. **The old synthetic-row bridge system still runs alongside the new one.**
   `applyCrossLanguageEvidence` (old) still calls `deriveBridgeEdges`, which still writes
   synthetic `brain_relationship` rows and marks them `is_cross_language=1`; the new contract
   explicitly says the previous model "wrote synthetic uses rows ... made the graph claim calls
   that never happened" and two-plane model supersedes it. Both systems are live in the same
   pipeline, so the graph now has BOTH the old synthetic `uses` edges (for http-contract,
   subprocess, ffi, generated-code) and the new `brain_bridge_link` rows. That is double
   representation of the same hand-off and needs a decision: retire old, or document why both.

9. **No consumer reads `brain_bridge_link` yet.** Only the writer (`bridge-pairing.ts`), the
   schema, and the gate. `grep brain_bridge_link` over `src/lsp`, `src/mcp`, `src/brain`
   returns only the DDL. The new plane is not surfaced to any tool until a reader is wired.

10. **`bridgeFactRefusal` checks a fact's shape, but the store does not count refused facts.**
    In the store loop (`parallel-indexer.ts` ~8969) a refused fact is silently `continue`d;
    a lane cannot see why a fact was dropped. The gate asserts facts are stored in the fixture;
    production rejection is invisible.

11. **Route methods extraction uses a text scan** (`httpMethodsFromArgs` slices the
    `methods=[...]` literal text and uppercase-includes each HTTP verb), not the AST list
    children. The contract says "Do NOT add regexes over source text; use the tree-sitter AST."
    Same for `extractDecoratorRoutes` (line 634) which regex-parses the handler text.

## Round-3 fixes (2026-12-27, py-core) — findings 1, 2, 3, 4, 5, 7 closed

| # | fix | commit |
|---|---|---|
| 1 | `pairBridgeFacts` refuses every `certainty: "candidate"` fact on BOTH paths (self-pair and defines×requests); two candidates on one key no longer produce a link. | `ec66a7815` |
| 2 | `bridge-extract.ts` Python subprocess facts: `subprocess.run/Popen/call/check_output/check_call` (and `os.system`) with a script literal, and `[sys.executable, "-m", "pkg.tool"]` module invocation → `subprocess`/`spawns` facts, AST-only. | `30c4be145` |
| 3 | Python FFI facts: `ctypes.CDLL("native.so")` + `add = lib.add` (and cffi `FFI().dlopen` / direct calls) → one `ffi`/`binds` fact per bound name, `contractKey` = the native symbol name; pairs with C/C# on the ABI key. | `30c4be145` |
| 4 | Blueprint `url_prefix=` / `APIRouter(prefix=)` composition in the route extractor; the composed path is the new contract key (see finding 12 below — `stringLiterals` was returning a plain Python literal twice, so the prefix guard read `length 2`; fixed at the root). | `30c4be145` + `59a581b73` |
| 5 | Python relative-import fact is now project-relative (`./util.py`, `../pkg.py`, …) derived from the importer's own directory; absolute dotted imports (`import pkg.util`, `from pkg import y`) are emitted too. Path conversion is a char-level dot→slash rule, no regex over content. | `e1c9fb0bb` |
| 7 | Project-scoped stale fact sweep in `pairStoredBridgeFacts`: deletes `brain_bridge_fact` rows whose `source_file` no longer exists in `brain_file` (relative_path or path), before the join. Probe: 1 stale fact removed / fresh pair linked / second run removes 0. | `4c598f95f` |
| — | New Python fixtures under `validation/cross-language-fixtures/bridge-contract/`: `python/binder.py` (ctypes), `python/runner.py` (subprocess + `-m`), `api/blueprint_app.py` (prefix), `schema/service_pb2.py` (generated). Gate stays 15/15; Python fixtures 91/0. | `b94f6a0c9` |

Also `generated-code` emission itself was missing from `bridge-extract.ts` (only file-name conventions read; measured 0 facts for `schema/service_pb2.py`): added `extractGeneratedCodeFacts` for `_pb2.py`, `_pb2_grpc.py`, `.pb.go/.ts/.js/.cs`, `.g.*`, `.Designer.cs` — `generates` file→source fact with `contractKey` = source stem. Probe: `extractBridgeFacts` on `schema/service_pb2.py` now returns 1 `generated-code` fact (`contractKey "service"` → `schema/service.proto`).

**Finding 12 (found in the round-3 probe):** only the FIRST `decorator` of a `decorated_definition` was read, so a route decorator after another decorator (`@auth_required` then `@bp.route("/secret")`) was dropped. Fixed in `PY-R3-06` (`64b0a3a03`): iterate all `decorator` children and emit one fact per route decorator. Probe `.tmp-wrong/py3.py`: `GET /api/secret`, `GET /api/open`, `GET /api/x`.

**Finding 11 closed (`PY-R3-07`, `c2a30cabb`):** `extractDecoratorRoutes` read the handler with a regex over the sibling declaration's raw text, and looked for the annotation as a sibling — but a Kotlin annotation lives under the declaration's `modifiers` and a C# `attribute` has no brackets in its own text, so `@GetMapping("/api/users/{id}")` produced handler `(anonymous)` and no C# `[HttpGet]` route was read at all. The handler is now read from the AST declaration's own name child (the identifier before the parameter list — never the return type), and `attribute` nodes are accepted by type. Probes: Kotlin `getUser`, Java `getUser`, C# `GetUser`.

**End-to-end probe after the r3 fixes** (fixture stack indexed fresh): `brain_bridge_link` rows **2 → 10** — `ffi add_numbers csharp→c / csharp→python / c→python`, `generated-code service python→protobuf`, `http-contract GET /api/users/{} python→typescript` + `kotlin→typescript`, `platform-channel` kotlin/swift→dart, `subprocess run_tool→../web/api.ts python→typescript` + `runTool→./tool.py typescript→python`. Python facts stored: ffi 1, generated-code 1, http-contract 2, import-path 5, subprocess 2. Gate still 15/15.

Open: finding 6 (import-path facts still counted in cluster coverage; same-family facts are filtered by pairing, not extraction — the fact is a genuine file-level import, so it is kept and counted in `import-path`, which is the file→file contract that the old plane also used). Finding 11 is closed (route methods now read from the AST keyword argument list — `httpMethodsFromArgs` enumerates the list's `string` children, no text scan). Findings 8, 9, 10 and 11 are closed in the sections below.


## Reconciliation: old synthetic rows vs the two-plane model (finding 8, plus 9 and 10)

**Decision: the two planes stay side by side for now, with an OPT-IN retirement gate.**
The old synthetic writer (`deriveBridgeEdges` in `cross-language-bridges.ts`) keeps writing
its `brain_relationship` rows (`is_cross_language=1`, `bridge_mechanism=<mech>`,
`metadata.xlDerived=1`) on every index; the new plane keeps writing `brain_bridge_link`. But
a gate — `BB_XL_RETIRE_SYNTHETIC=1`, or `deriveBridgeEdges(..., { retireSynthetic: true })` —
suppresses a legacy row when the new plane already owns that exact mechanism and file pair.
It is opt-in for a measured reason: the new plane's link coverage does not yet reach the
legacy plane's.

### What duplicates (measured)

Fresh indices on the two fixtures, both planes read from the same store:

| store | legacy rows (`brain_relationship`, xlDerived) | new-plane links | legacy rows that duplicate a link |
|---|---:|---:|---:|
| `validation/cross-language-fixtures/bridges` (10 files) | 9 (ffi 3, http-contract 4, generated-code 1, subprocess 1) | 6 | 5 |
| `.tmp-xlprobe` (lead's polyglot probe, 10 files) | 6 (ffi 1, generated-code 1, http-contract 3, subprocess 1) | 6 | 6 |
| requests corpus (74 files, round-2 probe) | 0 | 0 | 0 |

So the same hand-off is represented twice: a synthetic `uses` row on `brain_relationship`
and a key-based `brain_bridge_link` row. The contract's complaint ("synthetic `uses` rows …
made the graph claim calls that never happened") is the legacy plane's shape; the new plane
is the one the contract prescribes.

### The gate, and why it is opt-in

Gating **per (mechanism, source file, target file)** rather than "a fact exists" was the
lesson of the first attempt. Two constraints from the fixture gates made the design:

1. **Minimal-schema gates call `deriveBridgeEdges` directly with no bridge tables.**
   `script/xl/verify-xl-fixes.ts` builds an in-memory DDL with only
   `brain_file/brain_symbol/brain_relationship`, so a `brain_bridge_fact` query throws there.
   The gate reads the facts inside `try { … } catch { /* legacy path */ }`; with no tables it
   suppresses nothing. `verify-xl-fixes.ts` stays **9/9** with the gate on.
2. **The pairing pass runs AFTER the evidence pass**, so on a fresh index
   `brain_bridge_link` is empty when `deriveBridgeEdges` runs; the gate reads
   `brain_bridge_fact` (stored earlier by `storeResults`) and re-applies the pairing rule
   (contract key + different language family) to decide which pairs the new plane owns.
   Self-pair facts (`subprocess`, `generated-code`, `import-path`) key on
   `(source_file, to.file)`; two-fact mechanisms (`http-contract`, `ffi`) key on the
   define/request or binds pair. An absolute target is normalised against the project's own
   `brain_file.relative_path` census (longest path-suffix), not the source directory.

With the gate ON (`BB_XL_RETIRE_SYNTHETIC=1`), fresh index of `.tmp-xlprobe`:
**legacy rows 6 → 0**, new-plane links 6 (ffi 1, generated-code 1, http-contract 3,
subprocess 1). One bug was caught by the lead's probe before commit: the generated-code
fact's `to.file` is the ABSOLUTE path, so `resolveNewPlaneTarget` now matches absolute
targets against the store's relative-path list. With the gate OFF (default), legacy rows 6.

### Why the gate is OFF by default: the legacy plane still has real coverage the new one lacks

Run with `BB_XL_RETIRE_SYNTHETIC=1` on the existing gates:

| gate | gate OFF | gate ON |
|---|---|---|
| `script/xl/verify-xl-fixes.ts` | 9/9 | **9/9** (minimal schema, fails safe to legacy) |
| `script/xl/verify-rvb1-3-bridges.mts` | 13/13 | **FAIL — "a bridge row was recorded at all — none"** (7 passed, 1 failed) |
| `validation/cross-language-fixtures/routes/verify.mts` | **24/24** clients → handler | **7/24** (17 fail: mounted routers, chained handlers, Express middleware) |
| `validation/cross-language-fixtures/bridges/verify.mts` | 23/23 | same pairs still link (the new plane produced links for them) |
| python fixtures | 91/0 | 91/0 |

The rvb1-3 and routes results are the evidence: the new extractor does not yet cover what
the legacy http-contract composer does (mounted prefixes, `router.route().get()` chains,
middleware chains), and `verify-rvb1-3` asserts the legacy row's SITE line (RV-B-1), which a
link does not carry. Retiring the legacy writer today would delete correct hand-offs from the
graph. So the gate is available to a caller that has checked the new plane's coverage for its
project (or when the new extractor closes those shapes) and is otherwise off.

**When to flip the default:** once the new-plane extractor covers the routes fixture
(24/24 through `brain_bridge_link`) and `verify-rvb1-3` has a link-based equivalent for the
RV-B-1 citation check. Then `BB_XL_RETIRE_SYNTHETIC` becomes the default, and the legacy
`generate`/`subprocess`/`ffi`/`http-contract` synthetic writers can be deleted.

### Findings 9 and 10 (read surface + refusal counter)

| finding | fix | commit |
|---|---|---|
| 9 — no consumer reads `brain_bridge_link` | `src/brain/bridge-links.ts`: `getBridgeLinks(db, projectId, { mechanism?, language?, limit? })` + `getBridgeLinkCounts`. Project-scoped; filters in SQL before the limit; `totalCount` always the full match set; `truncated` declared; `limit` must be a positive integer (0/negative/fractional refused); an absent table is `storeReadable: false` with a named reason, never a throw. Probe over the bridges/routes/xlprobe stores: 15 checks pass. **Standalone module** — nothing in `src/lsp`, `src/mcp` or `src/brain` calls it yet; wiring it into `bb_cross_language` would change that tool's answer shape and is left for its owner. | `22fc054f8` |
| 10 — refused bridge facts silently dropped | the store loop counts each `bridgeFactRefusal` per batch (a rolled-back batch does not commit its refusals), accumulates per-reason counts, returns `bridgeFactsRefused` / `bridgeFactRefusalReasons` from `storeResults`, and logs a warning with the reasons. Probe: two planted facts (bad mechanism, ffi without contractKey) → `refused: 2`, reasons recorded, 0 stored. | `303ca6496` |

## Verification commands

```
npx tsx script/xl/verify-bridge-contract.mts        # 15/15
bun run script/m14/run-fixtures.ts --lang python    # 91/0
npx tsc --noEmit
```

## Note on the two read surfaces (2026-12-27, after main merge)

Main independently added `src/lsp/bridge_facts.ts` (symbol-scoped facts + links for the editor
hover and `bb_cross_language`, with `bridgeSection` and `bridgeClusterCoverage`), which is the
wired consumer surface. `src/brain/bridge-links.ts` (added here in `22fc054f8`) is the
project-scoped query API (mechanism/language filters, limit/truncation, per-mechanism counts)
and currently has no caller. They are complementary (symbol-scoped vs project-scoped), not
duplicates, but the bridge-links module is an unwired surface today — wire it when a
project-wide bridge listing is needed, or fold its filters into `bridge_facts.ts`.

## Round-4 verification (2026-12-28) — Python bridge precision + consumers

Measured on real corpora with the real CLI (see `validation/cross-language/PYTHON-R4-MEASUREMENTS.md`):

- **False positives fixed** (PY-R4-XL01/02/04/05/07): 49 Python `message-contract` facts on
  requests+cython+ansible (bytes literals `b'HTTP/1.1 200 OK'`, `self.produce('commentline')`)
  → 0; 2 dynamic-url `http-contract` requests (f-string `GET /"`, `httpbin(...)`) → 0; shell
  command spawns now resolve the script token; one `_pb2.py` yields one generated-code fact;
  `PyInit_*`/pybind11 modules emit abi-link `PyInit_<module>`.
- **bridge-links wire-or-fold decision**: `src/brain/bridge-links.ts` is no longer standalone —
  `getBridgeLinkCounts` is called by `src/intelligence/graph/graph-engine.ts` under
  `includeBridges` (declared not-searched vs searched-none), and `getBridgeLinks` is the
  project-scoped read exercised by the `python-handoffs` gate. It stays a separate module from
  `src/lsp/bridge_facts.ts` (symbol-scoped vs project-scoped); no fold.
- **Retirement default**: `validation/cross-language-fixtures/python-handoffs/verify.mts`
  proves the default run keeps Python hand-offs on `brain_bridge_link` with no legacy
  synthetic `http-contract` row; routes 24/24 and bridges 12/12 still pass.

## Round-5 verification (2026-12-29) — Python import/route shapes, O(N²) perf, read surfaces

Measured on the four real corpora on a quiet host (see `validation/cross-language/PYTHON-R5-MEASUREMENTS.md`):

- **Parked items 1 and 2 are closed on main and re-confirmed** at `f8712fa20`: routes fixture
  **27/27** (mounted routers, `router.route().get()` chains, middleware last-handler, Fastify,
  Node client vocabulary, Vue SFC), bridges **12/12**, rvb1-3 **11/11** (link-based citation
  arm present). The retirement default (legacy synthetic writer suppressed per mechanism+pair)
  holds without the legacy writer.
- **PY-R5-XL01** (`07f576c60`, `376f0cfb1`): Python import-path shapes fixed — bare-dot
  from-imports (`from . import core` → `./core.py`, `from .. import util` → `../util.py`),
  star imports (`from . import *` → `./__init__.py`), multi-name `from . import a, b`, literal
  `importlib.import_module("pkg.m")`; absolute members are not guessed as submodules; one
  canonical target per import.
- **PY-R5-XL02/03** (`9c5f5677f`): same-file FastAPI `include_router(router, prefix=)` and
  Flask `register_blueprint(bp, url_prefix=)` (override semantics) compose prefixes; Python
  HTTP clients from `requests.Session()`/`httpx.Client()`/`aiohttp` (assignment and
  with-block) issue static requests; arbitrary receivers refused.
- **PY-R5-XL04** (`5076bb2c8`): `pythonHttpClientVars` was called inside the per-call walk
  (O(N²)) — hoisted once per file; `mapper.py` (169 KB) `extractBridgeFacts` 152,411 ms →
  1,619 ms.
- **Read surfaces**: `src/brain/bridge-links.ts` is wired (graph-engine `includeBridges`
  declaration via `getBridgeLinkCounts`, `bb bridges` report, and the project-scoped
  `getBridgeLinks` query in the python-handoffs gate). **Decision: no fold** with
  `src/lsp/bridge_facts.ts` (symbol-scoped vs project-scoped; verified on the Python fixture:
  default graph 0 bridge edges / `notSearched:true`; opt-in emits labelled `http-contract`
  edges with witness; impact default empty with `included:false`; opt-in returns
  `bridgeDependents` separately).
- **Broker precision**: 3,044 candidate Python files scanned across the four corpora → **0**
  message-contract facts (round-4 receiver/bytes guards hold).
- **Remaining shape decisions** (documented in the measurements report): Cython `.pyx`/`.pxd`
  unrouted (no grammar); pybind11 `m.def` is not an ABI symbol (only `PyInit_<module>` is);
  pydantic/dataclass is not a cross-language schema; Python GraphQL `gql()` consumer is not
  extracted (TS/JS only); `__all__` is not a file fact.
- **Perf profile (clean host)**: parse + `[1/10]` cross-file resolution dominate; bridge
  phases are small (`cross-language evidence` 0.18–18 s; pairing 0.15–3.7 s). The round-4
  30-min sqlalchemy / 25-min cython numbers were host contention, not a fixed cost.
