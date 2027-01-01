# Python cross-language coverage + precision — round-7 measurements (2026-12-31)

Worktree `python-r7` (branch `python-r7`, from main `b2a347c68`, which includes all R4–R6
bridge work). Measured on the four real corpora with the real CLI (`bin/bb index <repo>`
from this worktree's own `dist` build, `BB_EMBEDDING_DISABLED=1`, `BB_NO_AUTO_REFRESH=1`,
isolated `BB_DATA_DIR` per corpus under `.tmp-r7/s/`).

Corpora: `/home/ishaq2321/bb_tests/repositories/{requests,cython,sqlalchemy,ansible}`.

## 1. R5/R6 bridge plane holds at this head — facts by mechanism

Store-level `brain_bridge_fact` grouped by `(mechanism, source_language)`; complete indexes
(requests 74/74, cython 616/616, sqlalchemy 691/691, ansible 4,734/4,734). R7 shape changes
(`5023fc31a`) were applied after this baseline index — see §2 for the post-R7 re-measure.

| corpus | all facts | python facts | R6 | R5 |
|---|---|---|---|---|
| requests | import-path 284 (python) | import-path 284 | 284 | 284 |
| cython | import-path 1,715 py + 19 c + 4 cpp; ffi 108 (34 c + 74 cpp); subprocess 2 py | import-path 1,715; subprocess 2 | 1,715 + ffi 108 + 2 | same |
| sqlalchemy | import-path 5,947 (python) | import-path 5,947 | 5,947 | 5,947 |
| ansible | import-path 8,018 py + 2 go; ffi 93 csharp + 5 py | import-path 8,018; ffi 5 | same | same |

R5/R6 import-path counts reproduce exactly at this head (284 / 5,947 / 1,715 / 8,018).

**Post-R7 re-index (R7 extractor in the dist build, ansible 4,734/4,734):** Python `ffi`
**5 → 8**: `user.py` `getspnam` (from `ctypes.cdll.LoadLibrary(t.cast(str, ctypes.util.find_library('c')))`)
and `display.py` `wcwidth` + `wcswidth` (from `ctypes.cdll.LoadLibrary(ctypes.util.find_library('c'))`),
on top of the 5 `selinux.py` binds. Extract-level scans on requests/cython/sqlalchemy with the
R7 rule find 0 additional Python ffi facts. `rpm_key.py` (`ctypes.CDLL(lib_path)` — library from
a variable) and `_crypt.py` (`LoadLibrary(lib_so)`) correctly stay fact-less: no static library
name.

The other R7 shapes — `sh -c 'python3 tools/x.py'`, `spawn("python3", ["-m", "pkg.mod"])`,
Django `include("blog.urls")` — are fixture-proven (gate 72/72) and add **0** stored facts on
these four corpora (the shapes do not occur in them).

## 2. R7 shape changes (commit `5023fc31a`, contract gate 67 → 72)

| id | shape | result |
|---|---|---|
| PY-R7-XL01 | quoted shell commands after `-c`: `exec("sh -c 'python3 tools/x.py'")`, `exec('sh -c "python3 tools/x.py"')`, `os.system("sh -c 'python3 tools/z.py'")` | fixed: shell quotes stripped from the script token before the extension test and language inference (was `tools/z.py'` with no `targetLanguage`); now `tools/z.py` + `python` |
| PY-R7-XL02 | Django `include("blog.urls")`, `include(("api.urls", "api"))`, `include(["blog.urls"])` | fixed: emit file-level `import-path` (`blog/urls.py`, `api/urls.py`); a bare non-module name (`include("plainname")`) is refused; `include()` still not a route |
| PY-R7-XL03 | JS `spawn("python3", ["-m", "pkg.mod"])` / `spawn("python", ["-m", "pkg"])` | fixed: module invocation resolves to `pkg/mod.py` with `targetLanguage: "python"` (same rule as Python `-m`), in addition to the plain script token |
| PY-R7-XL04 | `ctypes.cdll.LoadLibrary("libfoo.so")`, `ctypes.windll.LoadLibrary("kernel32.dll")`, `ctypes.cdll.LoadLibrary(ctypes.util.find_library('c'))` | fixed: dotted-LoadLibrary constructors create the library variable; the inner literal / `find_library` string is the library witness; bound symbols emit `ffi` binds |

Ruled / documented (no fact, with evidence):

| shape | decision | evidence |
|---|---|---|
| **Cython `.pyx` / `.pxd`** | **no bridge extractor; remains unrouted.** `detectLanguageFromPath("a.pyx")` returns `null` and `ASTEngine.parseTree` throws `Unsupported file type` (same for `.pxd`); the indexer admits files only through `hasValidExtension` → `detectLanguageFromPath`, so no tree, no `brain_file` row, no `brain_symbol` row exists, and `pairStoredBridgeFacts`' stale sweep deletes any fact for a source file absent from `brain_file` (probed: planted `.pyx` fact removed on pairing). A lexer/text scan would be a new text-based evidence class for a format whose tree-sitter parse is 2% clean (59/60 sampled `.pyx` carry ERROR nodes with the Python grammar), and the contract's shipped extractors are AST-node facts only (`regex-fallback` is admitted in the vocabulary for legacy/opaque formats but "the shipped extractors emit AST-node facts only"). **Decision: document, do not emit.** The cython corpus already has 1,715 Python import-path + 2 subprocess + 108 exported C/C++ ffi facts; `.pyx`-side FFI is a declared coverage gap (cluster coverage names cython's Python-side facts, not `.pyx`). | probes: `detectLanguageFromPath`, `parseTree`, `pairStoredBridgeFacts` stale-sweep probe |
| `ctypes.CDLL(lib_path)` / `CDLL(None)` with a variable/NULL library | no fact — no static library name (the binding target is unknown; a name-only FFI would be a guess) | ansible `rpm_key.py:125`, `_crypt.py:83`, `passwd`-style `CDLL(None)` |
| `ctypes` library set by a module constant or `config.name` | no fact (not a literal) | ansible `_crypt.py` `_CRYPT_LIBS` |
| `__all__` re-exports | not a separate fact: `__all__` names symbols, not files; the re-export imports already emit `import-path` (`from .core import Widget` → `./core.py`, `from .util import *` → `./util.py`). Gated in R5/R6. | probe: `__all__ = [...]` + imports → 2 import-path facts |
| FastAPI `Depends(get_user)` | already covered: the route decorator emits `http-contract` defines; `Depends` is a parameter marker, not a route or a contract; the dependency function is an ordinary call resolved by the analyzer, not a bridge | R6 probe `depends_fastapi.py` → `GET /me` |
| WebSocket / gRPC streaming | `WebSocketRoute("/ws", ws)` already emits `WS /ws` (R6 gate); proto `stream Msg` still emits the rpc route `POST /<pkg>.<Service>/<Rpc>` and the gRPC Python stub request pairs with it (`grpcKeyMatches` does not care about streaming); no separate streaming fact is needed | R7 probe: `rpc Chat(stream Msg) returns (stream Msg)` → `POST /chat.v1.ChatService/Chat` + `ChatService.Chat` |
| protobuf `_pb2_grpc` services | generated-code fact via the filename convention (`x_pb2_grpc.py` → `gen:x/user.proto`) already exists; the client side is the `*Stub(channel)` request fact (R6); no per-service defines fact is emitted (the proto `service`/`rpc` defines already exist) | probe: `x/user_pb2_grpc.py` → `generated-code gen:x/user.proto` |
| `shutil.which` | path probe, not a spawn — no fact | static reasoning |

## 3. Links by language pair

Store-level `brain_bridge_link`: **0 on all four corpora** (same as R4–R6; none has a
cross-family contract-key counterpart; `knownFiles` + same-family invariant keep imports
out). Contract fixture stack (`validation/cross-language-fixtures/bridge-contract`, 29
files): **45 facts, 27 links** (9 Python) — unchanged from R6.

## 4. Sample truth verification

| fact/link | source check |
|---|---|
| requests import-path 284 | `src/requests/__init__.py` `from . import utils` → `./utils.py`; `from .compat import ...` → `./compat.py` |
| ansible ffi 5 | `selinux.py` `_selinux_lib = CDLL('libselinux.so.1', use_errno=True)` + `_selinux_lib.<sym>(...)` calls; lines 40–47, 78–106 |
| ansible ffi R7 additions | `user.py:553` `_LIBC = ctypes.cdll.LoadLibrary(t.cast(str, ctypes.util.find_library('c')))` → `getspnam` at :571; `display.py:70` `_LIBC = ctypes.cdll.LoadLibrary(ctypes.util.find_library('c'))` → `wcwidth` :145, `wcswidth` :124 |
| cython subprocess 2 | `runtests.py:2899`/`:2906` `sys.executable, 'cython.py'` / `'cythonize.py'` |
| fixture Python links (9) | unchanged from R6 §4 (route `api/app.py:5`, fetch `web/api.ts:4`, ffi `binder.py:7`/`native.c:1`, spawn `runner.py:8`, generated banner `service_pb2.py:2`, import `scripts/runner.ts`) |

No false Python fact found.

## 5. Gates at this head

| gate | result |
|---|---|
| `script/xl/verify-bridge-contract.mts` | **72/72** (was 67) |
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

## 6. Clean-host bridge phase timings (item 4)

| corpus | cross-language evidence | pairing pass (3 runs, warm) | total index |
|---|---:|---:|---:|
| requests | 0.20 s | 4–15 ms (facts 284) | 48 s |
| cython | 6 s | 28–114 ms (facts 1,848) | 318 s |
| sqlalchemy | 8 s | 118–323 ms (facts 5,947) | 1,836 s |
| ansible | 17 s | ~150–500 ms (facts 8,118, R6 measure) | 700 s |

Pairing is linear in fact count; no Python bridge pass is O(N²) after the R5
`pythonHttpClientVars` hoist. Dominant index cost is parse (analyzer worker pool) and the
`[1/10]` cross-file resolution — not bridge scope.

## Method notes

- Stores and logs under `.tmp-r7/s/` (gitignored) because `/tmp` was wiped between waves;
  all four corpora were re-indexed at this head on a quiet host.
- Pairing timings measured stand-alone with `pairStoredBridgeFacts` on those stores.
