<!--
Author: Muhammad Ishaq Khan

WHAT THIS DOCUMENT IS — the measurement record for bb_security's precision
  acceptance test (SEC-003): the lead census, the per-lead hand-audit with a
  verdict and reason for every lead, and the two precision figures with their
  confidence intervals.
WHO IT IS FOR — anyone re-checking the tool's precision claim, and the next
  owner who needs to know which corpus a number came from.
EDIT TOGETHER WHEN THIS CHANGES — docs/TOOLS-LEDGER.md §2.5, the audit script
  validation/tools/bb_security/work/audit-sec003-census.ts, and the SEC-004 /
  SEC-014 rows whose fixes move the figures.
-->

# bb_security — precision, measured (SEC-003 acceptance test)

## Corpus identity — read this before quoting any number

| | |
|---|---|
| corpus measured | `validation/tools/bb_security/work/fixture-real` |
| what it is | 21 verbatim copies of the SampleApp files that produced the audited leads |
| files / leads | 22 files, 9 stored leads |
| NOT measured | the live SampleApp index — this environment cannot open `~/.bb` (SYS-018: `HOME` is read-only), and SampleApp is not in the read-only store |
| also measured, separately | bettercap (`<corpus-root>/bettercap`), read through `.bbdata-readonly` — live source census, see §4 |

**No figure here is comparable to a bettercap figure.** They are different corpora, indexed at
different times, and the SampleApp store is not reachable from this environment.

## 1 · The census, then the hand-audit

The acceptance test is the census and then the hand-audit, not the mechanism. Both are below.

```
BB_NO_AUTO_REFRESH=1 BB_DATA_DIR=$PWD/validation/tools/bb_security/bbdata \
  node bin/bb tool bb_security \
  --dir $PWD/validation/tools/bb_security/work/fixture-real --args '{"limit":200}'
```
→ exit **0**, `security leads: 9 stored lead(s)`, `[leads: showing 9 of 9; offset 0; page size 200; tier=leads]`
→ `[rule identity: all 9 lead(s) on this page were produced by the rule set now running
(m72-rules/v1:3377e095); oldest row 2 day(s) old (2026-12-09)]`
→ raw capture: `work/raw/CENSUS-AUDIT-THIS-TURN.txt`

All 9 leads were then read against their source. One row per lead:

| # | file : line | rule | class | verdict | why |
|---|---|---|---|---|---|
| 1 | `_dev/m95_3005_postgres_proof.js:1256` | `javascript.sink.sql-client` | `local-fixture-file` | **FALSE_POSITIVE** | `predicateSource = fs.readFileSync(MIGRATION_3005)`; `MIGRATION_3005 = path.join(REPO_ROOT,'supabase','migrations',…)`, `REPO_ROOT = path.join(__dirname,'..')` — a repo-committed migration, not untrusted input |
| 2 | `_dev/m95_3005_postgres_proof.js:1280` | `javascript.sink.sql-client` | `local-fixture-file` | **FALSE_POSITIVE** | same `predicateSource`, second query |
| 3 | `_dev/m95_3007_postgres_proof.js:461` | `javascript.sink.sql-client` | `local-fixture-file` | **FALSE_POSITIVE** | `VERIFY_SQL = path.join(REPO_ROOT,'database','verify_m95_3007_moderation_queue.sql')` — committed SQL |
| 4 | `_dev/m95_3011_postgres_proof.js:236` | `javascript.sink.sql-client` | `local-fixture-file` | **FALSE_POSITIVE** | `MIGRATION_FILE = path.join(ROOT,'supabase','migrations',…)`, `ROOT = path.join(__dirname,'..')` — committed migration |
| 5 | `_dev/m95_3025_postgres_proof.js:262` | `javascript.sink.sql-client` | `local-fixture-file` | **FALSE_POSITIVE** | `SCHEMA_SQL = path.join(REPO_ROOT,'database','schema.sql')` — committed schema |
| 6 | `_dev/m95_3025_postgres_proof.js:267` | `javascript.sink.sql-client` | `local-fixture-file` | **FALSE_POSITIVE** | same `schemaText`, second consumer |
| 7 | `_dev/m95_3025_postgres_proof.js:268` | `javascript.sink.sql-client` | `local-fixture-file` | **FALSE_POSITIVE** | same `schemaText`, third consumer |
| 8 | `_dev/m95_apply_plan.js:167` | `javascript.sink.file-path` | `cli-arg-by-design` | **TRUE_BY_RULE_NO_IMPACT** | `fs.writeFileSync(process.argv[jsonArg+1])` — a genuine source→sink edge, but the CLI argument IS the documented interface of a dev script |
| 9 | `database/verify_no_auth_uid_policies.js:131` | `javascript.sink.file-path` | `cli-arg-by-design` | **TRUE_BY_RULE_NO_IMPACT** | `fs.readFileSync(fileArg)`, `fileArg = process.argv[2]` — the tool's own input file, by design |

The class split is 7 `local-fixture-file` (all SEC-004) + 2 `cli-arg-by-design`.

## 2 · The two figures, each with its interval

Reproduce with `npx tsx validation/tools/bb_security/work/audit-sec003-census.ts` (exit 0):

| | leads | true-by-rule | precision | 95% CI (Wilson, n=9 / n=2) |
|---|---|---|---|---|
| **(a) the store as the tool answers today** | 9 | 2 | **22.2%** | **6.3 – 54.7%** |
| **(b) the same rows with SEC-004's file scope wired** | 2 | 2 | **100%** | **34.2 – 100%** |

Per rule, (a): `javascript.sink.file-path` **2/2 = 100%**, `javascript.sink.sql-client` **0/7 = 0%**.
By directory, (a): `_dev/` 1/8 true, `database/` 1/1 true, **`functions/` 0 of 0** — the product
surface holds no leads at all.

**What arm (b) is and is not.** It is the engine door supplied the exact pipeline shape — `source`
is the enclosing function body, `fileScope` is the whole file — and it is measured, not assumed.
It is **not** a claim about the tool's answer: the store has not moved, because
`src/ast/pool-worker.ts` still passes `source: body` and no `fileScope`. That call site is outside
this lane's write scope. The honest reading is: **the remaining 7 false positives are one class,
that class's fix is complete and proved at the engine door, and one line in a file this lane does
not own is what stands between the measurement and the store.**

**Small-sample warning, stated rather than buried.** n=9 gives a 95% interval of 6.3–54.7%: the
point estimate 22.2% is not precise to a tenth of a percent, and no downstream claim may quote it
as if it were. The durable claim is the class elimination — six unfixed false-positive classes
before this work, one now — plus the product surface being empty of leads in both arms.

## 3 · Which claim the product-surface number supports

The lane's headline was "42 leads → 9, product surface 7 false leads → 0". On this corpus the
product-surface half is **confirmed as a measurement**: `functions/` contributes 0 of the 9 leads,
so it contributes 0 of the 7 false positives. The "42 → 9" half is **recorded, not re-derived**: it
is a before/after of one fixture and the pre-fix engine state is not in this checkout, so this pass
does not re-earn the 42. Both statements are in the ledger; they are not the same kind of claim.

## 4 · bettercap — the reachable reference corpus, and what it says

bettercap is the only large corpus this environment can open read-only:

```
BB_NO_AUTO_REFRESH=1 BB_DATA_DIR=$PWD/.bbdata-readonly \
  node bin/bb tool bb_security --dir <corpus-root>/bettercap --args '{}'
```
→ exit **0**: `security leads: 0 stored lead(s) (none stored for this project — declared empty, not a clean result)`

That zero is a **declared absence**, and the store proves it: `SELECT COUNT(*) FROM
brain_analysis_finding` = **542, all `kind='patterns'`, zero security rows**, and
`SELECT COUNT(*) FROM brain_security_flow` = **0**. The security derive phase has never run on that
store, so the tool had nothing to report. **A zero there is not a precision measurement.**

To measure precision on bettercap's real source anyway, the engine was driven directly over the
tree (`work/probe-bettercap-census.ts`, exit 0), with **function-scoped bodies** so that adjacent
functions cannot manufacture a flow:

- corpus: 2,064 files walked, 405 source files (go 385, javascript 19, python 1), 681 blocks
- **leads: 0**
- **instrument validated first:** the same probe over a planted positive control
  (`work/ctrl-pos/main.go`: `target := r.FormValue("host")` → `exec.Command("ping", "-c","1", target)`)
  returns **1 lead, correct rule and correct line pair** — so the zero is a measurement by an
  instrument proven able to fire, not a silently dead probe.
- the zero is consistent with the source: bettercap's 4 `exec.Command` sites pass either a
  `LookPath` result or a constant, and its 9 HTTP-source sites do not reach a sink in the same
  symbol.

`go` is a `leads`-tier language, so bettercap is a corpus the tool *claims* to scan. The absence of
leads there is a recall observation, not a precision one, and it is **not** filed as a defect: a
lexical lead generator making no claim on a codebase whose tainted values do not co-occur with a
sink in one symbol is the correct outcome, and a zero is declared as an empty store rather than as
a clean result.

## 5 · What this pass changed

`SEC-014` — a multi-line `path.join(...)` written with a **trailing comma** (the shape every
formatter emits) lost its repo-owned verdict, because the trailing comma produced an empty final
argument and an empty string is not an owned path. One constant therefore decided two different
verdicts depending only on line wrapping. Fixed in `isRepositoryOwnedPath` by dropping empty
arguments before the ownership test, and gated in `script/m72/engine/run.ts` so the engine suite
now fails if the trailing-comma form stops being owned. Negative control included: an unanchored
`path.join(req.query.dir, …)` must still lead, and does.
