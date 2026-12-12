# ASK-013 / ASK-015 / ASK-018 — the re-measurement, 2026-12-11 (owner `ask-lead`)

Every number below was produced **this campaign run** by a command whose exit code was read.
The corpus is named per measurement. **No latency claim is made in this document** — the machine
was at load 10–14 on 8 CPUs throughout (`/proc/loadavg`), so a millisecond figure would measure
the sandbox, not the tool.

Corpora available in this sandbox:

| corpus | how it is reached | size | compared space |
|---|---|---|---|
| SampleApp | `validation/tools/bb_ask/bbdata-ro` (symlink to `~/.bb/projects`), read-only | 5,830 files / 265,658 symbols / **265,650 embeddings** | 265,650 (100%) |
| bettercap | `.bbdata-readonly/projects/4c7590f1…` | 1,981 files / 55,829 symbols / 11,287 embeddings | **8,343** in `nvidia/nemotron-3.5-embed-8b` @4096 |

The `HOME` read-only constraint (SYS-018) is worked around by pointing `BB_DATA_DIR` at a writable
directory that symlinks the real project stores. `BB_NO_AUTO_REFRESH=1` on every read.

---

## 1 · ASK-015 — the alphabetical window, reproduced on demand

### 1.1 Why the override is required

**On bettercap the defect cannot fire.** The scan is capped at `VECTOR_SCAN_CAP_DEFAULT = 20_000`
(`semantic-search.ts:72`) and the compared space holds **8,343** rows, so `LIMIT 20000` returns the
whole space and there is nothing to truncate. A "not reproducible" verdict here would describe the
corpus, not the code. The supported override `BB_VECTOR_SCAN_CAP=600` makes the cap bind at **7.2%
of the compared space**, which is the condition ASK-015 states.

```
BB_VECTOR_SCAN_CAP=600 node --experimental-strip-types validation/tools/bb_ask/work/verify-ask015-window.mts
→ exit 0 · ASK-015 WINDOW: PASS
```

### 1.2 The two windows, same predicate, same 600 rows

Predicate is the engine's own: `project_id AND embedding_model='nvidia/nemotron-3.5-embed-8b' AND
vector_dimension=4096`. The `ORDER BY` clauses are copied from `semantic-search.ts:721-723`.

| order | window at cap 600 | named packages reached |
|---|---|---|
| **entity** (`ORDER BY entity_id`) | `modules` 561 · `js` 33 · `caplets` 4 · `Makefile` 2 | **none** of packets/network/session/tls/routing |
| **hash** (`ORDER BY (rowid*2654435761)%2^32`) | `modules` 547 · `session` 19 · `packets` 14 · `network` 12 · `routing` 6 · `js` 1 · `tls` 1 | **all five** |

The same contrast inside the **code pool** (1,662 vectors — the shipped default), where it matters
most because that is what real callers get:

| order | window at cap 600 | named packages |
|---|---|---|
| entity · code | `modules` 563 · `js` 33 · `caplets` 4 | **none** |
| hash · code | `modules` 339 · `session` 94 · `packets` 73 · `network` 58 · `routing` 18 · `js` 11 · `tls` 6 · `caplets` 1 | **all five** |

Sample paths in the hash window, to show they are real product files rather than a count artifact:
`session/events.go`, `packets/mysql_test.go`, `packets/dot11_wps_attrs.go`, `session/prompt.go`,
`network/wifi_station.go`, `packets/krb5.go`, `routing/tables.go`, `routing/route.go`.

### 1.3 The gate can go red — the negative control

A measurement of a truncation is vacuous when nothing is truncated, so the gate refuses instead of
reporting a pass:

```
BB_VECTOR_SCAN_CAP=20000 node --experimental-strip-types …/verify-ask015-window.mts
→ exit 2 · VACUOUS: cap 20000 >= pool 8343 — the window holds everything and proves nothing
```

That exit 2 is the proof the claim above is about the CAP and not about bettercap.

### 1.4 Independent confirmation

The Lead re-derived both windows directly from the DB, without reading this artifact, and reports a
**byte-for-byte match**. Two independent derivations, same numbers.

**The caveat that must travel with this row.** The Lead's first attempt omitted the model/dimension
predicate and produced a completely different census (`.github` 230 · `js` 76 · `modules` 70 …),
which looks like a different defect. **The 20,000 cap is scoped per model space**, so an unscoped
query measures a different population. Anyone re-running this must include
`embedding_model = <configured model> AND vector_dimension = 4096`, or they will file a false defect.

### 1.5 The declaration is real and derived (ASK-017)

The answer's prose is built from `SemanticScan.order`/`pool`/`poolRows`, not asserted. Measured live:

```
BB_VECTOR_SCAN_CAP=600                     → … candidates are a deterministic PSEUDO-RANDOM SAMPLE
                                             of the embedding table (hash order, not path order) —
                                             600 of 1,662 code vectors (36.1% of the pool)
BB_VECTOR_SCAN_CAP=600 BB_ASK_SCAN_ORDER=entity → … a deterministic prefix of the embedding table
                                             (ordered by entity_id) — 600 of 1,662 code vectors (36.1%)
```

Both state the fraction and the order that actually ran, so the sentence cannot disagree with the
scan. Exit 0 both.

---

## 2 · ASK-013 — the hit rate, re-measured on SampleApp

```
source validation/tools/bb_ask/work/ask-env.sh
QUALITY_LABEL=ask-lead-r1-default npx tsx validation/tools/bb_ask/work/quality-hitrate.mts
→ HARNESS_EXIT=0
```

19 scored questions (20th is the wordless `!!!` control, n/a by design), `limit` default,
`BB_NO_AUTO_REFRESH=1`, SampleApp read-only.

| metric | prior baseline (`QUALITY-default-ceiling.json`) | **now (`QUALITY-ask-lead-r1-default.json`)** |
|---|---|---|
| top-1 | 1/19 (5.3%) | **4/19 (21.1%)** |
| top-3 | **2/19 (10.5%)** | **8/19 (42.1%)** |
| vector route top-3 | 0/12 | **6/16** |
| lexical route top-3 | 2/7 (28.6%) | 2/3 |
| `rg` top-3 | 0/19 (0%) | **1/19 (5.3%)** |
| grep-beats-bb_ask rows | 0 | **0** |

**The single most important line is `vector route 0/12 → 6/16`.** The row's whole thesis was that the
vector route had never compared a line of product code; it now returns product code and scores on
it.

Per-question movement against the prior baseline: **gained 4** (wallet balance → 3, firebase token
→ 1, push notifications → 1, deep link handler → 1), **lost 1** (location queries: rank 2 → miss).
The lost row is honest and explained: the answer now comes from the vector route, which returns
`lib/services/local_database_service.dart` and `lib/services/location/location_search_service.dart`
— the right MODULE — while `lib/services/location/location_queries.dart` is absent from the page.
That is ASK-018's shape, not a cap or corpus defect, and it is recorded rather than smoothed over.

**Reproducibility caveat.** This is ONE run. The route is time-dependent (ASK-002: the default 2 s
ceiling is shorter than the provider), so a second run can move rows between vector and lexical.
The claim this supports is the direction and the mechanism — the vector route now scores — not a
two-decimal stability that one sample cannot establish.

---

## 3 · ASK-018 — right module, wrong sibling file: 14/18 file-exact, **18/18 module-level**

```
export BB_DATA_DIR=$PWD/.bbdata-readonly BB_NO_AUTO_REFRESH=1
npx tsx validation/tools/bb_ask/work/measure-bettercap.mts --label asklead-r1-shipped
→ MEASURE_EXIT=0
node --experimental-strip-types validation/tools/bb_ask/work/score-module-level.mts \
     validation/tools/bb_ask/work/MEASURE-asklead-r1-shipped.json
→ exit 0
```

18-question key derived from the index (`ask-key-bettercap.mts`, gated single-copy + embedded).
Corpus stable before and after (`stable under the run: true`).

| ceiling | top-1 | top-3 (file-exact) | module-level | vector route |
|---|---|---|---|---|
| shipped default 2000 ms | 11/18 (61.1%) | **14/18 (77.8%)** | **18/18 (100%)** | 13/17 |
| armed 45 s | 11/18 (61.1%) | **14/18 (77.8%)** | **18/18 (100%)** | 13/17 |

**The two ceilings are now identical, which is itself a finding.** Earlier measurements showed the
armed ceiling scoring higher because at 2 s rows fell to `embedding-timeout` and were scored by the
lexical route. Both cards agreeing means the answers measured here were computed on the vector
route at both ceilings, not by different machinery.

### 3.1 The four misses, and what is actually reachable

All four are right-module/wrong-sibling. Whether the cure is viable depends on something the row
did not contain: **is the expected file reachable at all?**

| question | expected | at `limit:100`, file rank | diagnosis |
|---|---|---|---|
| cookies remembered per host while stripping TLS | `…_cookietracker.go` | **ABSENT** (4 files returned) | not reachable |
| map a stripped domain back to its hostname | `…_hosttracker.go` | **ABSENT** (2 files) | not reachable |
| zerogod services advertised / discoverable | `zerogod_advertise.go` | **rank 4 of 7 files** | reachable, ranked low |
| session saved to a recording file | `api_rest_record.go` | **ABSENT** (56 files) | not reachable |

`limit:100` still returns only 1–3 files on three of the four — the delivered page collapses to
distinct FILES because every symbol of one file carries a near-identical similarity. So "rank" here
is rank among files, not among symbols.

**This is the decisive fact for ASK-018's two proposed cures.** File-level aggregation re-ranks
files that are IN the candidate set; for three of these four the expected file is not in the set at
all, so aggregation cannot surface it. Richer per-symbol embedding text (option b) changes what a
symbol is embedded as, which is the only one of the two that can move a file that is currently
absent — but it requires the indexer, which is outside this lane's write scope.

---

## 4 · The ASK-014 arithmetic — what each option buys, in counted rows

SampleApp, configured space only, `embedding_model='nvidia/nemotron-3.5-embed-8b' AND
vector_dimension=4096`:

| pool | rows | share of full |
|---|---|---|
| full space | **265,650** | 100% |
| code pool (**shipped filter**) | **76,453** | 28.8% |
| — of which behaviour kinds (`function`/`method`/`class`/`constructor`/`module`/`interface`/`type`/`enum`) | **33,137** | 12.5% |
| — of which data kinds (`property`/`constant`/`enum_member`/`variable`) | **43,248** | 16.3% |

Non-code excluded by the shipped filter is dominated by `json` 120,474 · `xml` 35,451 ·
`markdown` 20,225 · `sql` 10,160.

**What ASK-014's kind-filter would change, and it is not what the row assumed.** The row justified
the filter by "those kinds are 63% of the vector space". On the CURRENT shipped code the code filter
has ALREADY removed the JSON/SVG/markdown mass, so the kind filter would cut the remaining code pool
by 43,248 rows — not by 190,941. The benefit is not corpus purity; it is **sample depth**:

| configuration | pool | cap | fraction of pool actually compared |
|---|---|---|---|
| shipped today | 76,453 code | 20,000 | **26.2%** |
| + ASK-014 kind filter | 33,137 behaviour | 20,000 | **60.4%** (×2.31) |

That is the real argument for the kind filter, and it is a strong one: it more than doubles the
share of the intended pool that the cap can reach, with **no reindex at all** because it is a
query-side `WHERE`.

**Cost of the index-side re-embed instead:** it does not raise the compared fraction at all under
the present cap — it changes what text each vector represents. Its benefit is unmeasured here.

---

## 5 · What is escalated, and what is not

- **ASK-014 (index-side re-embed): NOT implemented.** It needs `src/ast/parallel-indexer.ts`, which
  is outside this lane's write scope, and it is an owner decision. Recommendation with arithmetic
  is in §4.
- **ASK-018 (ranking shape): NOT implemented.** File-level aggregation is aimed at the wrong
  mechanism for 3 of 4 measured misses (the file is absent, not mis-ranked). This is a
  recommendation, not a unilateral change.
- **ASK-013 / ASK-015: measured, both directions, negative controls included.** Recorded as
  VERIFIED because the check that could have failed was executed and did fail where it should.
