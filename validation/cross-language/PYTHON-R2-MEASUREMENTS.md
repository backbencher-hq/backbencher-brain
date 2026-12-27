# Python cross-language mechanisms — round-2 measurements (2026-12-27)

Worktree `python-review-2026-12-26`; measured through the real `src/cli/index.ts`
entry point against fresh stores. Counts are rows with `is_cross_language = 1` and
the named `bridge_mechanism`, read from `brain_relationship`.

## Mechanisms

| mechanism | probe | measured | limit / risk |
|---|---|---|---|
| `generated-code` | `.tmp-r2b` probe: `schema_pb2.py` <- `schema.proto`; real corpus `pb-grpc` | probe 1; pb-grpc 5 (python→protobuf 4, csharp→protobuf 1) | filename convention (`*_pb2*.py`, `*.pb.go`, `*.pb.cs`, `*Grpc.cs`, `*.g.*`) or generator banner; a plain-named generated file is refused (no guess) |
| `subprocess` | probe: `spawn("python3", ["./tool.py"])` (TS→py); `subprocess.run([sys.executable,"-m","web.app"])` | 1 (TS→py); `-m` module resolution fires only for a dotted module name that resolves to a project `.py`/`__init__.py` | same-family spawns (py→py) are not bridge rows (invariant); bare `python script.py` without path literal in the same family is not marked |
| `ffi` | probe `.tmp-xlprobe`: `lib = ctypes.CDLL(...); add_numbers = lib.add_numbers` + `int add_numbers` in `native.c` | 1 row `binder.py add_numbers -> native.c add_numbers` | only static bindings; native name must be declared in EXACTLY one native file (ambiguous names refused); cffi `dlopen`/`FFI()` and `ctypes.CDLL`; ctypes-in-comment is not proof because the file text is followed |
| `http-contract` | probe: Flask route + `requests.get` from Python, TS, C# | probe 3 (`client.ts -> server.cs`, `client.ts -> flask_app.py`, `client.py -> server.cs`) | same-family pair refused; route must share normalized path with a client literal |
| `import-path` | `pb-grpc`: python file importing a `*_pb2` module that is generated from a `.proto` in the project | 5 (`server.py -> hash_name.proto` via the generated module's chain) | only a stated import that reaches a different language family; direct `import pkg.util` binds to the module symbol |

## `P02_BRIDGE_PAIRS` and Python

`P02_BRIDGE_PAIRS` no longer decides cross-language admission: `applyP02BindingGates`
admits a cross-language row only when it carries a stored `bridge_mechanism`
(the pair list is retained for readers of the historical rule). Python is therefore
not admitted by pair list, and none of its neighbours is a *name-resolvable* pair:
`.pyi` maps to language `python` (same family — not a bridge); `.pyx`/`.pxd` (Cython)
are deliberately unrouted by `language-detection.ts` (not mapped to Python, so no
pair exists to declare); a `.py` ↔ `.py` edge is same-family. The one Python
language family that could have been declared — the generated `*_pb2.py` ↔ `.proto`
— is admitted through `generated-code` evidence, not by pair name.

## Store-side (requests corpus, 74 files)

| measure | before r2 fixes | after r2 fixes |
|---|---:|---:|
| resolved Python rows | 3,902 | 3,929 |
| unresolved Python `imports` | 343 | 316 |
| `refused-r1-bare-leaf-unscoped` | 28 | 1 |
| `withdrawn-python-receiver-root` on valid imports | several | 0 |

- r1 reachability now accepts a Python `src/`-layout dotted module path when exactly
  ONE project file matches its tail (`.py` / `__init__.py`); two same-named packages
  stay refused.
- the receiver-root refusal scans only `calls`/`uses`/`references`/`instantiates`
  (its `metadata.qualified` is a receiver chain there; on `imports` it is a module
  path).
- remaining unresolved Python imports: 316 (134 external/stdlib, 182 internal — a
  tail dominated by relative `.compat` exports the analyzer declares as aliases and
  by stdlib typing names the analyzer labels external).

## Performance

`deriveBridgeEdges` on the 74-file requests store: 87–97 ms across 3 runs
(offline, better-sqlite3, `npx tsx`), no O(N²) in the Python arms; the ctypes/cffi
arm reads only candidate Python files (those importing `ctypes`/`cffi` or whose
symbols mention the markers), not every `.py` file.
