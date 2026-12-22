# bb_ask — done-criteria evidence (ask4 lane, 2026-12-09)

Checkpointed proof for §0.2's five criteria. Every claim here has a command and an exit code.

---

## Criterion 2 — the mode × option matrix (bb_ask declares `query` + `limit` only)

`src/mcp/tools/bb_ask/descriptor.ts` properties are **`query` and `limit`**; there is no `offset` or
other option in the schema, so the meaningful matrix is those two plus the refusal cases.

### `limit` honoured — the page changes with it

| call | `[bounds: returned=` |
|---|---|
| `{"query":"where is payment verified","limit":1}` | **1** |
| `{"query":"where is payment verified","limit":5}` | **5** |
| `{"query":"where is payment verified","limit":100}` | **25** (candidate set is 25 — `totalMatches=25`, so 100 is a bound the data already satisfies, not a truncation) |

### `limit` refusals — named, never clamped

| call | exit | message |
|---|---|---|
| `limit:0` | 1 | `bb_ask: limit must be a whole number between 1 and 100 — 0 would return no matches (it is refused, not silently answered)…` |
| `limit:101` | 1 | same refusal |
| `limit:2.5` | 1 | `bb_ask: limit must be a whole number (got 2.5)` |
| `limit:-1` | 1 | `bb_ask: limit must be non-negative` |

### `query` refusals

| call | message |
|---|---|
| missing `query` | `bb_ask: missing required option: query` |
| `""` | `bb_ask requires a non-empty query` |
| `"   "` | `bb_ask requires a non-empty query` |
| wordless `"!!!"` / `"..."` / `"🔥🔥"` | **declared absence** (ASK-010, fixed this session) — `confidence=0`, `route=none`, `totalMatches=0` |

---

## Criterion 3 — the real MCP stdio door

```bash
cd <corpus-root>/mcp/backbencher-brain
export BB_DATA_DIR=<corpus-root>/mcp/backbencher-brain/validation/tools/bb_ask/bbdata
bun run script/verify-mcp.ts
```

**exit 0 → `MCP VERIFY: ALL PASS`**, including:

```
ok: MCP initialize handshake
ok: tools/list advertises exactly the registered public tools
ok: bb_ask returns an answer
```

One success (`bb_ask returns an answer`) and refusals at the MCP boundary
(`bb_search rejects empty query at MCP boundary`) are both exercised by that script.

> Note: `BB_DATA_DIR` must be **writable**. `~/.bb` is read-only on this machine, and a gate pointed
> at it dies with `ENOENT`/`EROFS` — that is the SYS-007 environment class, not a tool failure. Three
> gates read RED for exactly this reason before being re-run with the workspace `bbdata` dir, where
> all three are green.

---

## Criterion 4 — gates RED on a planted mutant before GREEN

**Honest status: partly discharged.** Green re-runs are recorded for the gates affected by ASK-010:

| gate | run | result |
|---|---|---|
| `verify-ask-contract` | writable `BB_DATA_DIR` | **A1: VERIFIED (27/27 passed, 15 negatives)**, exit 0 |
| `verify-ask-honesty` | writable `BB_DATA_DIR` | **A7: VERIFIED (32/32 passed, 12 negatives)**, exit 0 |
| `verify-ask-provenance` | writable `BB_DATA_DIR` | **A2: VERIFIED (30/30 passed, 5 negatives)**, exit 0 |
| `verify-ask-discrimination-declared` | — | exit 0 |

Earlier REDs for the first three were the read-only `~/.bb` path, **not** planted mutants — I am
recording them as environment flakes, not as the red-before-green proof. **A true planted-mutant RED
for the ASK-010 guard has not yet been captured**; the guard is a pure addition and the mutant would
be "delete the `hasLetterOrDigit` early return", which I have not run. That obligation remains open
and is the next step for this lane.

---

## Criterion 5 — independent sweep: multi-language

### SampleApp (Dart / TS / TSX / JS / Python) — the language of the delivered answer

All 19 expected files are `.dart`, so the language mix of the returned slots is a direct read on
whether the tool surfaces application source.

| config | slots returned | `.dart` | other |
|---|---:|---:|---|
| **A** baseline | 42 | **5 (11.9%)** | `.md` 21, `.js` 5, `.yml` 4, `.sql` 3, `.json` 2, `.mjs` 1, `.py` 1 |
| **D** filter+ordering | 48 | **44 (91.7%)** | `.js` 2, `.tsx` 1, `.ts` 1 |

The baseline hands a Dart-code question a page that is 88% not Dart. Config D hands it a page that is
92% Dart. That is the per-language version of the same finding as the top-3 rate.

### bettercap (Go) — measured, **not comparable**

`<corpus-root>/bettercap` is a separate project whose embedding coverage is **15%**
(8,343 / 55,829 symbols; library-wide 20%). Its route correctly declares:

```
method=vector … embeddingCoverage=15% (8343/55829 symbols embedded in this model space),
libraryCoverage=20% …, scanned=8343/20000
```

Answers are Go files (`session/session_json.go`, `packets/dot11.go`) and the ranking is declared
non-discriminative. **No hit-rate is reported for Go**: 15% coverage is a different corpus state and
quoting a rate beside SampleApp's 100% would compare two different things (SYS-014). The useful fact
is that the route *works and declares its reach* on a Go project.

---

## Criterion 1 / the headline — row status

| row | status |
|---|---|
| ASK-010 wordless query | **VERIFIED** (commit `a0437fe13`, ledger `99b13a1af`) |
| ASK-013 quality collapse | **measured** — full 19-question card, 2/19 top-3; fix unshipped |
| ASK-015 scan window is an alphabetical slice | **filed, measured** (commit `f1628b95f`) |
| ASK-016 filter+ordering | **measured, awaiting owner approval** (commits `e9b9b6b9a`, `104a61452`) |
