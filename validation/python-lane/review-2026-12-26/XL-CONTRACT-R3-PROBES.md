# Bridge contract — round-3 probe evidence (2026-12-27)

Independent measurements taken on a freshly rebuilt worktree `dist` (main `7fec98b87`).
Corpus: `.tmp-xlprobe` (schema.proto, schema_pb2.py, tool.py, runner.ts, flask_app.py,
client.ts, native.c, binder.py, client.py, server.cs), indexed through `./bin/bb index`.

## 1. What the NEW plane (`brain_bridge_fact` / `brain_bridge_link`) holds

Fact rows (6 total):

```
http-contract|requests|declared|GET /api/users|fetch_users|/api/users|python
http-contract|requests|declared|GET /api/users|load_users|/api/users|typescript
http-contract|defines|declared|GET /api/users|/api/users|list_users|python
http-contract|defines|declared|GET /api/items/{}|/api/items/{}|get_item|python
ffi|binds|declared|add_numbers|add_numbers|add_numbers|c
subprocess|spawns|declared||runTool|./tool.py|typescript
```

Link rows (2 total): `subprocess|subprocess:runTool->./tool.py|typescript|python`,
`http-contract|GET /api/users|python|typescript`.

Python facts present: http-contract defines/requests ONLY.
**Absent for Python**: ffi (ctypes `binder.py`), subprocess (`python3 ./tool.py`, `python -m`),
generated-code (`schema_pb2.py` — `extractBridgeFacts` on that file returns 0 facts; the file
has no generated-code arm at all).

## 2. Old synthetic plane still live at the same time

`brain_relationship` rows with `is_cross_language = 1` on the same store:
`ffi 1, generated-code 1, http-contract 3, subprocess 1`.

So the same hand-off exists twice: an old synthetic `uses` row AND a new bridge link/fact.

## 3. Candidate non-pairing rule

`pairBridgeFacts` with two `certainty: "candidate"` http-contract facts on the same contract key
returns 1 pairing (link). `bridgeFactRefusal` returns null for both. The contract doc says a
candidate fact "must not pair".

## 4. Route key normalisation (working)

`normalizeBridgeRoutePath("/api/users/<int:uid>") -> "/api/users/{}"`,
`routeKeyMatches("GET /api/users/{}", "GET /api/users/5") -> true`.

## 5. Python relative import fact

`from .util import helper` produces an `import-path` fact with `to.name = "/util.py"` (built
by `txt.replace(/\./g, "/") + ".py"`), not a project-relative path; absolute dotted imports
emit no fact.
