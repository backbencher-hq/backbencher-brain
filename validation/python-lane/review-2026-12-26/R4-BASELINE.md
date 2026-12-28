# Python round-4 baseline (2026-12-28, main 31f76505f)

Corpus: pallets/requests (74 files, 8 languages), indexed with isolated HOME.
Method: ./bin/bb index <repo> --force --no-setup (dist built from this tree).

## Python resolutions (requests)
| type | edges | resolved | resolved% |
|---|---:|---:|---:|
| calls | 2070 | 1125 | 54.3 |
| uses | 1487 | 1066 | 71.7 |
| contains | 1026 | 1026 | 100.0 |
| imports | 591 | 255 | 43.1 |
| references | 565 | 265 | 46.9 |
| decorates | 142 | 5 | 3.5 |
| overrides | 64 | 64 | 100.0 |
| extends | 63 | 43 | 68.3 |
| instantiates | 35 | 35 | 100.0 |
| exports | 25 | 25 | 100.0 |
| implements | 3 | 0 | 0.0 |

## Cross-language (requests)
- facts: http-contract requests 2; import-path imports 279; message-contract requests 2
- links: 0 (all same-family python→python)

## Gates (main 31f76505f baseline)
- verify-bridge-contract 33/33, verify-bridge-broker 36/36, verify-bridge-langs 54/54

## Cython corpus baseline (475 py files + C 72/C++ 29)
| type | edges | resolved |
|---|---:|---:|
| uses | 35598 | 30677 |
| calls | 34667 | 25059 |
| contains | 17287 | 17287 |
| references | 3637 | 3004 |
| overrides | 3214 | 3214 |
| decorates | 2669 | 2406 |
| imports | 2535 | 1195 |
| extends | 1830 | 1593 |
| instantiates | 1667 | 1667 |
| implements | 16 | 1 |
| exports | 6 | 6 |
Bridge facts: ffi 541 (Cython/ctypes externs — plausible), import-path 1752, message-contract 16 (FALSE POSITIVES: Cython Scanner `self.produce('commentline', text)` read as Kafka), subprocess 2. Links 0.

## After PY-R4-01/02 (false-positive fixes), requests re-index
Bridge facts: import-path 279 only (was import-path 279 + http-contract 2 + message-contract 2).
The 2 http-contract facts were `requests.get(httpbin(...))` / f-string URL calls (dynamic); the 2
message-contract were `sock.send(b'HTTP/1.1 200 OK')` bytes literals. All four were false positives
and are gone; the true `requests.get("/api/users")`-style static literal facts are unchanged in fixtures.

## Unresolved by reason (baseline)
requests: member-read 397, imports(no module meta) 335, dispatch-on-receiver 306, external-member-call 273,
name-bound-in-local-scope 189, annotation-type 176, bare-name-callee 143, decorates 137.
cython: member-read 4864, dispatch-on-parameter 3639, external-member-call 1658, dispatch-on-receiver 1550,
bare-name-callee 1354, name-bound-in-local-scope 1344, imports 1323, annotation-type 327.

## After PY-R4-01 import-bound resolution (requests re-index)
- calls 1125 → 1138 resolved (+13), uses 1066 (unchanged), references 265 → 267 (+2).
- New rows carry bindingBasis `import-alias` / `import-binding`; spot-checked against source:
  `_is_prepared` → `._types.is_prepared` (adapters.py:77 import line confirms),
  `RequestsSSLError` → `exceptions.SSLError`, `RequestsJSONDecodeError` → `exceptions.JSONDecodeError`,
  `info` → `requests/help.py:info`. All match the file's own import statement.
