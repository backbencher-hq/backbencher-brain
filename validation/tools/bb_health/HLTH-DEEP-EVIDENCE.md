# `bb_health` — deep-review evidence (HLTH lane, 2026-12-09)

The ten ledger rows are bookkeeping. This file is the other question: **is the
tool good enough that an agent can decide from it whether to trust the index?**

Every claim below is a command with output in `evidence/`. Corpus identities:
- `bettercap` — 1,988 files / 81,634 symbols / 129,115 relationships, Go, read-only.
- Fixtures — temp dirs under `BB_DATA_DIR=validation/tools/bb_health/work/*data`,
  never `~/.bb`.

---

## 1 · The `healthy` fixture matrix — `evidence/hlth-fixture-matrix.json`

Eight states a real store reaches. For each: the answer, the verdict behind it,
the CLI consequence, and whether the **documented rule justifies it**.

| state | `healthStatus` | `healthy` | verdict | exit 1 | error warnings | rule justifies? |
|---|---|---|---|---|---|---|
| empty / unindexed | `unhealthy` | `false` | — | yes | `EMPTY_INDEX` | yes — "no data" is not "no problems" |
| complete, **default call** | `undetermined` | `null` | — | no | — | yes — no battery ran, so no verdict exists |
| complete, `integrity:true` | `unhealthy` | `false` | `broken` | yes | — | yes — the fixture has no vectors |
| deliberate skip (explained) | `undetermined` | `null` | — | no | — | yes — an explained skip is NOT a lost write |
| unexplained shortfall | `unhealthy` | `false` | — | yes | `INCOMPLETE_INDEX` | yes — error severity |
| 75% of files deleted | `unhealthy` | `false` | — | yes | `STALE_FILES` | yes — **HLTH-002's fix** |
| empty FTS index (`integrity`) | `unhealthy` | `false` | `broken` | yes | — | yes — proven void, no warning needed |
| empty taint table (`integrity`) | `unhealthy` | `false` | `broken` | yes | — | yes — producer ran, wrote nothing usable |

**All eight agree.** No boolean/prose disagreement anywhere. The two rows that
matter most are the ones a shipped version got wrong: a default call is
`undetermined` (not a claimed pass — HLTH-001), and a mostly-gone corpus is
`unhealthy` (not a warning — HLTH-002).

## 2 · Every count against a direct census — `evidence/hlth-db-crosscheck.json`

12 checks on the Go corpus, **0 disparities**:

```
counts.files                     1988     1988
counts.symbols                   81634    81634
counts.relationships             129115   129115
counts.imports                   2060     2060
counts.syntaxErrors              8        8
counts.recordedParseFailures     24       24
embeddings.total                 0        0
freshness.checked                1988     1988
indexStatus.indexedFiles         1988     1988
indexStatus.totalFilesDiscovered 1989     1989
counts.syntaxErrorFiles.length   8        8
syntax+declared+unexplained = recorded   24 = 24
```

The last line is the population identity `counts.syntaxErrors +
declaredDialectParseWarnings + unexplainedParseFailures === recordedParseFailures`,
which must hold on every read.

## 3 · Every parameter, effect or named refusal — `evidence/hlth-param-matrix.json`

19 cases through the real handler. Each opt-in was proven to have its documented
effect: `verbose` (per-language + searchability + capped syntax list), `history`
+ `limit` (JSON with `health`/`history`/`healthy`/`healthStatus`), `freshness`
(`complete` → exact census, no interval), `sampleSize` (rate + interval, not a
point estimate), `integrity` (resolves `undetermined` into a real verdict),
`includeAnalysisRuns`, `paths` (scoped block, project counts unchanged),
`checkUnindexed` (measured unindexed line).

Each refusal is **named**, not silently ignored: `limit` without `history`,
`wait` without `refresh`, `sampleSize` with `complete`, `sampleSize:0`, and — the
five that used to be validator-only — every `paths` rule.

**This matrix found HLTH-010**, which no gate had: five documented `paths` rules
were enforced only at the MCP validator, so a direct caller bypassed them.

## 4 · A read never mutates — `evidence/hlth-mutability.json`

All 12 read-only call shapes, SHA-256 over db + `-wal` + `-shm` + `-journal`
before and after:

```
durableMutation : false
cleanCalls      : 11 / 12
shmOnlyCalls    : [{}]      <- first call only
```

`db` and `db-wal` are **byte-identical** after every call. The single `-shm`
change is SQLite's shared-memory index — rebuilt from the WAL on next open, holds
no content. Asserting on `-shm` would flag a filesystem artefact as a data change,
so the two are reported separately rather than collapsed into one boolean.

## 5 · Multi-language syntax attribution — `evidence/hlth-multilang.json`

A fixture with one valid and one broken file in **Rust, Ruby, Java, C and C++**:

```
in: 5 broken across 5 languages      out: 5 reported, attributed 1 each
totalAgrees: true                    attributionAgrees: true
```

The report's per-language counts equal the DB's `GROUP BY language` census
exactly, no valid file is counted, and the total equals the population. Real
corpora corroborate it: bettercap (Go) 8 syntax errors against 8 in the DB, and
this repo 121.

## 5b · AT SCALE — SampleApp, 262,907 symbols — `evidence/hlth-crosscheck-sampleapp.json`

The Go corpus proves the arithmetic; the big one proves it at scale, and the
**251 unparseable files** are exactly where a count could drift.

```
files                 5711    5711        imports        25397   25397
symbols               262907  262907      syntaxErrors   251     251
relationships         980883  980883      recordedParse  251     251
embeddings            59910   59910       indexedFiles   5711    5711
freshness.checked     5711    5711        discovered     5712    5712
syntaxErrorFiles.len  251     251    pop identity 251 = 251
```

**12 checks, 0 disparities.** Syntax attribution also agrees at scale, across 8
languages: `sql 233, cpp 6, tsx 6, c 2, css 1, html 1, kotlin 1, objective-c 1`.

**A performance regression was found here, and it was mine.** My first HLTH-011
fix left a per-symbol correlated `EXISTS` ungated on the default path, and a
default call on this corpus went from **376 ms to not completing inside 240 s**.
Fixtures are too small to see a per-symbol probe — the big corpus is the only
place that class of defect is visible. The call is now verbose-gated (376 ms
default, 2,721 ms verbose), and `HLTH-011b` in `verify-health-deep` asserts the
gating structurally so it cannot come back.

## 6 · The real MCP stdio door

```
BB_DATA_DIR=… bun run script/verify-mcp.ts
  ok: MCP initialize handshake
  ok: tools/list advertises exactly the registered public tools
  ok: bb_search returns the symbol
  ok: bb_health returns counts
  …
MCP VERIFY: ALL PASS
exit: 0
```
Log: `evidence/hlth-mcp-stdio.txt`.

## 6b · Both CLI doors, all three states — `work/hlth009-both-doors.sh`

The lesson HLTH-009 taught: a fix verified at the door it changed is not verified.
`bb health` and `bb tool bb_health` on the SAME store, in all three states:

```
state                              bb health   bb tool   agree
undetermined (default)             exit=0      exit=0    yes
unhealthy (--integrity)            exit=1      exit=1    yes
unhealthy (cheap path, shortfall)  exit=1      exit=1    yes
BOTH DOORS AGREE IN ALL STATES: PASS
```

Spawned `bb mcp`, handshake, `tools/list`, `tools/call` — the same path an agent
takes, not a direct provider call.

## 7 · Does the default report answer the one question?

The default call is one screen and leads with the decision:

```
health: UNDETERMINED — the integrity battery did not run … ABSENCE of a verdict, not a pass
files=1988 symbols=81634 relationships=129115 imports=2060 syntaxErrors=8
freshness: … (1988/1988 checked, complete)
index: … status=… errors=…
this call: total=…ms
```

Improvements made in this lane, each because the old answer was misleading rather
than merely terse: `health:` is now the first content line, in all three states;
the freshness sample prints a rate with a Wilson interval instead of a point
estimate; `SYNTAX_ERRORS` and `INDEXING_ERRORS` name their causes and are bounded;
and the exit code follows the same predicate the answer does.

---

## 8 · Gate sweep (final)

| gate | result |
|---|---|
| `script/verify-health.ts` | exit 0 — `HEALTH VERIFICATION: PASS` |
| `script/m13/verify-health-mutability.ts` | exit 0 — `H1: VERIFIED (12/12, 2 negatives)` |
| `script/m13/verify-health-verbose.ts` | exit 0 — `H2: VERIFIED (14/14, 2 negatives)` |
| `script/m13/verify-health-integrity.ts` | exit 0 — `H3: VERIFIED (19/19, 2 negatives)` |
| `script/m13/verify-health-refresh.ts` | exit 0 — `H4: VERIFIED (12/12, 5 negatives)` |
| `script/m13/verify-health-e2e-corpus.ts` | exit 0 — `H5: VERIFIED (26/26, 1 negative)` |
| `script/m13/verify-health-docs.ts` | exit 0 — `H6: VERIFIED (27/27, 2 negatives)` |
| `script/m64/verify-wire.ts` (authorised) | exit 0 — `H64e: VERIFIED (44/44, 7 negatives)` |
| `script/m64/verify-coverage-and-partial.ts` (authorised) | exit 0 — `H64b: VERIFIED (73/73, 9 negatives)` |
| `script/m64/verify-health-deep.ts` | exit 1 — `H64: KNOWN-GAP (118/120, 16 negatives)` |

**`verify-health-deep` is now FULLY GREEN at 130/130** (was 118/120) — the two
residuals were HLTH-011's own class: block 8 asserted on vectors while supplying
no embedding provider, so `embedded kinds:` could never appear. Fixed with the
local deterministic stub provider ASK-008 established.

One gate outside this lane's list is red: **`script/m64/verify-actionability.ts`,
exit 1, 2 FAILs** — `the remediation's first sentence is the instruction` and
`a description containing a decimal renders in full`. Both are in
`firstSentence`/remediation rendering, which **this lane never touched**, and both
were measured failing **with and without** this lane's changes applied (same 2
FAILs either way). They are pre-existing and belong to whoever owns the
integrity-remediation rendering. Recorded here so the next reader does not have
to re-derive it.

### Superseded note (kept for the record)

The `verify-health-deep` residuals *were* pre-existing and not this lane's:
`verbose names which kinds were embedded` and `with every kind embedded, no
unembedded-kinds line is invented`. Both were measured failing on pristine HEAD
before any change here (`H64: KNOWN-GAP (65/67)`), so they are an existing
embedding-kind-reporting defect, not a regression from this work. **File as a
separate row by whichever lane owns the verbose embedding surface** — the two
checks are red on a store where every symbol kind HAS been embedded, so the
`unembedded kinds:` line is being invented rather than observed.

Every one of the 118 passing checks covers `HLTH-001` … `HLTH-010`; none of them
is one of the two residuals.
