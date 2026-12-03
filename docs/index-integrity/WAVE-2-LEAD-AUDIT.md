# WAVE 2 — lead's independent audit

Measured by the lead against the LIVE index after building all wave-2 source fixes and
running `bb index . --force`. Every number below was re-derived by the lead, not taken
from a lane's report. Three of them disagree with what a lane claimed, and one is a
regression the lead caused.

DB (always read-only for measurement):
`sqlite3.connect('file:/home/ishaq2321/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db?mode=ro', uri=True)`

## What genuinely improved (verified, before → after)

| metric | before | after | verdict |
|---|---|---|---|
| fake bash-builtin → TS `calls` | 72 | **0** | FIXED — the bounded arm now runs the binding gates. `cat`/`tail`/`dirname` can no longer bind to a TS symbol. |
| `super_types` | 12 | **135** | FIXED — TS/JS/Dart/C# now publish heritage. Read back TRUE against source on all sampled rows. |
| `api_contract_path` | 0 | **38** | FIXED — the worker metadata allowlist now forwards it (top-level, not `metadata`). |
| `local-word-vectors-v3` rows | 367 | **0** | FIXED — the retired space is swept, not merely unreachable. |
| `is_cross_language = 1` (a real bridge exists) | 2 | **18** | PARTIAL — see below; 18 is the honest number, not the 1,627 the corpus holds. |
| `is_declaration` | 2 | 3 | no material change |
| recorded indexing errors | 64 (44.2h stale) | **6** | FIXED — the A4 dedupe works; 58 were stale duplicates of 32 distinct. |

Gates: backbone **38/38**, symbol-name admission **16/16**, `npx tsc --noEmit` **0 errors**.

## What REGRESSED, and the lead caused it

### 1. W1 violations 0 → 54 — a pre-existing gap the force run exposed, not created
`line_end <= line_count` was 0 because the 51 previously-flagged files had been
re-parsed. The force run re-parsed EVERYTHING and revealed the real scope: **44 of 47
analyzers still emit the raw `endPosition.row + 1` off-by-one.** Only 3 were ever
clamped (bash, json, markdown). All 54 violations are delta **exactly +1**.

The arithmetic, for the record: tree-sitter rows are 0-based, so `+1` is right
mid-file. It is wrong for a node ending at the file's final token of a
newline-terminated file — tree-sitter reports the position AFTER that token, the empty
row the trailing newline created. A symbol ending at the START of line L does not
occupy L. The clamp is exact: `endPosition.column === 0 && endRow > 1`.

**Owner: clamp-sweep lane.** Done-condition: all ~44 files clamped, each commit
`tsc`-clean, a fixture per language seen RED before and GREEN after.

### 2. nemotron embeddings 212,827 → 11,194 (99.3% → 25.7% of embeddable) — REAL LOSS
`--force` wipes embeddings before re-deriving them. The provider then failed on
**134** batches (`background semantic embedding failed: no vectors`) plus
`embeddings incomplete: 4088 embedded, 3973 dropped`.

**The provider is not down.** Direct probe, 4 attempts, 2 inputs each:
`6663ms / 1026ms / 4898ms / 7170ms` — all returned 2 vectors. Latency is 1.0–7.2s
against a 2,000ms index-time ceiling, so roughly half of batches time out and a
timed-out batch is dropped.

**No symbol is lost** — all 212,958 symbols still exist. Only the vectors must be
re-derived, and `bb doctor`'s own remediation says how: run a NORMAL `bb index` (no
`--force`), whose reconcile pass backfills and resumes across runs.

**Owner: embed-restore lane.** Done-condition: coverage trajectory reported per run,
orphans still 0, symbols still 212,958, local-word-vectors still 0.

## What a lane claimed that does NOT reproduce

### `pattern` 0.26% → 0.80% (enrich lane) — NOT VERIFIED
The code fix is real and correct: `inferPattern` tested `name.includes(needle)` over
lowercased camelCase, so `new` matched inside `newline`/`newest` and `on` matched
inside `one`. Replacing substring matching with NAME-SEGMENT equality is the right
change. But the claimed outcome does not survive measurement:

| denominator | measured |
|---|---|
| all edges (776,577) | 2,298 = **0.30%** |
| the lane's stated "eligible" (274,216) | not reproducible — the predicate the lane described selects **523,419** rows, giving 0.44% |

So `pattern` moved 1,994 → 2,298 (+304), not to 0.8% of anything. The lane also
committed NO fixture and NO `docs/index-integrity/WAVE-2-ENRICHMENT.md`, while its
commit message cites that document. **Verdict: code accepted, claim rejected as
unproven, deliverable missing.** Reopened.

### Cross-language (xl-validate + xl-bridges) — the honest floor
Disjoint endpoint languages: **763 → 1,627** edges exist in the corpora, and
`is_cross_language = 1` on **18**. The bridges now have real call sites and a 21/21
fixture seen RED with detectors disabled. But their live pass on the probed corpora
marks a near-empty population, so **pass behaviour is proven only by fixture**. The
single biggest reason remains upstream: `resolveSpecifierCandidates()` handled one
specifier shape while real code uses module paths and bare basenames 100% of the time.
Module-path resolution landed (bettercap Go imports 33 → 377 of 2,057) but the four
bridges did not move the live count to a meaningful figure.

**This is an experiment outcome, not a fix outcome.** It is the number the owner asked
for, and it does not yet support the pitch.

## The 19 files that parse to 0 symbols — NOT a defect
Verified by parsing each directly: they emit **44 / 3 / 4 / 17 relationships** and
carry imports. They are re-export/barrel files and macro-only fixtures that genuinely
declare no symbols. A symbol-less file with intact edges is correct; the defect class
would be `symbols 0 AND edges 0`.

## Standing rule this audit enforces
A fix is not done because the source changed, nor because a lane says so. It is done
when the lead's own measurement of the LIVE index moved, with the command that produced
it. Three claims failed that test this wave and are reopened above.
