# Python cross-language coverage + precision — round-5 measurements (2026-12-29)

Worktree `python-r5` (branch `python-r5`, from main `f8712fa20`). Measured on **real
corpora** with the real CLI (`bin/bb index <repo>` from this worktree's own `dist` build,
`BB_EMBEDDING_DISABLED=1`, `BB_NO_AUTO_REFRESH=1`, isolated `BB_DATA_DIR` per corpus) on a
**quiet host** (load average 2–8; round-4's 30-min sqlalchemy / 25-min cython timings were
host contention from parallel lane jobs — see §7).

Corpora (cached under `/home/ishaq2321/bb_tests/repositories`):

| corpus | files indexed | languages |
|---|---:|---|
| requests | 74 | python 37, markdown, yaml, make, xml, toml, html, css |
| cython | 616 | python 475, c 72, cpp 29, yaml, css, make, xml, bash, js, toml |
| sqlalchemy | 691 | python 676, rst, txt, yaml, md |
| ansible | 4,734 | python 1,848, yaml 2,049, sh 268, json, ps1, j2, ... |

## 0. Parked items 1 and 2 — already closed on main (confirmed)

| gate | result on `python-r5` at `f8712fa20` (retirement default ON) |
|---|---|
| `validation/cross-language-fixtures/routes/verify.mts` | **27/27** — mounted routers (`app.use('/api2', router)`, 352-shape), `router.route(name).get(handler)` chains, Express middleware (last handler), Fastify object routes, Node client vocabulary, Vue SFC `<script>` request |
| `validation/cross-language-fixtures/bridges/verify.mts` | **12/12** |
| `script/xl/verify-rvb1-3-bridges.mts` | **11/11 ALL PASS** — includes the link-based citation arm (`RV-B-1 new-plane subprocess: the fact cites the SPAWN site`, `names the spawned script file truthfully`, `paired into a link`) |
| `validation/cross-language-fixtures/python-handoffs/verify.mts` | **14/14** — Python-centered fixture: route + spawn links on `brain_bridge_link`, 0 legacy synthetic `http-contract` rows |

So the 0.3.x retirement flip (legacy synthetic writer retired by default, suppression
per mechanism+file pair) holds without the legacy writer: the new extractor covers the
routes fixture at 27/27 through `brain_bridge_link`. No fix was needed for items 1–2 in
round 5.

## 1. Facts by mechanism — round-5 clean-host stores (R5 extractor: `07f576c60`, `9c5f5677f`, `376f0cfb1`, `5076bb2c8`)

Clean-host stores (`/tmp/r5d-*`, requests `/tmp/r5h-req4`), `brain_bridge_fact` grouped by
`(mechanism, source_language)`:

| corpus | all facts | python facts |
|---|---|---|
| requests | 284 — import-path 284 | import-path 284 |
| cython | 1,848 — import-path 1,715 py + 19 c + 4 cpp (=1,738); ffi 108 exported (34 c + 74 cpp); subprocess 2 py | import-path 1,715; subprocess 2 |
| sqlalchemy | 5,947 — import-path 5,947 | import-path 5,947 |
| ansible | 8,118 — import-path 8,018 py + 2 go (=8,020); ffi 93 csharp + 5 py | import-path 8,018; ffi 5 |

Round-4 → round-5 Python import-path: requests 279 → 284, sqlalchemy 6,024 → 5,947,
cython 1,729 → 1,715, ansible 7,885 → 8,018. The cython **ffi** drop (541 → 108) is
main's `d63571dfe` ("C/C++ ffi facts only for exported functions: static/main are not FFI
boundaries") — Cython's `Cython/Utility/*.c` are static/inline fragments, so only 108
genuine exported symbols remain, which is the correct precision move. The cython
import-path drop is the R5 shape fixes removing the bogus root `core.py` form and the
`__init__` twin; the ansible rise is the previously-missed bare-dot and `import_module`
shapes.

## 2. Facts by mechanism — extractor-level measurement (no indexer contention)

Measured by parsing each `.py` file with `ASTEngine.parseTree` and calling
`extractBridgeFacts` directly (candidate pre-filter for non-import shapes); these are the
exact analyzer-level counts.

| corpus | py files parsed | import-path | non-import Python facts |
|---|---:|---:|---|
| requests | 37 | 284 | 0 |
| cython | 476 | 1,717 | subprocess 2 (`runtests.py` → `cython.py`, `cythonize.py`) |
| sqlalchemy | 676 | 5,950 | 0 |
| ansible | 1,855 | 8,317 | ffi 5 (ctypes `selinux.py` on `libselinux.so.1`) |

Message-contract broker scan across all four corpora (3,044 candidate Python files with
any broker-like call): **0 message-contract facts** — no Python false positives survive
the round-4 receiver guard (PY-R4-XL01) and no real broker call exists in these corpora.

## 3. Links by language pair

Store-level `brain_bridge_link` after round 5: **0 links on all four corpora** — the same
fact as round 4 (requests/cython/ansible/sqlalchemy are Python-dominated plus
non-contract companions; no cross-family contract-key counterpart exists, and the
`knownFiles` census filter + same-family invariant keep same-language import paths out).

Contract fixture stack (`validation/cross-language-fixtures/bridge-contract`, 29 files):
**45 facts, 27 links**, 9 involving Python:

| mechanism | Python pair | contract key |
|---|---|---|
| http-contract | python→typescript, python→rust | `GET /api/users/{}` |
| ffi | csharp→python, c→python, python→rust | `add_numbers` |
| subprocess | python→typescript, typescript→python, rust→python | `run_tool->../web/api.ts`, `runTool->./tool.py`, `scripts/tool.py` |
| import-path | typescript→python | `scripts/runner.ts->./tool.py` |
| generated-code | python→protobuf | `gen:schema/service.proto` |

Round-4 fixture comparison: 40 facts / 26 links (round 4) → **45 / 27** (round 5; the
schema fixture grew OpenAPI+GraphQL facts on main, and the R5 import-shape fixes keep the
same 9 Python links with cleaner import paths). Fixture Python `import-path` facts are 5
(unchanged count; targets now `./…` relative for bare-dot forms).

## 4. Sample truth verification (R5)

Fixture store links (real CLI index, rows inspected; same fixture as round 4 plus the new
R5 checks):

| link | define (file:line → text) | request (file:line → text) | true? |
|---|---|---|---|
| `http-contract GET /api/users/{}` python→typescript | `api/app.py:5` `@app.route('/api/users/<int:uid>', methods=['GET'])` on `get_user` | `web/api.ts:4` `fetch(\`/api/users/${id}\`)` in `loadUser` | yes |
| `http-contract GET /api/users/{}` python→rust | same define | `rust/src/lib.rs:7` `reqwest::get("http://service/api/users/1")` in `notify` | yes |
| `ffi add_numbers` c→python / csharp→python | `native/native.c:1` `int add_numbers`, `native/Interop.cs:4` `[DllImport("native")] add_numbers` | `python/binder.py:7` `add_numbers = lib.add_numbers` (`ctypes.CDLL("native.so")`) | yes |
| `subprocess run_tool→../web/api.ts` python→typescript | `python/runner.py:8` `subprocess.run(["node", "../web/api.ts"])` | same; file `web/api.ts` exists | yes |
| `subprocess runTool→./tool.py` typescript→python | `scripts/runner.ts:4` `spawn("./tool.py")` | same; `scripts/tool.py` exists | yes |
| `generated-code gen:schema/service.proto` python→protobuf | `schema/service_pb2.py` `# source: service.proto` anchored to `schema/service.proto` | `schema/service.proto` | banner true (`.proto` absent in fixture) |
| `import-path import-path:scripts/runner.ts->./tool.py` | `scripts/runner.ts` `import "./tool.py"` | `scripts/tool.py` exists | yes |

Python route/mount shapes verified by unit probes (`verify-bridge-contract.mts` 58/58):
FastAPI `APIRouter(prefix="/users")` + `app.include_router(router, prefix="/api/v1")` →
`GET /api/v1/users/{}`; Flask `Blueprint(url_prefix="/orders")` + `app.register_blueprint(bp, url_prefix="/api")` → `GET /api/list` (override, Flask semantics); `register_blueprint(bp)` without prefix → `GET /orders/list`; `requests.Session()` assignment and `with requests.Session() as w:` → static requests; arbitrary `obj.get("/api/x")` → no fact.

Corpus sample truth: ansible's 5 Python ffi binds are real `ctypes.CDLL("libselinux.so.1")`
bound names in `lib/ansible/module_utils/compat/selinux.py`; cython's 2 subprocess facts
are real `subprocess.run("cython.py")` / `subprocess.run("cythonize.py")` in
`runtests.py` (same family, no link by design). No false Python link was found.

## 5. Round-5 Python bridge-shape work

| id | shape | status | commit |
|---|---|---|---|
| PY-R5-XL01 | Python `from . import X` / `from .. import X` / `from . import *` / multi-name from-imports / `importlib.import_module("pkg.m")` (incl. alias + relative `package=`) | **fixed**: bare-dot from-imports are relative (`./core.py`, `../util.py`), star names the package (`./__init__.py`), each name of `from . import a, b` is a submodule, literal `import_module` names the module (non-literal refused), one canonical target per import (no `__init__` twin; absolute members are not guessed as submodules) | `07f576c60`, `376f0cfb1` |
| PY-R5-XL02 | FastAPI `app.include_router(router, prefix=...)` + `APIRouter(prefix=...)`; Flask `app.register_blueprint(bp, url_prefix=...)` (overrides blueprint prefix per Flask `BlueprintSetupState`) and no-prefix case | **fixed**; nested mount graph with cycle cut; cross-file mounting is a documented limit | `9c5f5677f` |
| PY-R5-XL03 | Python HTTP clients from session objects: `s = requests.Session()`, `with requests.Session() as w:`, `httpx.Client()`, `aiohttp.ClientSession()`; attribute receivers like `self.session.get(...)` | **fixed**; arbitrary receivers refused | `9c5f5677f` |
| PY-R5-XL04 | `pythonHttpClientVars(root)` was called inside the per-call walk callback → one full-tree pass per call node (O(N²)); measured on `sqlalchemy/lib/sqlalchemy/orm/mapper.py` (169 KB): `extractBridgeFacts` **152,411 ms → 1,619 ms**; `compiler.py` (294 KB) 3,453 ms | **fixed** (hoisted once per file) | `5076bb2c8` |

Remaining item-4 shapes — decisions and evidence (probed in `verify-bridge-contract.mts`
and the probe below):

| shape | decision | evidence |
|---|---|---|
| **Cython `.pyx` / `.pxd`** | **documented unsupported** — not routed by `language-detection.ts` (no grammar; `.pyx` 231/270 ERROR measured in round 3). `ASTEngine.parseTree("m.pyx")` throws `Unsupported file type`. `.py` files of the cython repo contribute normally; Cython utility `.c` files contribute 108 exported `ffi` facts. No guess is emitted. | gate: "Cython .pyx is not routed (documented unsupported language)" |
| **pybind11 `m.def("add", &add)`** | `PYBIND11_MODULE(native, m)` emits **abi-link** `PyInit_native` (the generated CPython entry). `m.def` names are Python-visible module attributes, NOT ABI symbols — a ctypes `lib.add` binds the C function `add` (which *is* an `ffi` fact because the C++ definition is exported), so `m.def` itself emits no fact. Documented limit. | probe: `m.cpp` → `ffi add`, `abi-link PyInit_native`; `ffi` pairs `add` with `binder.py` |
| **schema-contract pydantic / dataclass** | **not a cross-language bridge** — a pydantic `BaseModel` or `@dataclass` class is a Python-internal data model; it is not a schema file that another language generates from or implements. Emitting `schema-contract` facts for it would create same-family keys that never pair (and would be a name-match guess). No fact emitted; documented. | probe: `class User(BaseModel)` / `@dataclass class Order` → only `import-path` (pydantic.py / dataclasses.py); no schema fact |
| **Python GraphQL consumer (`gql(...)`)** | GraphQL consumer facts in `bridge-extract-schema.ts` are implemented for TS/JS only (Apollo `gql\`` tags / `graphql(\`...\`)`). Python's `graphql-core` `gql("query ...")` is a call form, not a tagged template; it is not extracted and emits no schema request fact. Documented limit (no corpora file in requests/sqlalchemy/cython/ansible uses `gql(`). | probe: `gql("query GetUser {...}")` → only `import-path` |
| **`__all__` re-exports** | `__all__` is a Python export list, not an import; the re-export *imports* (`from .core import Widget`) already emit `import-path` (`./core.py`). No separate fact for the list itself (it names symbols, not files). | probe: `__all__ = ["Widget","helper"]` → 2 import-path facts (`./core.py`, `./util.py`) |
| **message-contract broker** | verified: 0 false positives across the four corpora (3,044 candidate files scanned); bytes/f-string topics, non-broker receivers, call chains refused (round-4 fix); broker-named/ctor-bound receivers still emit. | §2 + probe: `sock.send(b'...')`, `self.produce('commentline')`, `self.connection.send('x')` → no fact; `producer.send('orders')` → 1 |

## 6. Read surfaces (item 5) — wire-or-fold decision

- `src/lsp/bridge_facts.ts`: symbol-scoped, **wired** (editor hover via `src/lsp/hover.ts`, `bb_cross_language` `bridge` section).
- `src/brain/bridge-links.ts`: project-scoped — **wired**, not standalone any more:
  - `getBridgeLinkCounts` is called by `src/intelligence/graph/graph-engine.ts` (`includeBridges: true` declaration: searched vs not-searched) and by `src/cli/bridges.ts` (`bb bridges` report);
  - `getBridgeLinks` is the project-scoped filtered query (mechanism/language/limit/truncation), exercised by `validation/cross-language-fixtures/python-handoffs/verify.mts`.
- **Decision: keep both, no fold.** Different scopes (symbol vs project), different consumers; folding would force the hover path to read the whole project or drop the filtered listing. Documented in `validation/python-lane/review-2026-12-26/XL-CONTRACT-REVIEW.md`.
- `includeBridges` verified for Python links on the `python-handoffs` fixture (14/14): default graph has 0 bridge edges, `bridgesIncluded:false`, `bridgeEdgesExcluded.notSearched:true`; `includeBridges:true` emits labelled `http-contract GET /api/py/users/{}` and `POST /api/py/orders` edges with witness `@app.route(...) on get_user` / fact line 6; default impact `bridgeDependents:[]` with `bridgeDeclaration{included:false,storeReadable:false}`, opt-in gives 2 `bridgeDependents` (define side), not mixed into `impact`.

## 7. Performance profile (item 6)

**Clean-host CLI phase breakdown** (this host was quiet, load 2–8; R5 dist):

| corpus | total | discovery | parse | derive | resolve cross-file | cross-language evidence | enrich | import lane |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| requests | 72.5 s | 0.1 s | 65 s | 5 s | 3 s | 0.18 s | ~1 s | 0.3 s |
| cython | 192.5 s | 0.2 s | 64 s | 127 s | 105 s | 2 s | 14 s | 1 s |
| sqlalchemy | 1,108 s | 0.2 s | 532 s | 575 s | 428 s | 8 s | 102 s | 2 s |
| ansible | 756 s | 1 s | 260 s | 491 s | 402 s | 18 s | 40 s | 10 s |

Dominant costs: **parse** (analyzer, per-file worker pool) and **resolving cross-file
relationships** (store resolver; `[1/10]` phase = ~50–60% of derive). The bridge-owned
phases are small: `cross-language evidence` 0.18–18 s, and the new-plane pairing pass
(`pairStoredBridgeFacts`) measured stand-alone: requests 149 ms, cython 800 ms,
sqlalchemy 2.67 s, ansible 3.69 s (one full re-pair of 279–7,985 facts).

**Bridge-extractor O(N²) fix (in scope, PY-R5-XL04):** `pythonHttpClientVars(root)` was
recomputed inside the per-call walk callback; on `mapper.py` (169 KB, 38 facts)
`extractBridgeFacts` took **152,411 ms** before the hoist and **1,619 ms** after
(94×); `compiler.py` 294 KB now 3,453 ms. This removed a multi-minute parse-phase
multiplier on sqlalchemy-size corpora.

**Not in my scope (report only):** the 30-min sqlalchemy / 25-min cython round-4 numbers
were host contention (38–45 load from parallel lane indexers on 8 CPUs), not a fixed
cost; clean-host they are 18.5 min and 3.2 min. The remaining dominant cost is the
Python analyzer parse (per-file worker pool) plus the store's `[1/10]` cross-file
resolution — both owned by py-core / py-store.

## 8. Gates (final tree)

| gate | result |
|---|---|
| `script/xl/verify-bridge-contract.mts` | **58/58** (was 45/45 at r5 start; +13 new Python checks) |
| `script/xl/verify-bridge-broker.mts` | **43/43** |
| `script/xl/verify-bridge-schema.mts` | **104 checks, 0 failed** |
| `script/xl/verify-bridge-langs.mts` | **62/62** |
| `script/xl/verify-graph-bridges.mts` | **18/18** |
| `script/xl/verify-cli-bridges.mts` | **PASSED: 19 checks** |
| `validation/tools/bb_cross_language/verify-bridge-plane.ts` | **11/11** |
| `validation/cross-language-fixtures/bridges/verify.mts` | **12/12** |
| `validation/cross-language-fixtures/routes/verify.mts` | **27/27** |
| `validation/cross-language-fixtures/python-handoffs/verify.mts` | **14/14** |
| `script/xl/verify-xl-fixes.ts` | **9/9** |
| `script/xl/verify-rvb1-3-bridges.mts` | **11/11** |
| `npx tsc --noEmit` | clean |

## Method notes

- Per-file fact counts: `ASTEngine.parseTree` + `extractBridgeFacts` on each source; the
  extractor-only numbers are uncontended (per-file, no worker pool) and match store-level
  counts except for files the indexer skipped/errored on.
- Store-level counts: `SELECT … FROM brain_bridge_fact / brain_bridge_link` on the
  `brain.db` written by `bin/bb index` with an isolated `BB_DATA_DIR`.
- Clean-host stores: `/tmp/r5d-{cython,sqlalchemy,ansible}` and the lead's
  `/tmp/r5h-req4` (requests; facts import-path 284 — identical to the extractor count).
