# bb_security — PRECISION AUDIT (2026-12-09)

The decisive measurement for this lane: **are the leads worth following?**

Corpus: `<corpus-root>/SampleApp`, projectId `7baab08fedaf7aa67a927f3908243a282e890c15`,
**5,718 files / 262,997 symbols / 980,903 relationships**, index status `partial`, 54 index errors,
freshness 200/200 sampled fresh. Measured with `BB_NO_AUTO_REFRESH=1` on the index as it stood at
2026-12-09T11:5xZ. **SampleApp is a live project being edited by another session (SYS-014)** — the
corpus counts above are printed beside every number here so a re-run on a moved index is not
compared across a reindex.

Command: `npx tsx src/cli/index.ts tool bb_security --dir <corpus-root>/SampleApp`

---

## 1 · The headline number

**The tool stored 42 leads. 40 are false positives. Measured precision 4.8%.**

| Measure | Value |
|---|---|
| leads audited | **42 of 42** (a full census, not a sample — the population is small enough that sampling would be a weaker claim) |
| false positives | **40 (95.2%)** |
| measured precision | **4.8%** |
| leads with real security impact | **0** |
| leads true-by-rule but with no impact | 2 (`_dev/m95_apply_plan.js:167`, `database/verify_no_auth_uid_policies.js:131` — a CLI argument reaching a file path is the *designed interface* of a dev script) |

`bb_patterns` measured 57.7% false positives and reported it honestly. This tool measures **95.2%**.
It is not in the same class: `bb_patterns`' findings were mostly *premise* errors (a class consumed
through members), this tool's are mostly *model* errors (a source token and a sink token appear in
one symbol, so a flow is asserted between them).

Evidence: `validation/tools/bb_security/work/PRECISION-AUDIT.csv` (one row per lead, with the
verdict and the reason a human read from the source).

## 2 · Precision per rule

| rule | leads | false positives | precision |
|---|---|---|---|
| `javascript.sink.sql-client` | 24 | 24 | **0.0%** |
| `javascript.sink.child-process` | 10 | 10 | **0.0%** |
| `bash.sink.command_substitution` | 6 | 6 | **0.0%** |
| `javascript.sink.file-path` | 2 | 0 | 100.0% |

| vulnerability family | leads | false positives | precision |
|---|---|---|---|
| sql_injection | 24 | 24 | **0.0%** |
| command_injection | 10 | 10 | **0.0%** |
| code_injection | 6 | 6 | **0.0%** |
| path_traversal | 2 | 0 | 100.0% |

Four of the eight declared rule families produced **zero** leads on this corpus (see §5).

## 3 · False-positive CLASSES — one row per class, with its fix shape

Measured, not assumed. The dominant class is **not** the one the brief expected.

| # | class | FPs | share | what it is | fix shape |
|---|---|---|---|---|---|
| FP-1 | **local-fixture-file** | 17 | 42.5% | `pool.query(fs.readFileSync(MIGRATION, 'utf8'))` — the SQL comes from a **repo-committed migration file**. The source rule `javascript.source.file-read` treats any `fs.readFileSync` as untrusted input, so a migration runner replaying its own migrations is "SQL injection". | the file-read source must not be trusted input when its PATH is a constant/local literal. Needs a judgement call, not a regex: a file read whose argument is a literal path or a repo-relative join is data OWNED by the repo (SEC-004) |
| FP-2 | **options-object-as-command** | 10 | 25.0% | `spawn('npx', ['next','start','-p',port], { cwd, env: process.env, stdio })` — the `child-process` rule uses `argument: "all"`, so the **third argument (the options object)** becomes an independent candidate. `env: process.env` is then a "source reaching a sink". | `argument: "all"` is wrong for this rule family: for `exec/spawn/execFile/fork` only argument 0 (the command) and argument 1 (the argv array) can carry a command. The options object is never executable input (SEC-005) |
| FP-3 | **parameterized-query** | 7 | 17.5% | `pool.query(query, queryParams)` where the SQL text binds `$1..$17` and the params array is passed separately. This is the *correct* way to write SQL. | a REAL sanitizer exists (`javascript.sanitizer.sql-parameter-array`) but its pattern `\b(?:query\|execute)\s*\([^;)\n]*,\s*\[` **requires the `[` on the same line** — a multi-line `const values = [ … ]; pool.query(query, values)` defeats it. Also the `$1` placeholder sanitizer never sees the SQL, because the SQL is in a separate `const` (SEC-006) |
| FP-4 | **arithmetic-expansion** | 2 | 5.0% | `sleep $((attempt * 2))` and `attempt=$((attempt + 1))` reported as command injection. `$((` is **bash arithmetic**, and the sink pattern `/\$\(/` cannot distinguish it from `$( command )` | one-character lookahead: `$( (` is arithmetic. AST/allowlist fix, measured against a corpus (SEC-007) |
| FP-5 | **source-inside-sink** | 2 | 5.0% | `code=$(curl … )` — the ONLY source token (`curl`) is *inside* the `$( )` being flagged. The value captured is an HTTP status code assigned to a variable, never executed | the "self pair" guard (`isSelfPair`) tests whether a source *covers* the sink token; it does not test whether the source is *inside the sink's own argument* (SEC-008) |
| FP-6 | **source-outside-sink** | 2 | 5.0% | `DEADLINE=$(( $(date +%s) + ${BUDGET:-540} ))` — `${BUDGET}` is in the arithmetic expression, *outside* the `$(date …)`; the reach edge joins two tokens in one statement | the reach-path walk has no notion of expression containment; a source that is a sibling term of the sink's enclosing expression is not reaching the sink (SEC-008) |

**The single most valuable fix is FP-1 + FP-3 together**: they are 60% of all false positives and
both are *category* errors (untrusted-vs-owned data, safe-vs-unsafe query shape), not threshold
tweaks.

### Why this corpus over-weights the fixture class

30 of 42 leads (71%) are in `_dev/`, and 5 in `database/` tooling. Only **7** are in `functions/`,
the actual product code — and all 7 of those are the parameterized-query class. So on the
production surface, **the tool produced 7 leads and 7 were false positives: 0% precision.**

| directory | leads | false positives |
|---|---|---|
| `_dev/` | 30 | 29 |
| `database/` | 5 | 4 |
| `functions/` (product) | 7 | **7** |

That split is itself a finding: the tool's output is dominated by development scaffolding, and its
product-code leads are all one FP class. A reader who pages the default 50 sees 42 leads and would
be excused for believing the product has 42 security problems; it has none identified.

## 4 · Recall — known-vulnerable shapes the tool MISSES

Checked the other direction. Real sink sites were read and tested against whether the tool emits a
lead.

| shape | site | tool emits a lead? | verdict |
|---|---|---|---|
| `${column}` spliced into `SET`/`RETURNING` | `functions/routes/nms_routes.js:892` (`SET ${column} = NOW()`) | **NO** | **MISS** — but the spliced value is allowlisted through `columnMap` (`:877-881`), so it is not exploitable. A *defensible* miss, and it should be stated rather than silent |
| `${updates.join(", ")}` in `SET` | `functions/routes/nms_routes.js:616` | **NO** | **MISS**, same allowlist reasoning |
| template-literal SQL `${…}` in query | 415 candidate sites in `functions/` | **NO** | the JS spec masks template literals **whole**, including `${…}`, so no taint inside a template string is ever seen. **Declared** in the spec's own `limits` — so this is disclosed, not hidden |
| `dangerouslySetInnerHTML` (TSX) | `website/src/**` (3 real sites) | **NO** | TSX produced 0 leads; the reachability is via a React prop, which the `.innerHTML =` sink pattern does not model |

**Recall conclusion: the tool's misses on this corpus are mostly *declared* limitations (template
literals, cross-symbol flow), and the two undeclared misses are allowlisted columns that are not
exploitable.** That is the one place this tool is honest. The defect is not recall — it is precision.

## 5 · Multi-language: three "leads"-tier languages produced ZERO leads

The corpus is dominated by Dart (2,326 files) and TSX (455). Per-language lead census:

| language | files | leads | leads per 1k files |
|---|---|---|---|
| dart | 2,326 | **0** | 0.0 |
| javascript | 940 | 36 | 38.3 |
| tsx | 455 | **0** | 0.0 |
| typescript | 305 | **0** | 0.0 |
| python | 156 | **0** | 0.0 |
| bash | 68 | 6 | 88.2 |
| cpp / swift / c / kotlin / objective-c | 28 | 0 | 0.0 |

**3,242 indexed files sit in a language whose tier the answer calls `leads`, and produced no
leads at all.** The answer's own line says *"leads tier: 11 language(s) present; lexical output
only"* — which reads as "Dart and TSX were scanned and were clean".

I tested whether the specs can fire at all (synthetic vulnerable shapes per language):
`validation/tools/bb_security/work/probe-langs.ts` → **5/5 languages produced a lead** (JS, TS,
Python, Dart, Bash). So the specs are live; the zero is a *pipeline* fact, not a spec fact.

Two readings are possible and the tool does not distinguish them, which is the defect:
1. Dart/TSX/TS/Python bodies were scanned and genuinely contained no source→sink pair in one
   symbol; or
2. the pipeline did not extract bodies for those languages (symbol `range.startIndex/endIndex`
   absent → `continue` at `src/ast/pool-worker.ts:1799`), so nothing was analysed.

`SEC-009` files this: **a per-language lead count of 0 must be declared as "scanned, no leads" or
"not analysed", and today the answer says neither.**

## 6 · Answer quality

- **Ordering**: `readSecurityFlows` orders by `f.id`, i.e. `sec:<projectId>:<fileId>:<ruleId>:<byteStart>:<byteEnd>`, which is effectively **path order**. Not severity, not reachability, not product-code-first. A reader cannot tell the 30 `_dev/` leads from the 7 product leads without reading every line.
- **Reviewer start point**: good. Each line carries `file:sinkLine`, `source:<line>`, `rule=`, `symbol=`, and a `[reach: …]` chain. The reach chain is the strongest part of the tool — it is what let me hand-verify all 42.
- **Problem**: the sink line is printed but the **source line's code text is not**, and for FP-2/FP-3 the reach path shows the *options object* / *params array*, so the reader is shown a path that "proves" a flow that does not exist. The evidence is honest about *what it matched* and misleading about *what that means*.
- **No rule/symbol/file grouping**, no total-per-rule census, and the paging bound (`page size 50`) is larger than the corpus, so `offset` is untested in practice on this index.

## 7 · Latency at scale

Measured separately (`validation/tools/bb_security/LATENCY.json` update). The read path is two
statements (a COUNT and a JOINed page) over `brain_security_flow`, whose population here is 42 rows —
the tool is **fast because the store is nearly empty**, not because the query is well-shaped. That
distinction matters: latency on this corpus is not evidence of scale behaviour, and the honest
statement is that **this corpus cannot demonstrate the read path's cost.**

## 8 · What this means

- The tool's own contract ("a lexical lead generator, not a vulnerability scanner") is **correct and
  must not be weakened into a detection claim** — but at 4.8% precision the contract is also doing
  too much work: "leads to validate manually" implies a validation hit rate worth a human's time.
  40 of 42 is not worth it.
- **The fixes are category fixes, not thresholds.** FP-1 (which files are untrusted data), FP-2
  (which arguments are commands), FP-3 (which query shapes are safe). None of them is a new regex;
  all three are *narrowings* of an existing rule's premise, which is the only kind of change this
  lane may make without Lead approval.
