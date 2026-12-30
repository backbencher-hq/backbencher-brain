# Python cross-language coverage + precision — round-4 measurements (2026-12-28)

Worktree `python-r4` (branch `python-r4`, from main `31f76505f`). Measured on **real
corpora** with the real CLI (`bin/bb index <repo>` from the worktree's own `dist` build,
`BBEMBEDDING_DISABLED=1`, `BB_NO_AUTO_REFRESH=1`, isolated `BB_DATA_DIR` per corpus).

Corpora (cached under `/home/ishaq2321/bb_tests/repositories`):

| corpus | files indexed | languages present |
|---|---:|---|
| requests | 74 | python 37, markdown, yaml, make, xml, toml, html, css |
| sqlalchemy | 691 | python 676, rst, txt, yaml, md |
| cython | 616 | python 475, c 72, cpp 29, yaml, css, make, xml, bash, js, toml |
| ansible | 4,734 | python 1,848, yaml 2,049, sh 268, json, ps1, j2, ... (4734 admitted files) |

All four are Python-heavy but **none is a polyglot stack with a natural cross-language
contract**: requests/sqlalchemy/cython/ansible carry no second language that pairs with
Python by contract. The Python links that do exist on the fixture stacks are reported
separately (section 4), with sample truth verification.

## 1. Facts by mechanism — post-fix (2a07c543b + 0dc9b9c50 + 0db154bed)

Read from `brain_bridge_fact` grouped by `(mechanism, source_language)`. "Python facts"
are rows whose `source_language = 'python'`.

| corpus | all facts | python facts |
|---|---|---|
| requests | import-path 279 (python) | import-path 279 |
| sqlalchemy | import-path 6,024 (python) | import-path 6,024 |
| cython | import-path 1,729 py / 19 c / 4 cpp; ffi 466 c / 75 cpp; subprocess 2 py | import-path 1,729; subprocess 2 |
| ansible | import-path 7,885 py / 2 go; ffi 93 csharp / 5 py | import-path 7,885; ffi 5 |

**Baseline → post-fix on the same corpora** (lead's baseline stores plus the pre-fix
stores re-measured here):

| corpus | baseline non-import Python facts | post-fix non-import Python facts |
|---|---|---|
| requests | http-contract 2 (`GET /"`, `GET /status/204`), message-contract 2 (bytes literal `b'HTTP/1.1 200 OK\r\n\r\n'`) | **0** |
| sqlalchemy | 0 | 0 |
| cython | message-contract 16 (`commentline`, `NEWLINE`, `BEGIN_STRING`, ...), subprocess 2 | **message-contract 0**, subprocess 2 |
| ansible | message-contract 31 (`\r`, `\x03`, `C`, ...), ffi 5, http-contract 2 (dynamic URL `%s`) | **message-contract 0**, ffi 5, **http 0** |

So **49 false-positive Python message-contract facts** (2 requests + 16 cython + 31
ansible), **3 false http-contract requests** (2 requests + 2 ansible run — one request
store, one ansible; see note) and the duplicate generated-code facts are gone. Python
`import-path` facts are unchanged in count (they are real file-level imports of same
language; pairing filters same-family, so they create no links — kept as a fact census,
documented in the contract).

Note on the ansible count: the baseline store (pre-fix) held 2 python http-contract
requests and 31 py message-contract; post-fix it holds 2 py `ffi` binds (ctypes selinux
library) and no http/message facts. The 5 py ffi binds are genuine (`ctypes.CDLL` on
`libselinux.so.1` in `lib/ansible/module_utils/compat/selinux.py`).

## 2. Links by language pair

`brain_bridge_link` rows, post-fix:

| corpus | links | pairs |
|---|---:|---|
| requests | 0 | — (Python-only stack; same-family imports do not link) |
| sqlalchemy | 0 | — |
| cython | 1 | import-path cpp→c (not Python) |
| ansible | 0 | — |

No Python hand-off is linkable in these four corpora because no second language shares a
contract key with Python in them. That is a property of the corpora, not of the extractor.

On the contract fixture stack (`validation/cross-language-fixtures/bridge-contract`,
27 files, 11 languages), post-fix: **40 facts, 26 links**, 10 of them involving Python:

| mechanism | Python pair | contract key |
|---|---|---|
| http-contract | python→typescript | `GET /api/users/{}` |
| http-contract | python→rust | `GET /api/users/{}` |
| ffi | python→c / csharp→python / python→rust | `add_numbers` |
| subprocess | python→typescript | `subprocess:run_tool->../web/api.ts` |
| subprocess | typescript→python, rust→python | `scripts/tool.py`, `subprocess:runTool->./tool.py` |
| generated-code | python→protobuf | `gen:schema/service.proto` |
| import-path | typescript→python | `import-path:scripts/runner.ts->./tool.py` |

(Fixture facts were 43 pre-fix, 40 post-fix — the three generated-code duplicates for one
`service_pb2.py` were collapsed to one.)

## 3. Sample truth verification

Each sampled link was checked against the source file and line the facts carry.

**Contract fixture store** (links from the real CLI index, inspected row by row):

| link | define fact (file:line → text) | request fact (file:line → text) | true? |
|---|---|---|---|
| `http-contract POST /api/py/orders` python→typescript | `flask_api.py:11` `@app.route("/api/py/orders", methods=["POST"])` on `create_order` | `client.ts:7` `fetch("/api/py/orders", { method: "POST" })` in `createPyOrder` | yes |
| `http-contract GET /api/py/users/{}` python→typescript | `flask_api.py:6` `@app.route("/api/py/users/<int:uid>", methods=["GET"])` on `get_user` | `client.ts:3` `fetch(\`/api/py/users/${id}\`)` in `loadPyUser` | yes |
| `subprocess subprocess:runCheck->tools/check.py` typescript→python | `ts_runner.ts:4` `spawn("python3", ["tools/check.py"])` | same call; file `tools/check.py` exists | yes |
| `generated-code gen:schema/service.proto` python→protobuf | `schema/service_pb2.py` `# source: service.proto` (and convention) | `schema/service.proto` | banner yes; the `.proto` file itself is absent from the fixture (fact states the path the banner names) |
| `ffi add_numbers` python↔c/csharp | `binder.py:7` `add_numbers = lib.add_numbers` (`ctypes.CDLL("native.so")`) | `native/native.c` `int add_numbers`, `native/Interop.cs` `[DllImport("native")] add_numbers` | yes |

**Four-corpus sample** (2 rows per corpus for the non-import facts of each kind):

| corpus | fact | witness / line check |
|---|---|---|
| cython | subprocess `runtests.py` `generate_shared_utility` → `cython.py` / `cythonize.py` | `subprocess.run("cython.py")` literal in file; same language family → no link, by design |
| ansible | ffi `selinux.py` binds `selinux_getenforcemode`, `selinux_getpolicytype`, `freecon`, `lgetfilecon_raw`, `matchpathcon` | `ctypes.CDLL("libselinux.so.1")` then `lib.<name> = ...`; native lib is external so no link (facts are honest, unpaired) |

No sampled link was false. All 10 Python fixture links read as true hand-offs on the
contract's own terms (route method+path, ABI name, script path, generated artifact).

## 4. Precision defects fixed in this round (all gated)

| id | defect (measured) | fix | commit |
|---|---|---|---|
| PY-R4-XL01 | message-contract matched ANY `send`/`produce`/`publish`/`subscribe`/`consume` call and accepted bytes/f-string topics: 49 false facts on requests/cython/ansible (`sock.send(b'HTTP/1.1 200 OK')`, `self.produce('commentline')`) | broker-named/constructor-bound receiver required (segment boundary, chains with calls refused); static non-bytes/non-f/non-raw topics only | `5df2ecf6a`, `98846516d` |
| PY-R4-XL02 | http-contract request took any literal found anywhere in the call: `requests.get(httpbin("/status/204"))` and `requests.get(f"https://...:{port}/")` produced `GET /status/204` and `GET /"` | only an un-prefixed static first-argument string literal (or concatenated literals) proves a route request | `509201eac` |
| PY-R4-XL04 | shell-command spawn stored the whole command line as the target file (`spawn("sh",["-c","python3 tools/x.py"])`, `os.system("python3 tools/x.py")`) with no language → could never pair | extract the script token from the command literal and infer language from extension | `27be350e0` |
| PY-R4-XL05 | one `_pb2.py` with a protoc banner emitted 3 generated-code facts (`service`, `gen:service.proto`, `gen:schema/service.proto`) → 3 links; the banner path was unanchored | conventions live in one extractor; banner paths anchored to the artifact directory; banner wins over convention on the same key | `2a07c543b` |
| PY-R4-XL07 | CPython/pybind11 extension entry points were not represented; `PYBIND11_MODULE(native, m)` leaked as a fake `ffi` `PYBIND11_MODULE` fact | `PyInit_<module>` (C) and `PYBIND11_MODULE(<module>, ...)` (C++) emit one `abi-link`/`binds` keyed on `PyInit_<module>`; macro pseudo-function removed; `m.def` names not emitted (not ABI symbols) | `0db154bed` |

## 5. Python participation in the new extractors — verified / limits

| extractor | Python participation | status |
|---|---|---|
| message-contract (broker) | `KafkaProducer/KafkaConsumer/Redis/SQS/amqp` receivers with literal topics | **verified + fixed** (PY-R4-XL01); 0 false facts on all four corpora |
| schema-contract | `.proto`/OpenAPI/GraphQL defines facts: Python is a *consumer* on the `generated-code` side (`_pb2.py` → `gen:<schema>`); Python source is not itself a schema | verified on pb-grpc fixture; Python `_pb2.py` links to `.proto` via generated-code, not schema-contract |
| abi-link | `PyInit_*` + pybind11 modules | **implemented** PY-R4-XL07 (fixture proves `abi-link` keyed on `PyInit_native`, macro name omitted) |
| generated `_pb2` | `*_pb2.py`, `*_pb2_grpc.py` → one `generated-code` fact, banner-anchored | **verified + dedupe fixed**; pb-grpc corpus 20+ `_pb2`.py files |
| ffi (ctypes/cffi) | `CDLL/cffi.dlopen` + `local = lib.sym` | verified (ansible 5 binds, fixture `add_numbers`) |
| subprocess | `subprocess.run/...`, `os.system`, `-m pkg.tool`, shell command strings | verified + fixed (PY-R4-XL04) |
| HTTP routes | Flask `@app.route`, Blueprint `url_prefix`, FastAPI `APIRouter(prefix=)` | verified (fixture composed keys, py_client routes fixture) |

Documented limits (not implemented, on purpose):

- **Cython `.pyx` / `.pxd`** — deliberately unrouted by `language-detection.ts` (no
  grammar; measured 231/270 `.pyx` ERROR with the Python grammar). No bridge facts are
  extracted from them; they are not silently parsed. Cython *Python* files (`.py`) in
  the cython repo contribute normally (1,729 import facts, 2 subprocess facts) and the C
  files contribute 541 ffi facts.
- **`sh -c 'python x.py'`** now resolves (PY-R4-XL04) — the script token is extracted; a
  bare `python script.py` with no path/extension literal cannot cross families and is
  left to the ordinary same-language resolver.
- **pybind11 `m.def("add", &add)`** — Python-visible module attributes, not ABI symbols;
  a ctypes `lib.add` bind therefore pairs with the C function definition, not the pybind
  `m.def` (no `ffi` fact for `m.def`).
- **Same-family invariant**: python→python routes/spawns/imports never form a
  `brain_bridge_link` (the contract's own rule); they remain ordinary resolved graph
  edges.
- **The four corpora contain no cross-family Python counterpart** for any mechanism; the
  Python links are proven on fixture stacks, not on those corpora.

## 6. Consumers (item 3) — wire-or-fold decision

- `src/lsp/bridge_facts.ts` is the **wired** surface: symbol-scoped facts+links for editor
  hover (`src/lsp/hover.ts`) and `bb_cross_language` (`bridge.facts`, `bridge.links`,
  `clusterCoverage`). Verified by the `python-handoffs` gate (14 checks): `get_user` on the
  Flask fixture returns `bridge.declaredAbsent === false` with the `http-contract` fact and
  a rendered `bridgeSection` naming `typescript`.
- `src/brain/bridge-links.ts` is **wired** in two places since the graph engine landed:
  `getBridgeLinkCounts` is called by `src/intelligence/graph/graph-engine.ts` on
  `includeBridges: true` (reports `notSearched` vs `searched, none`), and its
  `getBridgeLinks` query is the project-scoped read used by the `python-handoffs` gate.
- **Decision: do NOT fold `bridge-links.ts` into `bridge_facts.ts`.** They are
  complementary and now both live: `bridge_facts` is symbol-scoped (hover / cross-language
  tool, indexed by source file), `bridge-links` is project-scoped (mechanical listing with
  mechanism/language filters, limit/truncation, counts for the graph declaration). Folding
  would either load every fact into the symbol path or lose the project-wide filtered
  listing. Documented in `validation/python-lane/review-2026-12-26/XL-CONTRACT-REVIEW.md`.

`includeBridges` verified on the real indexed Python fixture:

| surface | default | `includeBridges: true` |
|---|---|---|
| `graphTraversal("get_user")` | 0 bridge edges, `summary.bridgesIncluded: false`, `bridgeEdgesExcluded.notSearched: true` | labelled `bridge` edges: `http-contract GET /api/py/users/{}` (python define), `POST /api/py/orders`; `bridgesIncluded: true`, witness `@app.route(...) on get_user`, fact line 6 |
| `computeImpact("get_user")` | `bridgeDependents: []`, `bridgeDeclaration {included:false, storeReadable:false}` | 2 `bridgeDependents` (`http-contract`, direction `define`), `included:true, storeReadable:true, candidates:2`; not mixed into `impact` |

## 7. Retirement default (item 4)

Verified on `validation/cross-language-fixtures/python-handoffs/` (added this round, 14
checks, **default** environment with no `BB_XL_RETIRE_SYNTHETIC` override): the Flask
route ↔ TS fetch hand-off exists as `brain_bridge_link` (`python` defines → `typescript`
requests), the TS `spawn("python3", ["tools/check.py"])` → Python script link exists on the
new plane, and **0 legacy synthetic `http-contract` rows** survive in `brain_relationship`.
The routes fixture (24/24) and bridges fixture (12/12) gates still pass under the default.

## 8. Gates (all run on this tree)

| gate | result |
|---|---|
| `script/xl/verify-bridge-contract.mts` | 39/39 |
| `script/xl/verify-bridge-langs.mts` | 54/54 |
| `script/xl/verify-bridge-broker.mts` | 38/38 |
| `script/xl/verify-bridge-schema.mts` | 43 checks, 0 failed |
| `script/xl/verify-graph-bridges.mts` | 17/17 |
| `validation/tools/bb_cross_language/verify-bridge-plane.ts` | 10/10 |
| `validation/cross-language-fixtures/bridges/verify.mts` | 12/12 |
| `validation/cross-language-fixtures/routes/verify.mts` | 24/24 |
| `validation/cross-language-fixtures/python-handoffs/verify.mts` | 14/14 |
| `script/xl/verify-xl-fixes.ts` | 9/9 |
| `script/xl/verify-rvb1-3-bridges.mts` | 11/11 |
| `npx tsc --noEmit` | clean |

Note: `npm run test:xl` fails in this tree at `script/xl/verify-rva2-a3.ts` (4 passed, 3
failed — "stats/health count only readable vectors"), which is independent of the bridge
files (last touched in `7a63eaded`, `src/brain/stats`/`health`); every other gate above
passes.

## Method notes

- Per-file fact counts (fixture stacks) are measured by parsing each source with
  `ASTEngine.parseTree` and calling `extractBridgeFacts` + `pairBridgeFacts` from the
  tree, so they are the extractor's exact facts before storage.
- Store-level counts are `SELECT … FROM brain_bridge_fact / brain_bridge_link` on the
  `brain.db` written by `bin/bb index` (isolated `BB_DATA_DIR`).
- `import-path` baseline and post-fix counts match; the only per-corpus changes are the
  false-positive removals listed in section 4.
