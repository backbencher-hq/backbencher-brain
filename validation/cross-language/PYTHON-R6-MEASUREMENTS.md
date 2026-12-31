# Python cross-language coverage + precision — round-6 measurements (2026-12-31)

Worktree `python-r6` (branch `python-r6`, from main `0b8de5dea`). Measured on the four real
corpora with the real CLI (`bin/bb index <repo>` from this worktree's own `dist` build,
`BB_EMBEDDING_DISABLED=1`, `BB_NO_AUTO_REFRESH=1`, isolated `BB_DATA_DIR` per corpus).
At this head the R6 residual-shape extractors are in (`6317dd0bd`).

Corpora: `/home/ishaq2321/bb_tests/repositories/{requests,cython,sqlalchemy,ansible}`.

## 1. R5 bridge work holds at this head — facts by mechanism

Store-level `brain_bridge_fact` grouped by `(mechanism, source_language)` (clean stores
under `.tmp-r6/s/`; complete indexes: requests 74/74, cython 616/616, sqlalchemy 691/691,
ansible 4,734/4,734):

| corpus | all facts | python facts | round-5 (same measure) |
|---|---|---|---|
| requests | import-path 284 (python) | import-path 284 | 284 — **unchanged** |
| cython | import-path 1,715 py + 19 c + 4 cpp; ffi 108 (34 c + 74 cpp); subprocess 2 py | import-path 1,715; subprocess 2 | 1,715 + ffi 108 + subprocess 2 — **unchanged** |
| sqlalchemy | import-path 5,947 (python) | import-path 5,947 | 5,947 — **unchanged** |
| ansible | import-path 8,018 py + 2 go; ffi 93 csharp + 5 py | import-path 8,018; ffi 5 | 8,018 + ffi 5 — **unchanged** |

The four R5 counts (284 / 5,947 / 1,715 / 8,018) reproduce exactly; the R6 residual-shape
additions (Starlette/Django/Flask `add_url_rule`/Ninja/os.spawn/gRPC) add **0 facts on
these four corpora** (none of those frameworks or `os.popen`/`os.exec*`/`os.spawn*`/gRPC
patterns occurs in requests/sqlalchemy/cython/ansible; verified by candidate scan — the
only `os.popen`/`os.spawn*` hits in ansible are `broken_module_import`-style fixtures where
the literal is the bare program name `'echo'`, not a script path). R6 additions are gated
on the contract fixture (section 5).

FFI precision change holds: cython `ffi` is 108 exported C/C++ symbols only (main's
exported-only guard; Cython Utility `.c` are static/inline and correctly excluded), and
ansible's 5 Python ffi binds are the real `ctypes.CDLL("libselinux.so.1")` bindings in
`lib/ansible/module_utils/compat/selinux.py` (lines 40–47 bind `lgetfilecon_raw`,
`matchpathcon`, `selinux_getenforcemode`, `selinux_getpolicytype`, `freecon`).

## 2. Extractor-level verification (uncontended)

Candidate pre-filter scan (Python files containing any bridge-relevant call shape) on the
r6 extractor: requests 30 candidate files → 0 non-import facts; cython 39 → subprocess 2;
sqlalchemy 185 → 0; ansible 316 → ffi 5. No new message-contract, http-contract, or
schema-contract false positives from the R6 arms.

Message-contract broker (round-4 receiver/bytes guards): 0 facts across the four corpora
(the R5 broker scan over 3,044 candidate files also found 0; no Python broker code in these
repos).

## 3. Links by language pair

Store-level `brain_bridge_link`: **0 links on all four corpora** (same as R4/R5; none of
the four has a cross-family contract-key counterpart, and `knownFiles` + same-family
invariant keep same-language imports out).

Contract fixture stack (`validation/cross-language-fixtures/bridge-contract`, 29 files):
**45 facts, 27 links**, 9 involving Python — identical to R5:

| mechanism | Python pair | contract key |
|---|---|---|
| http-contract | python→typescript, python→rust | `GET /api/users/{}` |
| ffi | csharp→python, c→python, python→rust | `add_numbers` |
| subprocess | python→typescript, typescript→python, rust→python | `run_tool->../web/api.ts`, `runTool->./tool.py`, `scripts/tool.py` |
| import-path | typescript→python | `scripts/runner.ts->./tool.py` |
| generated-code | python→protobuf | `gen:schema/service.proto` |

## 4. Sample truth verification (r6 head)

| link / fact | source check (file:line → text) | true? |
|---|---|---|
| `http-contract GET /api/users/{}` python defines | `api/app.py:5` `@app.route('/api/users/<int:uid>', methods=['GET'])` on `get_user` | yes |
| `http-contract GET /api/users/{}` typescript requests | `web/api.ts:4` `const r = await fetch(\`/api/users/${id}\`)` | yes |
| `ffi add_numbers` python binds | `python/binder.py:7` `add_numbers = lib.add_numbers`; `native/native.c:1` `int add_numbers(int a, int b)` | yes |
| `subprocess run_tool->../web/api.ts` | `python/runner.py:8` `subprocess.run(["node", "../web/api.ts"])`; `web/api.ts` exists | yes |
| `generated-code gen:schema/service.proto` | `schema/service_pb2.py:2` `# source: service.proto`, anchored to `schema/service.proto` | yes (banner) |
| ansible ffi 5 binds | `selinux.py:40-47` `_funcmap` + `_selinux_lib.<sym>` on `ctypes.CDLL("libselinux.so.1")` | yes |
| cython subprocess 2 | `runtests.py:2899` `sys.executable, 'cython.py', '--generate-shared'`; `:2906` `'cythonize.py', '-bi'` | yes (same family, no link by design) |
| R6 residual route shapes (fixture probes) | Starlette `Route("/users/{id}", user_handler, methods=["GET","POST"])` → GET/POST; `WebSocketRoute("/ws", ws)` → `WS /ws`; Django `path("api/orders/<int:pk>/", views.order_detail)` → `GET /api/orders/{}`, `include()` skipped; Flask `add_url_rule("/api/items", "items", list_items, methods=["GET","POST"])` → GET/POST; Ninja `api.add_router("/api/", router)` → `GET /api/users`; gRPC `UserServiceStub(ch).GetUser()` → `POST /UserService/GetUser` pairs with proto `POST /hello.v1.UserService/GetUser` | yes |

No false Python fact or link found at r6 head.

## 5. Residual Python shapes — what R6 added and what is ruled/documented

Added (PY-R6-XL01/02/03, commit `6317dd0bd`; contract gate 58 → 67):

| shape | extraction |
|---|---|
| Starlette `Route(path, handler, methods=[...])` / `WebSocketRoute(path, ws)` | `http-contract` defines (GET default, methods list, `WS` marker); handler positional or `endpoint=`/`handler=` keyword |
| Django `path("route/", view)` / `re_path` in `urlpatterns` | `http-contract` defines; `<int:pk>` → `{}`; `include(...)` skipped; regex `re_path` with metacharacters refused |
| Flask `app.add_url_rule(path, endpoint, view, methods=[...])` | `http-contract` defines; handler 3rd positional or `view_func=` keyword (endpoint string never the symbol) |
| Django Ninja `api.add_router("/api/", router)` | mount graph composes the router's `@router.get` route under the prefix |
| aiohttp `web.RouteTableDef` + `@routes.get` | already covered by the decorator arm; gated |
| FastAPI `Depends` / `methods=[...]` | already covered; gated |
| `os.popen`, `os.exec*`, `os.spawn*` script literals | `subprocess` spawns facts (script token + language) |
| Python gRPC `*Stub(channel)` RPC call | `http-contract` request `POST /<Service>/<Rpc>` (bare), paired by `grpcKeyMatches` with the proto `POST /<pkg>.<Service>/<Rpc>` define |

Ruled / documented (no fact invented):

| shape | decision | evidence |
|---|---|---|
| Cython `.pyx` → `.c` codegen | **not extracted** — `.pyx`/`.pxd` are unrouted by `language-detection.ts` (no grammar); a generated `.c` from `.pyx` has no verifiable banner/source convention in these corpora (no `Generated by Cython` banner found). Documented; no guess. | parse throws `Unsupported file type`; repo scan |
| Python `.pyi` stubs | `.pyi` maps to language `python` (same family); the analyzer parses it as Python, and bridge facts are already emitted from `.pyi` through the same arms where present. No separate generated-code convention (stubs are hand-written or generator output; a `*.pyi` filename is NOT proof of generation). Only 2 `.pyi` files in the four corpora. | probe: `pyi_stub.pyi` → 0 non-import facts; 2 `.pyi` files total |
| `PyMethodDef` names | **documented limitation** — a `PyMethodDef` table entry `{"add_numbers", add_numbers, ...}` names a Python-visible method, not a native ABI symbol a foreign binder resolves (same rule as pybind11 `m.def`). The underlying C function `add_numbers` is already an `ffi` fact (exported) if non-static, so a binder pairs it there. Cython Utility `.c` contain many `PyMethodDef` tables but are static includes. | probe: `PYBIND11_MODULE`/`PyMethodDef` decision from R5 |
| pydantic / dataclass | **not a cross-language schema** — Python-internal data model, not a schema file another language implements/generates from; emitting `schema-contract` would be a same-family name guess. No fact. | probe: `class User(BaseModel)` / `@dataclass class Order` → only import-path |
| Celery tasks | no cross-language contract — a Celery task name is internal to the Python worker graph (no foreign counterpart in these corpora); not extracted | probe: `celery_tasks.py` → 0 facts |
| `shutil.which` | path probe, not a spawn — no fact (no process is spawned) | static reasoning |
| `python3 -m pkg` variants | already handled (`-m` literal + next literal); a non-literal module refused | R4 gate |
| ctypes `WinDLL`/`dll` | already handled by `PY_FFI_LIB_CTOR` (`WinDLL|windll|cdll|CDLL|PyDLL|LoadLibrary`); `ctypes.cdll.LoadLibrary(...)` is a member call whose callee text ends in `LoadLibrary` → accepted. Windows-only libs have no in-repo C counterpart in these corpora so they stay unpaired (honest). | probe: `ctypes.WinDLL("kernel32")` + `kernel32.GetProcAddress` → ffi binds; `ctypes.cdll.LoadLibrary(...)` accepted |
| `ctypes.cdll.LoadLibrary(lib_so)` with a variable lib | library literal not read when the argument is a variable — no fact (no static evidence of which library). | ansible `_crypt.py:83` uses a variable; correctly no fact |

## 6. Consumer surfaces (item 3)

- `src/lsp/bridge_facts.ts` (symbol-scoped, wired to hover + `bb_cross_language`) and
  `src/brain/bridge-links.ts` (project-scoped; wired via `getBridgeLinkCounts` in
  `graph-engine.ts` + `bb bridges`, `getBridgeLinks` in the python-handoffs gate) remain
  separate — **no fold** (unchanged from R5).
- `includeBridges` verified on the Python fixture (`python-handoffs` gate, 14/14): default
  graph 0 bridge edges + `bridgesIncluded:false` + `bridgeEdgesExcluded.notSearched:true`;
  opt-in emits labelled `http-contract GET /api/py/users/{}` / `POST /api/py/orders` edges
  (witness `@app.route(...) on get_user`, fact line 6); impact default empty with
  `bridgeDeclaration{included:false,storeReadable:false}`, opt-in returns 2
  `bridgeDependents` (define side), not mixed into `impact`.
- Doc matrix check: `docs/CROSS-LANGUAGE-BRIDGE-CONTRACT.md` "Shared extractor" line lists
  Python (routes, requests, subprocess, FFI) — still true; R6 adds residual route shapes,
  `os.*` spawn and gRPC stub requests, which the doc now notes (see the R6 update appended
  to the doc).

## 7. Gates at this head (all green)

| gate | result |
|---|---|
| `script/xl/verify-bridge-contract.mts` | **67/67** (was 58 at R5 start) |
| `script/xl/verify-bridge-langs.mts` | **81/81** |
| `script/xl/verify-bridge-schema.mts` | **104 checks, 0 failed** |
| `script/xl/verify-bridge-broker.mts` | **43/43** |
| `script/xl/verify-graph-bridges.mts` | **18/18** |
| `script/xl/verify-cli-bridges.mts` | **PASSED: 19 checks** |
| `validation/tools/bb_cross_language/verify-bridge-plane.ts` | **11/11** |
| `validation/cross-language-fixtures/bridges/verify.mts` | **12/12** |
| `validation/cross-language-fixtures/routes/verify.mts` | **27/27** |
| `validation/cross-language-fixtures/python-handoffs/verify.mts` | **14/14** |
| `script/xl/verify-xl-fixes.ts` | **9/9** |
| `script/xl/verify-rvb1-3-bridges.mts` | **11/11** |
| `npx tsc --noEmit` | clean |

## 8. Clean-host bridge phase timings (item 5)

Measured on this host at r6 head (load varied 2–25; bridge-owned phases are insensitive):

| corpus | cross-language evidence | pairing pass (3 runs) | total index |
|---|---:|---:|---:|
| requests | 0.20 s | 25–36 ms (facts 284) | 32.8 s |
| cython | 3 s | 85–190 ms (facts 1,848) | 493 s |
| sqlalchemy | 13 s | 98–227 ms (facts 5,947) | 1,476 s |
| ansible | 16 s | 151–499 ms (facts 8,118) | 1,648 s |

No O(N²) in Python bridge paths after the R5 hoist (`pythonHttpClientVars` once per file;
`mapper.py` 169 KB `extractBridgeFacts` 1.6 s). Pairing is linear in fact count
(284 → 30 ms, 1,848 → ~130 ms, 5,947 → ~150 ms, 8,118 → ~250 ms warm). Dominant index cost
remains parse (worker pool) and the `[1/10]` cross-file resolution — not in bridge scope.

## Method notes

- Store counts: `SELECT mechanism, source_language, COUNT(*) FROM brain_bridge_fact GROUP
  BY 1,2` on the `brain.db` written by `bin/bb index` with isolated `BB_DATA_DIR`.
- Clean stores were created under `.tmp-r6/s/` in the worktree (gitignored) because `/tmp`
  was wiped between waves; requests/cython/sqlalchemy/ansible were all re-indexed at this
  head. Pairing timings measured stand-alone via `pairStoredBridgeFacts` on those stores.
- Candidate scan: per-file `ASTEngine.parseTree` + `extractBridgeFacts` +
  `extractBridgeBrokerFacts` for files matching a bridge-relevant call-shape prefilter.
