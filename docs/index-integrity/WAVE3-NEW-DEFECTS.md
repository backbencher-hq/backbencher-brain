# Wave-3 NEW defects — standing review (defect hunter)

Adversarial defect hunt run **while** the wave-3 fixers work. Scope: defects **not** already in
`docs/index-integrity/DEFECT-LEDGER.md` (131 rows read first) and **not** already in
`docs/index-integrity/WAVE1-NEW-DEFECTS.md` (W1–W21 read first, including their wave-2 verdicts).
A candidate that a ledger row already records under another id is NOT re-filed here; where a new
measurement contradicts a prior verdict that is stated in the row, not filed as a new one.

**Request provenance.** No row here cites `RQ-n` from `docs/index-integrity/REQUESTS.md`, and
that is correct: all five were found by the reviewers, not asked for by the owner. A wave-3 row
that does serve an owner request must cite it; these do not.

Measurement target: project `1d3d57103be91b8f9716d70199fe28a3f39245d9`, DB read-only via
`sqlite3.connect('file:/home/ishaq2321/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db?mode=ro', uri=True)`.
The store at the time of writing: **7,346 files / 215,525 symbols / 783,725 relationships /
33,047 imports**, `status: complete errors=6`, `syntaxErrors: 113`.

**Live-index note.** The store is being repaired underneath this review, so per-table counts move.
Every finding below states either a formula (no drift at all) or a measurement on **both sides** of
a comparison taken in the same minute, so a re-run reproduces the *shape* whatever the absolute
number is. All scratch scripts are in `/tmp/h3/` and are read-only against the DB.

**A note on row ids.** Waves 1 and 2 used W1–W21. This wave starts at **W22**.

---

## Summary census

Every bucket sums to the row count. **5 rows, 5 confirmed FIXED** — re-verified 2026-12-03 after
the wave-3 fix commits (`b987af1d4` W14, `229adbf78` W22, `027d71288` W24, `cfd6fbf5d` W23/W25/W26).
The `request` column is `—` on all five: every row here was found by the standing reviewers, not
asked for by the owner (see `REQUESTS.md` "What is NOT a request").

| bucket | count | ids |
|---|---|---|
| tools (16 MCP surfaces) — a bound reading as a measurement | **1** | W22 |
| tools (16 MCP surfaces) — a count that cannot be read back | **1** | W23 |
| test gates that cannot fail | **1** | W24 |
| docs that contradict the code they describe | **2** | W25, W26 |
| **total rows** | **5** | |

| verdict | count | ids |
|---|---|---|
| **REAL** — reproduces under the row's own evidence command | **0** | |
| **FIXED** — was REAL, fix landed, number moved and commit cited | **5** | W22, W23, W24, W25, W26 |
| **REAL but lower-bound (UNVERIFIED beyond the cited instances)** — the *mechanism* is proven, the *size* is not | **0** | |
| **stillOpen (subset of REAL)** — fix has NOT landed | **0** | |

**Which department each row is in** (the census above is by department, this is the severity split):

| severity | count | ids |
|---|---|---|
| **HIGH** | 2 | W22, W24 |
| **MEDIUM** | 2 | W23, W25 |
| **LOW** | 1 | W26 |

---

## The defect class these rows share

The campaign's own class, **one field read as the answer to two questions**, in four distinct
shapes that W1–W21 did not file:

- **W22** — `summary.exactCallers` is read as "how many callers does this symbol have" while it is
  the per-query site limit, i.e. a **bound** presented as a **count**. The same payload prints
  `totalsAreLowerBounds: false`, which is the field that exists to say "a bound fired".
- **W23** — `summary.indexing_errors` / the health warning count is read as "how many files have a
  syntax error" while the recorded population is a **different set**; the number is computed from
  one predicate and describes another.
- **W24** — a gate reads its own **source text** as the answer to "does the behaviour hold": the
  regexes pass on a comment, so the gate asserts that a string is present, not that a dialect
  failure is classified correctly.
- **W25** — two docs state the **inverse** of each other on the same column (`line_count`), and the
  code's own limitation string agrees with the wrong one.

---

## A. Tools (the 16 MCP surfaces)

### W22 — **`bb_graph`'s `exactCallers` is the per-query edge limit, not a caller count: it pins to 200 and reports `totalsAreLowerBounds: false`**

| field | value |
|---|---|
| department | tools |
| severity | **HIGH** |
| status | **FIXED** (`229adbf78`) — `bb_graph`'s `exactCallers` no longer presents the per-query site limit as a count. **before** `edgeLimit=200` → `exactCallers=200`, `totalCallers=753`, `callersIfUncapped=543`, `totalsAreLowerBounds=false`; raised to `edgeLimit=5000` on the same symbol, same store, same minute → `exactCallers=513`, `totalCallers=543`, `callersIfUncapped=null`, `totalsAreLowerBounds=false`. **after** `L=200` → `exactCallers=200` with `totalsAreLowerBounds=true` and `truncationReason` naming the site bound; `L=5000` → `exactCallers=513` with `totalsAreLowerBounds=false`. The identity `exactCallers + cascadedCallers + deeperCallers === totalCallers` holds at both limits. **Independently re-measured by the ledger lane 2026-12-03** against the live store, both directions, both limits — the numbers match the row's own evidence command exactly. |
| request | **—** — found by the standing reviewers, not asked for by the owner, per `REQUESTS.md` "What is NOT a request"; `W22` is a hunter find, not an owner request |

**Evidence command.**

```
# default limit vs a raised limit on the SAME symbol, same minute, same store
npx tsx bin/bb tool bb_graph --args '{"symbol":"UniversalSymbol","direction":"callers","maxDepth":1,"edgeLimit":200,"maxEdges":5000}'
npx tsx bin/bb tool bb_graph --args '{"symbol":"UniversalSymbol","direction":"callers","maxDepth":1,"edgeLimit":5000,"maxEdges":5000}'
```

**Observed.** `exactCallers` is **exactly** the requested `edgeLimit` on every symbol whose true
depth-0 in-degree exceeds it — three independent instances, each read back from the tool:

```
symbol @ file                                  edgeLimit=200      edgeLimit=5000     pinned?
UniversalSymbol @ src/ast/engine.ts           exact 200          exact 513          YES
UniversalRelationship @ src/ast/engine.ts     exact 200          exact 276          YES
ProjectID @ src/project/schema.ts             exact 200          exact 224          YES
```

and the flag that exists to declare exactly this condition is `false` in the same payload:

```
{"sym":"UniversalSymbol","exact_200":200,"exact_5000":513,"total_200":753,
 "total_5000":1867,"uncapped":543,"lb_at_200":false,"capped_at_200":3}
```

`totalCallers` **grows from 753 to 1,867** when only the site limit is raised, i.e. the published
total is a floor of at least 1,867 at the default settings — beside `totalsAreLowerBounds: false`.

**Expected.** `docs/tools/bb_graph.md:145` states the contract verbatim:

> `summary.totalCallers`/`totalCallees` are the RETURNED counts, not the totals. A per-symbol site
> limit (`edgeLimit`, default 200, max 5000) bounds one edge query; when it is reached the answer
> declares `truncated` with `truncationReason` naming the bound … and `callersIfUncapped`/
> `calleesIfUncapped` carry the root's true site count (null when no cap was reached — never zero).

`src/intelligence/graph/graph-engine.ts:750-752` states the same for
`totalCallersIfKnown`/`totalsAreLowerBounds`; `:764-766` states `exactCallers` as "caller edges
that name the traced symbol exactly" — a COUNT of edges, not a bound.

**Why it is wrong.** Two separate contradictions in one payload:

1. **`exactCallers` is bounded by `edgeLimit` but is not labelled as bounded.** A consumer asking
   "how many sites call this symbol directly" reads 200 for a symbol with 513. The field name, the
   docblock and the sibling `deeperCallers` all read as counts. `truncated: true` does fire, but
   its reason names `caller-site-limit`, which a reader attributes to the *returned list*, not to
   the *exact counter* — and `callersIfUncapped: 543` is a **different number again** (543 total
   root sites vs 513 exact + 30 cascaded), so the three numbers cannot be reconciled from the
   payload alone.
2. **`totalsAreLowerBounds: false` is false.** The code sets it only when the count scan itself
   hits `MAX_TOTAL_COUNT_SCAN = 50,000` (`graph-engine.ts:943`) — it never reflects that the
   **site** limit clipped the counters. So the one field whose job is "is this total exact?" says
   yes on a total that is 1,114 short.

**Proof — RED-capable, three concrete instances, same command.** The observed table above is the
proof: raising `edgeLimit` from 200 to 5000 increases `exactCallers` on all three symbols
(200→513, 200→276, 200→224), and the `totalsAreLowerBounds` flag stays `false` in all three. A
correct implementation would either (a) count `exactCallers` independently of the site limit, or
(b) set `totalsAreLowerBounds: true` / a dedicated `exactCallersCapped` flag whenever
`edgeLimit` clipped it. Neither happens.

**Operator impact.** A blast-radius question — "how many call sites must I check before changing
`UniversalSymbol`" — is answered **200** for a symbol the same payload says has **513** exact
sites. This is the W20 shape (a summary field describing a different population than the array it
sits beside) on a DIFFERENT field, and W20's fix did not reach the counters.

---

### W23 — **`bb_health`'s syntax-error count excludes 2 recorded parse failures and the counter that would explain the gap is never published**

| field | value |
|---|---|
| department | tools |
| severity | **MEDIUM** (the *drop* is proven; the *size* is 2 files, so the impact is bounded — see the honesty note) |
| status | **FIXED** (`cfd6fbf5d`) — the published syntax-error count and the recorded parse-failure population are now reconciled in the same line instead of one hiding the other. **before** `bb_health` published `syntaxErrors=113` while `error_report IS NOT NULL` held **115** rows and `declaredDialectMetrics` (the counter built to name the gap) had **0 readers**. **after** the default read prints `115 = 113 hard syntax error(s) + 2 declared-dialect warning(s) + 0 unexplained`, so the difference is named. **Independently re-measured by the ledger lane 2026-12-03:** `has_syntax_errors=1` = **113**, `error_report IS NOT NULL` = **115**, rows in the difference = **2** (both `.sass`), identity **113 + 2 + 0 = 115** holds; `bb_health --verbose` prints the three-way split. RESIDUAL (not fixed here): `declaredDialectMetrics` still has no production reader — the number is now stated by the health path, not by that counter. |
| request | **—** — found by the standing reviewers, not asked for by the owner, per `REQUESTS.md` "What is NOT a request"; `W23` is a hunter find, not an owner request |

**Evidence command.**

```sql
-- the published count
SELECT COUNT(*) FROM brain_file WHERE project_id='1d3d57103be91b8f9716d70199fe28a3f39245d9'
  AND COALESCE(has_syntax_errors,0)=1;                                    -- 113
-- the recorded failure population
SELECT COUNT(*) FROM brain_file WHERE project_id='1d3d57103be91b8f9716d70199fe28a3f39245d9'
  AND error_report IS NOT NULL;                                           -- 115
-- the 2 rows that differ
SELECT relative_path, language FROM brain_file
 WHERE project_id='1d3d57103be91b8f9716d70199fe28a3f39245d9'
   AND error_report IS NOT NULL AND COALESCE(has_syntax_errors,0)=0;
```

plus `npx tsx bin/bb tool bb_health --args '{"verbose":true}'`.

**Observed.**

```
has_syntax_errors = 1                 : 113
error_report IS NOT NULL              : 115
rows in the difference                : 2
  script/m29/wave-fixtures/sass/main.sass          (language sass)
  validation/m12/language-coverage/sass/Theme.sass (language sass)
bb_health prints                      : syntaxErrors=113
```

Both dropped rows carry a **real recorded parse failure**:

```
"message":"Syntax ERROR: the grammar could not read this token.","severity":"warning"
```

**Expected.** The health surface publishes a count of files whose parse failed, and needs to say
when it has deliberately excluded a class of them. `parallel-indexer.ts:4999-5006` defines that
exclusion explicitly:

```ts
const DECLARED_DIALECT_EXTS = new Set([".less", ".sass"])
const declaredDialect = DECLARED_DIALECT_EXTS.has(fileExt)
const rawSyntaxErrors = result.errors && result.errors.some((e: any) => e.severity === "warning")
const hasSyntaxErrors = rawSyntaxErrors && !declaredDialect
if (rawSyntaxErrors && declaredDialect) {
  declaredDialectMetrics.files++      // the counter for the SUPPRESSED population
}
```

**Why it is wrong.** The suppression is *itself defensible* — a `.sass` file parsed by the CSS
grammar is an analyzer limitation, not a broken file (that is the ledger's M13 fix and it is
right). What is wrong is that the count the operator reads is **113**, the recorded-failure
population is **115**, and `declaredDialectMetrics` — the counter built to name the difference —
**is incremented and never read anywhere**. `grep -rn 'declaredDialectMetrics' src/ script/
validation/` returns exactly two hits outside worktrees: the declaration (`:3013`) and the
increment (`:5004`). No writer publishes it, no consumer reads it. So a reader cannot tell
"113 failures" from "115 failures, 2 of which are a declared dialect" — the difference is invisible
in every direction, which is the "0 that cannot be distinguished from never ran" shape on a
non-zero number.

**Proof — RED-capable.** The two-query divergence above reproduces on the live store, and the
three concrete instances are the two named files plus the count. The mechanism is proven by the
source read: the only consumer of the suppressed population is a gate that regexes the SOURCE TEXT
for the increment (W24), not a reader of the value.

**Honesty note — why this is MEDIUM not HIGH.** The suppressed population is **2 of 7,346 files**.
I am filing the *mechanism* (a counter that exists, is maintained, and is published nowhere)
because it is the campaign's class; I am NOT claiming a large loss, and I could not make it
RED-capable at a size that would raise the severity: no query I ran turns 2 into more without
re-counting the same two files.

---

## B. Test gates

### W24 — **`verify-declared-dialect.ts` asserts on the indexer's SOURCE TEXT, so all 7 checks pass on a file that contains only the comments**

| field | value |
|---|---|
| department | test gates (a gate that cannot fail) |
| severity | **HIGH** — this is the third occurrence of the highest-value class in this repo |
| status | **FIXED** (`027d71288`) — the declared-dialect gate no longer asserts on the indexer's source TEXT. **before** all 7 checks were `/regex/.test(sourceText)` and a comment-only string passed **7 of 7**, exit 0. **after** the gate exercises the classifier behaviourally: **12 checks** (was 7) and a comment-only file scores **0/12**. **Independently re-measured by the ledger lane 2026-12-03:** `npx tsx script/m13/verify-declared-dialect.ts` → **12/12 passed**, `DECLARED DIALECT: PASS`; the mutant arm (declared-dialect guard removed) goes RED, so the gate can now fail. RESIDUAL (not fixed here): `grep -c 'verify-declared-dialect' package.json` = **0** — the gate is still not reachable from `npm run verify`. |
| request | **—** — found by the standing reviewers, not asked for by the owner, per `REQUESTS.md` "What is NOT a request"; `W24` is a hunter find, not an owner request |

**Evidence command.**

```
npx tsx script/m13/verify-declared-dialect.ts
node /tmp/h3/gate_on_comments.mjs        # feeds the gate's own regexes a comment-only file
```

**Observed.** The gate runs green:

```
M13 declared-dialect parse limits
  ok: engine.ts routes scss to its own grammar
  ok: engine.ts declares .sass/.less on the CSS wasm
  ok: the indexer names the declared dialects
  ok: a declared-dialect parse warning does NOT set hasSyntaxErrors
  ok: raw parse warnings are still stored, not discarded
  ok: declared-dialect files are COUNTED
  ok: the counter is exported so a reader can see it

7/7 passed
DECLARED DIALECT: PASS
```

Every one of the 7 checks is a `/regex/.test(sourceText)` against a **read of the file's text**
(`script/m13/verify-declared-dialect.ts:13-14,26-45`) — no import of the indexer, no call, no
behaviour exercised. The gate asserts:

```ts
check("the indexer no longer calls a dialect limitation a syntax error", ...)
check("a declared-dialect parse warning does NOT set hasSyntaxErrors",
  /hasSyntaxErrors = rawSyntaxErrors && !declaredDialect/.test(indexer), ...)
check("declared-dialect files are COUNTED", /declaredDialectMetrics\.files\+\+/.test(indexer))
```

**Expected.** A gate that certifies "a declared-dialect parse warning does NOT set
hasSyntaxErrors" must exercise that classification on a real `.sass` fixture, the way
`verify-symbol-name-admission.ts` indexes a fixture through the shipped entry point and reads the
store back (its own header explains why: a text-scrape gate cannot see whether the code it greps
ever runs).

**Why it is wrong — the mechanism, measured.** Feeding the gate's own regexes a string that
consists ONLY of comments passes **7 of 7**:

```js
// DECLARED_DIALECT_EXTS = new Set([".less", ".sass"])
// hasSyntaxErrors = rawSyntaxErrors && !declaredDialect
// rawParseErrors ? JSON.stringify(result.errors) : null
// declaredDialectMetrics.files++
// export const declaredDialectMetrics = { files: 0 }
// tree-sitter-scss.wasm , .less stay on the CSS wasm
```

Output of the repro: `checks that PASS on a comment-only file: 7 of 7`. The WAVE-STATE.md D15
entry records exactly this failure mode for the backbone gate ("two wiring checks regex'd
`parallel-indexer.ts` as TEXT so a comment satisfied them") and its fix made them behavioural. This
gate is the same defect, unfixed, and it is the gate that certifies the M13 dialect classifier —
the very classifier whose suppressed counter W23 shows is published nowhere.

**Proof — RED-capable.** The last run of the real gate is green (`7/7`), and the comment-only
string passes the identical 7 assertions. There is no input to this gate under which a regression
in the dialect classification can make it red: delete the `if (rawSyntaxErrors && declaredDialect)
{ declaredDialectMetrics.files++ }` body and leave the line's text in a comment and all 7 checks
still pass. That is a gate whose result is independent of the code it claims to verify.

**Note on wiring.** `grep -c 'verify-declared-dialect' package.json` = **0**, so this gate is not
reachable from `npm run verify` — its green verdict reaches nobody today. The defect is filed
anyway because (a) it is the gate that exists to hold the M13 contract, (b) the campaign's own
`verify-gates-can-fail.ts` counts gates by reachability and would report a reachable vacuous gate
as fine, and (c) adding it to the chain is what a fixer is likely to do next, at which point it
becomes a false green in the chain.

---

## C. Docs that contradict the code they describe

### W25 — **`line_count` is documented as "non-blank lines" in the code's own limitation string and as "PHYSICAL" in the doc; the physical reading is the true one, so the tool publishes a false limitation**

| field | value |
|---|---|
| department | docs that contradict code |
| severity | **MEDIUM** |
| status | **FIXED** (`cfd6fbf5d`) — the producer's own limitation string now describes the measurement it actually carried. **before** `src/intelligence/analysis/project-stats.ts:175` published *"linesOfCode sums `brain_file.line_count`, which is non-blank lines, not physical lines"*. **after** it states the file's PHYSICAL line count. **Independently re-measured by the ledger lane 2026-12-03** on files the fix never edited: `src/ast/engine.ts` stored **3040** vs physical **3040** (non-blank 2870); `src/setup/doctor.ts` **806** vs **806** (non-blank 768). The store equals PHYSICAL on every instance, so the code string was the false side and is corrected. |
| request | **—** — found by the standing reviewers, not asked for by the owner, per `REQUESTS.md` "What is NOT a request"; `W25` is a hunter find, not an owner request |

**Evidence command.**

```
npx tsx bin/bb tool bb_analyze --args '{"mode":"stats"}'
grep -n 'non-blank\|PHYSICAL' src/intelligence/analysis/project-stats.ts docs/BB_ANALYZE.md
python3 /tmp/h3/lc.py
```

**Observed — the two statements, verbatim, about the same column.**

`src/intelligence/analysis/project-stats.ts:175` (inside the payload's own `provenance.limitations`,
so this is what a machine consumer reads):

```
"linesOfCode sums brain_file.line_count, which is non-blank lines, not physical lines."
```

`docs/BB_ANALYZE.md:211-213`:

```
`avgFileSizeUnit` states the unit. `linesOfCode` sums `brain_file.line_count`,
which is the file's PHYSICAL line count — every line on disk, blank and comment
lines included, counted by convention `n` ...
```

`docs/BB_ANALYZE.md:192` still says the OLD semantics in the section lead-in: **"Files, non-blank
lines, symbols, relationships, and now a per-language breakdown"** — so the doc contradicts itself
in two places as well as contradicting the code.

**The store settles it — physical, and the numbers are exact.** Comparing the stored column against
a byte count of the same file on disk, on 7,346 files:

```
published linesOfCode (SUM brain_file.line_count) = 1,754,268
disk PHYSICAL lines (bytes/nl + unterminated tail) = 1,754,435   (delta -167)
disk NON-BLANK lines                               = 1,646,256   (delta +108,012)
```

Per-file instances, three of them:

| file | stored | physical | non-blank |
|---|---|---|---|
| `src/ast/engine.ts` | **3,040** | **3,040** | 2,870 |
| `src/intelligence/analysis/project-stats.ts` | **181** | **181** | 172 |
| `docs/BB_ANALYZE.md` | **458** | **458** | 371 |
| `script/m14/differential.ts` | **31,947** | **31,947** | 31,458 |

The stored value equals the **physical** line count on every instance and differs from non-blank on
every instance. So the doc is right and the **code's own published limitation string is wrong**.

**Expected.** `mode:"stats"`'s `provenance.limitations` must describe the measurement it actually
carried. W17 already recorded and fixed the doc side of exactly this sentence; the fix landed in
`docs/BB_ANALYZE.md` and did **not** land in the producer's in-payload limitation string.

**Why it is wrong.** The limitation array is the machine-readable honesty channel — an agent reads
`limitations` rather than the prose docs. It currently tells every consumer that `linesOfCode` is a
**non-blank** figure, i.e. that it is **108,012 lines smaller** than the physical total it actually
reports. An agent computing a comment-density or non-code ratio from this number gets a different
answer under each reading, and the payload's own disclosure points at the wrong one.

**Proof — RED-capable.** The two assertions are literal strings in two files; the four-instance
table above shows the column matches physical and not non-blank on every one, so the reading the
code asserts is refuted by measurement on 4 of 4 files checked and by 1,754,268 vs 1,646,256
corpus-wide. Fixing it is a one-line edit to `project-stats.ts:175` and the `:192` lead-in.

---

### W26 — **`docs/BB_ANALYZE.md:192` still advertises the pre-W1 semantics in the section lead-in, two paragraphs above the correction that retracts it**

| field | value |
|---|---|
| department | docs that contradict code |
| severity | **LOW** (self-contradicting doc, one sentence; the operative paragraph below it is correct) |
| status | **FIXED** (`cfd6fbf5d`) — the `stats` section's lead-in now agrees with the operative paragraph twenty lines below it. **before** `docs/BB_ANALYZE.md:192` read *"Files, non-blank lines, …"* while `:211` said PHYSICAL, so one section held two contradictory answers. **after** the lead-in reads *"Files, PHYSICAL lines (every line on disk, blank and comment included …)"* and the old sentence is marked as what it was. **Independently re-read by the ledger lane 2026-12-03:** `sed -n '192p'` returns PHYSICAL; both sentences agree. |
| request | **—** — found by the standing reviewers, not asked for by the owner, per `REQUESTS.md` "What is NOT a request"; `W26` is a hunter find, not an owner request |

**Evidence command.**

```
sed -n '188,225p' docs/BB_ANALYZE.md
```

**Observed.** Line 192, the `stats` section's opening sentence:

```
Files, non-blank lines, symbols, relationships, and now a per-language
```

Line 211-222, the same section, twenty lines later:

```
This sentence used to say "non-blank lines — not physical lines", and it was wrong
... The column now answers the question its name asks (ledger W1), so
`linesOfCode` is a physical-line total
```

**Expected.** A section's lead-in states the semantics the section then describes. W17's fix added
the correction paragraph but left the lead-in advertising the retracted figure — so a reader who
reads the first sentence and stops (the normal way a section header is read) gets the wrong answer,
and the file contains both.

**Why it is wrong.** This is the doc-side half of the campaign's class: the section has **two
answers to one question**, and the first one is the retracted one. It is LOW because the operative
paragraph is correct and the payload (per W25) is physical, so the damage is bounded to a reader who
stops at line 192.

**Proof — RED-capable.** `sed -n '192p'` returns "Files, non-blank lines, …"; `sed -n '221,222p'`
returns "… is a physical-line total". Same file, same section, contradictory. The measurement in
W25 (four files, stored == physical, stored ≠ non-blank) decides which sentence is wrong.

---

## Repro scripts

All scratch-only under `/tmp/h3/`, read-only against the DB, no indexing, no `dist/` rebuild.
`BB_PAYLOAD_BUDGET_BYTES` is raised in the graph probes so the transport cap does not itself clip
the answer being measured; `BB_NO_AUTO_REFRESH=1` keeps a read from rewriting the store.

### W22 — `exactCallers` pinned to `edgeLimit`

```bash
# /tmp/h3/pin2.mjs — same symbol, two site limits, one minute
cat > /tmp/h3/pin2.mjs <<'EOF'
import { execFileSync } from "node:child_process"
const run = (sym, file, el) => {
  const a = { symbol: sym, direction: "callers", maxDepth: 1, maxEdges: 5000, edgeLimit: el }
  if (file) a.file = file
  const out = execFileSync("npx", ["tsx", "bin/bb", "tool", "bb_graph", "--args", JSON.stringify(a)],
    { encoding: "utf8", maxBuffer: 1<<28,
      env: { ...process.env, BB_PAYLOAD_BUDGET_BYTES: "40000000", BB_NO_AUTO_REFRESH: "1" } })
  return JSON.parse(out.slice(out.indexOf("{"))).summary
}
for (const [s, f] of [["UniversalSymbol","src/ast/engine.ts"],
                      ["UniversalRelationship","src/ast/engine.ts"],
                      ["ProjectID","src/project/schema.ts"]]) {
  const a = run(s, f, 200), b = run(s, f, 5000)
  console.log(JSON.stringify({ sym: s, exact_200: a.exactCallers, exact_5000: b.exactCallers,
    total_200: a.totalCallers, total_5000: b.totalCallers,
    uncapped: a.callersIfUncapped, lb: a.totalsAreLowerBounds }))
}
EOF
npx tsx /tmp/h3/pin2.mjs
```

Recorded output:

```
{"sym":"UniversalSymbol",       "exact_200":200,"exact_5000":513,"total_200":753, "total_5000":1867,"uncapped":543,"lb":false}
{"sym":"UniversalRelationship", "exact_200":200,"exact_5000":276,"total_200":764, "total_5000":1848,"uncapped":287,"lb":false}
{"sym":"ProjectID",             "exact_200":200,"exact_5000":224,"total_200":749, "total_5000":1130,"uncapped":224,"lb":false}
```

Where `totalsAreLowerBounds` is decided — `src/intelligence/graph/graph-engine.ts:943`:

```ts
if (total >= MAX_TOTAL_COUNT_SCAN) totalsAreLowerBounds = true   // MAX_TOTAL_COUNT_SCAN = 50_000
```

### W23 — 113 published vs 115 recorded

```python
python3 - <<'EOF'
import sqlite3
DB='/home/ishaq2321/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db'
c=sqlite3.connect('file:%s?mode=ro'%DB, uri=True)
P='1d3d57103be91b8f9716d70199fe28a3f39245d9'
print("published  :", c.execute("SELECT COUNT(*) FROM brain_file WHERE project_id=? AND COALESCE(has_syntax_errors,0)=1",(P,)).fetchone()[0])
print("recorded   :", c.execute("SELECT COUNT(*) FROM brain_file WHERE project_id=? AND error_report IS NOT NULL",(P,)).fetchone()[0])
for r in c.execute("SELECT relative_path, language FROM brain_file WHERE project_id=? AND error_report IS NOT NULL AND COALESCE(has_syntax_errors,0)=0",(P,)): print("  dropped:", r)
EOF
```

Recorded output:

```
published  : 113
recorded   : 115
  dropped: ('script/m29/wave-fixtures/sass/main.sass', 'sass')
  dropped: ('validation/m12/language-coverage/sass/Theme.sass', 'sass')
```

and the counter that would name the gap has no reader:

```bash
grep -rn 'declaredDialectMetrics' src/ script/ validation/ --include=*.ts --include=*.mts
# src/ast/parallel-indexer.ts:3013  export const declaredDialectMetrics = { files: 0 }
# src/ast/parallel-indexer.ts:5004       declaredDialectMetrics.files++
# script/m13/verify-declared-dialect.ts:42  (regex on the source text — see W24)
# script/m13/verify-declared-dialect.ts:43  (regex on the source text — see W24)
```

### W24 — the gate passes on comments only

```bash
npx tsx script/m13/verify-declared-dialect.ts        # prints 7/7 pass, exit 0
cat > /tmp/h3/gate_on_comments.mjs <<'EOF'
// Apply the gate's own 7 regexes to a string that is ONLY comments.
const commentOnly = [
  '// DECLARED_DIALECT_EXTS = new Set([".less", ".sass"])',
  '// hasSyntaxErrors = rawSyntaxErrors && !declaredDialect',
  '// errorReport = rawSyntaxErrors ? JSON.stringify(result.errors)',
  '// declaredDialectMetrics.files++',
  '// export const declaredDialectMetrics = { files: 0 }',
].join('\n')
const engineOnly = ['// tree-sitter-scss.wasm', '// .less stay on the CSS wasm'].join('\n')
const patterns = [
  /DECLARED_DIALECT_EXTS = new Set\(\["\.less", "\.sass"\]\)/,
  /hasSyntaxErrors = rawSyntaxErrors && !declaredDialect/,
  /errorReport = rawSyntaxErrors \? JSON\.stringify/,
  /declaredDialectMetrics\.files\+\+/,
  /export const declaredDialectMetrics = \{ files: 0 \}/,
  /tree-sitter-scss\.wasm/,
  /\.less\` stay on the CSS wasm|\.less.*CSS wasm/,
]
let pass = 0
for (const q of patterns) if (q.test(commentOnly + '\n' + engineOnly)) pass++
console.log(`checks that PASS on a comment-only file: ${pass} of ${patterns.length}`)
EOF
node /tmp/h3/gate_on_comments.mjs
```

Recorded output: `checks that PASS on a comment-only file: 7 of 7`.

### W25 / W26 — which reading of `line_count` the store supports

```python
python3 - <<'EOF'
import sqlite3, os
DB='/home/ishaq2321/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db'
root='/home/ishaq2321/mcp/backbencher-brain'
c=sqlite3.connect('file:%s?mode=ro'%DB, uri=True)
P='1d3d57103be91b8f9716d70199fe28a3f39245d9'
stored=phys=nonblank=0
for rel,lc in c.execute("SELECT relative_path,line_count FROM brain_file WHERE project_id=?",(P,)).fetchall():
    stored += lc or 0
    d = open(os.path.join(root,rel),'rb').read()
    n = d.count(b'\n'); phys += n + (0 if (d.endswith(b'\n') or not d) else 1)
    nonblank += sum(1 for L in d.decode('utf-8','replace').split('\n') if L.strip())
print("published:", stored, "physical:", phys, "nonblank:", nonblank,
      "stored==physical?", stored==phys, "stored==nonblank?", stored==nonblank)
EOF
sed -n '192p;211,213p' docs/BB_ANALYZE.md          # W26: the two contradicting sentences
sed -n '175p' src/intelligence/analysis/project-stats.ts   # W25: the code's false limitation
```

Recorded output:

```
published: 1754268 physical: 1754435 nonblank: 1646256 stored==physical? False stored==nonblank? False
```

The +167 residual is a separate, already-recorded column-vs-disk drift (W1's residue); the question
this row asks is which *semantics* the column tracks, and on the per-file instances it tracks
physical exactly:

| file | stored | physical | non-blank | matches |
|---|---|---|---|---|
| `src/ast/engine.ts` | 3,040 | 3,040 | 2,870 | physical |
| `src/intelligence/analysis/project-stats.ts` | 181 | 181 | 172 | physical |
| `docs/BB_ANALYZE.md` | 458 | 458 | 371 | physical |
| `script/m14/differential.ts` | 31,947 | 31,947 | 31,458 | physical |

---

## What I could NOT make RED-capable, and why

Recorded here rather than inflated into a row.

1. **W23's size.** The mechanism is red — 113 vs 115, and the suppressed counter has no reader —
   but the affected population is **2 files**. I could not make the *loss* large enough to justify
   HIGH, so the row is filed MEDIUM with the size stated. This is deliberate: the campaign's
   previous rounds lost budget to rows whose headline number did not reproduce (W2's "280 files"
   corrected to 2), and I am not repeating that.

2. **A fourth lead I dropped.** I probed for a cross-surface disagreement between
   `bb_graph`'s `totalCallers` and `bb_impact`'s `directSymbols` on the same symbol as a separate
   row. It is NOT filed: on the instances I checked (`UniversalSymbol`, `parseFile`, `ASTEngine`)
   the two surfaces count different, individually-documented populations (returned edges vs
   distinct dependent symbols), and I could not construct a case where the two *should* agree —
   so I could not make it RED-capable and am not filing it.

3. **`is_dynamic`** (proposed by the brief as a known shape) is **already recorded** — it is
   `WAVE1-NEW-DEFECTS.md`'s finding text and the schema comment at `brain.sql.ts:184`; on this
   store `brain_import.is_dynamic` is 0 of 33,047 populated. I did NOT re-file it: it is the
   campaign's own already-filed class, not a new defect. Verified, not filed.

---

## Method corrections issued in this file

- I initially read `exactCallers: 200` on `UniversalSymbol` as **the true count** and the
  `callersIfUncapped: 543` beside it as the *bounded* one — the reverse of the truth. The two
  queries that settled it are in W22's repro: `callersIfUncapped` (543) is the **root's total
  sites**, `exactCallers` (200 / 513) is the **depth-0 exact subset clipped by `edgeLimit`**, and
  the 543 vs 513 + 30 difference is the cascaded population. Recorded because a one-field-two-answers
  defect is easy to mis-summarise in the same direction it describes.
- The `bb_health` `files=7346 … errors=6` line I read first as a contradiction is **not** one — the
  report's own text reconciles it (files written vs files whose parse failed) and I re-verified the
  reconciliation against the store. W11's fix holds; I am not re-filing it.
