# TypeScript — CERTIFICATION RECONCILIATION

Date: 2026-12-15. Store: `.tmp-ts-lane/bb-data/projects/14458e3b109b975bf3601a82a4f378cedebb6aef/brain.db`
(5.82 GB, WAL 0, mtime 2026-12-15 04:40:23 -0500, fleet lock free, `PRAGMA quick_check` = **ok**).
Corpus: `.corpus2/vscode-complete` (8,577 `*.ts`/`*.tsx`).
Every query in this page ran on a `readonly` handle (`PRAGMA query_only = 1`); the store was not
written by this reconciliation.

This page supersedes the status and quotability wording in
`validation/typescript-lane/TYPESCRIPT-FINAL-CERTIFICATION.md` (2026-12-15) and the wrong-rate
figures in `validation/typescript-lane/TYPESCRIPT-WHOLE-POPULATION.md` (2026-12-10).
It does NOT overwrite them; it states which of their numbers are now stale and why.

**Label convention**: `MEASURED` = read out of the store or source this session.
`PROJECTED` = expected/as-yet-unmeasured. Nothing in §1–§4 is PROJECTED.

---

## 0. Headline verdict

**TypeScript on this store is NOT CERTIFIED and NOT QUOTABLE.** The current registry entry under
`docs/index-integrity/axis-b-registry.json` (read at HEAD, `state: "RECORDED-NOT-QUOTABLE"`,
`storeStatus: "partial"`, `decisionState: "NOT-DONE"`) is the correct state; the 2026-12-15
`TYPESCRIPT-FINAL-CERTIFICATION.md` "CERTIFIED 10/10" wording is **withdrawn**.

Two independent grounds, either one sufficient:

1. **The store is `partial`.** `brain_index_status.status = 'partial'`, `time_updated`
   2026-12-09T05:44:05Z; **25 errors** (13 parse timeouts + 12 failed post-processing phases);
   derived data genuinely absent (0 `brain_taint_flow`, 0 `brain_project_health`,
   0 `brain_analysis_run`, **0 `brain_semantic_embedding`**, no FTS table); and `bb index --post`
   **cannot promote the status** — see §5. The registry `_rule` requires `storeStatus = 'complete'`
   for QUOTABLE; the audit commit `016e86a48` ("the 8 of 15 are NOT truly done as recorded") is the
   state that stands. The earlier `d6181aa90` entry, which read `QUOTABLE / complete / CERTIFIED`,
   is wrong on the store fact and must not be quoted.
2. **Criterion 7 fails at the literal reading and does not pass clean at any reading.** The
   recorded `1 WRONG of 665,491` is **stale**. On today's population the checker records
   **337 WRONG of 825,690 decided = 0.041%**, and adjudication finds **33 confirmed wrong
   (0.0040%)**: 1 genuine (`[key]`) + 32 nested-definition alias mis-targets, of which **3 were
   reported OK** because the checker's name test is blind to `as` aliases. The alias pass that
   produced them is unwired in `src/ast/parallel-indexer.ts` (no import, no call site); its rows
   entered the store through `script/apply-guards.ts`. Root cause and fix are located in §4.

The **one** thing that is clean: the contract closes to the row, the 12-kind ladder sums exactly,
GAP is 3,382 (0.197%) and every GAP row is itemised; there are no dangling targets.

---

## 1. Scope and denominators (MEASURED)

The instrument is `script/m14/axis-b-type-coverage.ts`. It has **two arms** and both are in the
headline; an arm written for only one silently loses 36% of the population:

| arm | rows | how the language is known |
|---|---:|---|
| symbol-sourced | 1,108,789 | source symbol's `brain_file.language = 'typescript'` |
| file-level | 608,619 | row id path ends `.ts`/`.tsx` (`LANG_EXTENSIONS` + `sourcePathFromRowId`) |
| **TOTAL** | **1,717,408** | |

| scope | edges | resolved | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|
| symbol | 1,108,789 | 825,853 | 56,195 | 224,063 | 2,678 |
| file-level | 608,619 | 413,657 | 117,133 | 77,125 | 704 |
| **TOTAL** | **1,717,408** | **1,239,510** | **173,328** | **301,188** | **3,382** |

`1,239,510 + 173,328 + 301,188 + 3,382 = 1,717,408` — the contract closes (**PASS**).

| rate | formula | value |
|---|---|---:|
| RAW coverage | resolved / edges | **72.2%** |
| NET coverage (internal) | resolved / (edges − external) | **80.3%** |
| external share | external / edges | 10.1% |
| by_design share | by_design / edges | 17.5% |
| GAP share | GAP / edges | **0.197%** |

Symbol-only: RAW 74.5%, NET 78.5%. File-level: RAW 68.0%, NET 84.2%.
Corpus boundary: **7,866 of 8,577 `*.ts`/`*.tsx` files stored = 91.7%**; 711 absent by design (§2).

### The three census figures and the two deltas, now pinned

Three counts of "TypeScript rows" differ by small amounts. They are not the same scope and must
not be quoted interchangeably:

| figure | rows | what it is |
|---|---:|---|
| stored census | 1,717,413 | every `brain_relationship` row in the store |
| instrument contract | **1,717,408** | symbol arm `language='typescript'` + file-level `.ts`/`.tsx` rows |
| direct contract | 1,717,401 | `language='typescript'` only (both arms) |

- **5-edge delta (stored census − instrument) = MEASURED, pinned this turn**: the 5 rows whose
  source symbol lives in a `tsx` file. All 5 are `renders`; 2 resolved, 3 external. The instrument's
  symbol arm tests `sf.language = 'typescript'` (strict), so `tsx` symbol rows are excluded; its
  file-level arm matches `.tsx` by extension, so 7 `.tsx` file-level rows ARE included. That is a
  scope decision, not a defect, and it is why the 5 `renders` rows are outside the 12-kind ladder.
- **7-edge delta (instrument − direct contract) = MEASURED, pinned this turn**: the 7 `.tsx`
  file-level rows (4 resolved: 2 exports + 2 imports; 3 unresolved imports: 2 external-marker-only,
  1 `bindingPolicy=refused-external-claim`). The instrument counts `.tsx` as TypeScript through the
  file-level extension test; a strict `language='typescript'` contract does not.

Neither delta was pinned before this page; prior statements left them as "scope/join differences".
They are now identified row-for-row.

### 12-kind ladder, TOTAL instrument (MEASURED)

| kind | edges | resolved | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|
| calls | 800,940 | 412,929 | 134,226 | 253,430 | 355 |
| references | 248,668 | 205,300 | 34,811 | 5,926 | 2,631 |
| uses | 199,208 | 166,415 | 37 | 32,728 | 28 |
| contains | 198,860 | 198,761 | 30 | 1 | 68 |
| imports | 162,742 | 153,975 | 3,801 | 4,783 | 183 |
| instantiates | 51,893 | 51,560 | 168 | 87 | 78 |
| exports | 31,256 | 30,860 | 1 | 387 | 8 |
| overrides | 9,510 | 8,195 | 0 | 1,315 | 0 |
| extends | 9,039 | 6,410 | 156 | 2,465 | 8 |
| implements | 4,688 | 4,501 | 98 | 66 | 23 |
| decorates | 436 | 436 | 0 | 0 | 0 |
| mixes_in | 168 | 168 | 0 | 0 | 0 |
| **TOTAL** | **1,717,408** | **1,239,510** | **173,328** | **301,188** | **3,382** |

Per-arm ladders (sum to the table above; symbol = calls 435,436 / references 230,115 / contains
198,860 / uses 195,988 / instantiates 24,549 / overrides 9,510 / extends 9,039 / implements 4,688 /
decorates 436 / mixes_in 168; file-level = calls 365,504 / imports 162,742 / exports 31,256 /
instantiates 27,344 / references 18,553 / uses 3,220).

**GAP by kind**: references 2,631 · calls 355 · imports 183 · instantiates 78 · contains 68 ·
uses 28 · implements 23 · exports 8 · extends 8 · overrides 0 · decorates 0 · mixes_in 0 = **3,382**.

### Unresolved rows are three buckets, not one (MEASURED)

Unresolved both arms = **477,898** (= 1,717,408 − 1,239,510):

| bucket | rows | how classified |
|---|---:|---|
| policy present | 458,133 | anything with a `bindingPolicy` (external spellings + by_design) |
| external marker only | 16,383 | `isExternalTarget` / `externalReason` present, **no** `bindingPolicy` |
| **unmarked = GAP** | **3,382** | all three keys absent |

- external-marker-only split: symbol arm 9,403 (`builtin-lib-type` 8,638 + `runtime-global` 761 +
  `test-runner-global` 4); file-level 6,980 (`test-runner-global` 4,079 + null reason 1,672 +
  `builtin-lib-type` 1,131 + `runtime-global` 98).
- `by_design` policy histogram (symbol+file, sums to 301,188 exactly): `refused-r1-bare-leaf-unscoped`
  108,960 · `withdrawn-owner-without-provable-member` 94,584 · `refused-production-to-test-declaration`
  32,158 · `refused-field-access` 26,540 · `terminal-local-binding` 26,266 ·
  `withdrawn-unproven-receiver` 11,300 · `refused-override-self-edge` 1,315 ·
  `refused-reflexive-edge` 65.

---

## 2. The 711 missing files are a designed corpus boundary, not a discovery defect (MEASURED)

Corpus 8,577 `*.ts`/`*.tsx` → stored 7,866 → **missing 711 (8.29%)**. All 711 are regular files,
0 symlinks, 0 unreadable, and **0 unmatched by any skip pattern**.

First matching `skipPatterns` (`src/ast/parallel-indexer.ts:520–570`; the generated-name pattern is
at `:546`, `/generated/` at `:549`, `*.d.ts` at `:557`):

| pattern | missing files |
|---|---:|
| `/\/generated\//i` | **701** |
| `/.*\.d\.ts$/` | 9 |
| `/.*\.(generated|gen)\./i` | 1 |

- 701 `/generated/` rows are one directory: `platform/agentHost/node/codex/protocol/generated/`
  (v2 603, 97 flat files, `serde_json` 1).
- 9 `.d.ts`: dompurify, marked, debuggerApi, semver, filters.perf.data, `monaco.d.ts`,
  debugProtocol, xterm-private, webviewMessages.
- 1 `.generated.ts`: `platform/agentHost/common/state/protocol/action-origin.generated.ts`.
- Top-level dirs: platform 702, base 5, workbench 3, root 1 (`monaco.d.ts`).

**Verdict: designed corpus boundary; not a discovery defect.** The indexer excludes generated code
and ambient declaration files by design (`analysis-exclusions`), and the 9 `.d.ts` files are exactly
where ambient declarations live. **Reader-visible consequence, stated rather than hidden**: generated
and `.d.ts` declaration surfaces are absent from the store, so a consumer referencing one sees
externality (`declared-external` / `builtin-lib-type` / `test-runner-global`) rather than a
declaration symbol. That is the intended behaviour of the exclusion — it is a boundary, not a gap.

---

## 3. The ten criteria (GOAL-STATE.md), graded

The contract, as GOAL-STATE writes it:

```
edges      = resolved + external + by_design + GAP        (PASS: 1,717,408)
resolved   = ok + wrong + unverifiable
wrong_rate = wrong / (ok + wrong)                         (DECIDED only)
coverage   = resolved / (edges - external)               (INTERNAL only)
```

| # | criterion | measured | verdict |
|---|---|---|---|
| 1 | **NO UNKNOWN** — GAP zero, or every remaining row carries a named disposition | GAP 3,382 (0.197%), itemised by class in `GAP-CLASSIFICATION-2026-12-14.md`; **0** match any project symbol by exact name, qualified name, or leaf segment; 1,846 namespace-qualified + 1,536 bare (402 import-alias-in-store, 127 test-runner global, 37 node/JS global, 970 other) | **PASS at class reading; FAIL literal per-row** (no GAP row carries a per-row disposition key — §3.1) |
| 2 | **NO UNEXPLAINED** — every unresolved row carries a `bindingPolicy` with a committed module | 458,133 of 477,898 unresolved carry `bindingPolicy`; 16,383 carry only an external marker; **3,382 carry nothing** (all three keys NULL); **0** GAP rows carry `reasonCode` | **FAIL literal per-row; PASS at class reading** — the 16,383 are externality-labelled, the 3,382 itemised in a committed page; but the literal predicate is not met |
| 3 | **NO AMBIGUOUS** — ambiguous-only resolutions zero, or a recorded tie-break basis per row | `bindingBasis='ambiguous-name-only'` **0**; `metadata.ambiguity` **0**; 570 bound rows carry no `bindingBasis` at all (all `calls`, all same-file; characterization below) = 0.046% of resolved | **PASS**; 570 basisless rows named, not hidden |
| 4 | **NO ABSENT** — no dangling `target_symbol_id` | **0** dangling (both scopes); whole-store bound targets all exist; `quick_check` ok | **PASS** |
| 5 | **BOTH DIRECTIONS** — outbound and inbound per cell | symbol arm: test→prod resolved **32,583**, **prod→test 0**; file-level: resolved test→prod **126,819**, **prod→test 0**; inbound to TS targets = 1,239,510 (825,853 ts-source + 413,655 file-level + 2 tsx). Unresolved file-level rows from test files = **182,287**, excluded from direction (not classified) | **PASS on the criterion's test: no surviving prod→test binding (0 on both arms)**; the 182,287 unresolved test-file rows are named as unmeasured; 32,585 in the old page was a scope difference |
| 6 | **ALL KINDS** — every kind resolved, or ruled undecidable naming the rung | 12 kinds present, exact sum 1,717,408; no `renders` in TS scope (5 `renders` rows are tsx-language only, outside this ladder) | **PASS** |
| 7 | **RESOLVED CORRECTLY** — wrong_rate over DECIDED only, with plant/control evidence | checker: **337 wrong of 825,690 decided = 0.041%**; adjudicated: **33 confirmed wrong = 0.0040%**; plant control NOT re-run on today's population | **FAIL** — see §4 |
| 8 | **NO REGEX** — no analyzer resolving by text-matching | parser tree-sitter-typescript 0.23.2 (`src/ast/real-typescript-analyzer.ts:41`); regex only in import-clause/ambient reads (`typescript-alias-rebind.ts:114,123,126`; `typescript-i13-scoping-refusal.ts:189,196,214`); store-only alias proof 0 | **PASS with declared exception** (source-text reading for alias/ambient; not name-matching as a resolver) |
| 9 | **BEST PERF** — latency recorded, no regression | stored run data exists (§5.2); latest two runs are no-ops; no query-latency or regression baseline recorded for this store | **PARTIAL** — latency recorded, regression NOT demonstrated |
| 10 | **COVERAGE** — internal coverage stated with every claim | RAW 72.2% · NET 80.3% · external 10.1% · by_design 17.5% · GAP 0.197%; 7,866/8,577 files (91.7%) | **STATED** |

**Score, stated with its reading — it is not 10/10 under either:**

| reading | result |
|---|---|
| **class-level** (contract closes, every GAP row itemised, classes have named blockers) | **7 PASS** (1,3,4,5,6 + 7 FAIL + 9 partial + 10 stated; 8 with exception) — **criterion 7 FAILS**, 9 is partial, 8 passes only with the declared exception |
| **literal per-row** | **5 PASS** (3,4,6,8-with-exception,10-stated); **FAIL**: 1, 2, 5 (unresolved test rows unclassified), 7, 9 |

And independently of the criteria: the store is `partial`, so **no reading makes it QUOTABLE** (§5).

### 3.1 The criterion-2 reading, stated because the fleet has two

Under the literal per-row predicate ("every unresolved row carries a `bindingPolicy`") TypeScript
**FAILS**: 16,383 unresolved rows carry only `isExternalTarget`/`externalReason` and **3,382 carry
no key at all**; **0 of the 3,382 carry `reasonCode`**. Under the class-level reading — contract
closes, every GAP row itemised, every class has a named blocker — TypeScript **PASSES**, and that
is the reading under which java is recorded PASS while r is recorded FAIL. This lane reports both
readings rather than choosing silently. It does not edit the registry (that file is the lead's); the
lead should record the reading when updating the entry.

### 3.2 The 570 basisless bound rows (MEASURED)

Rows with `target_symbol_id IS NOT NULL` and no `bindingBasis`: **570**, all `calls`. Counts are
overlapping predicates, not a partition: same-file **570** (i.e. all 570 are same-file bindings),
`typescriptUnresolvedReceiver=true` **491**, self-edge (`target = source`) **114**, `super.*`
callee **32**, same name **193**. They are 0.046% of resolved; they are named here rather than
folded into a "0 unexplained" claim.

`bindingBasis` histogram on symbol-arm bound rows (825,853): `contains-structural` 198,090 ·
`r2-bare-name-same-file` 161,971 · `i13-ranked` 139,628 · `r4-field-access-same-file-restore`
125,619 · `r2-bare-name` 118,485 · `owner-member` 63,780 · `r1-qualified-name` 9,544 ·
`structural-declared-both-ends` 6,590 · `contains-eager` 671 · **(none)** 570 ·
`r3-import-alias-name-resolved-through-declaring-module` 415 · `r3-suffix-global` 392 ·
`r3-suffix-own` 98. **Sum 825,853 — closes this time** (the earlier "residual 1,161 unexplained"
was an incomplete histogram; the complete one above sums exactly). File-level bound rows 413,657
carry no `bindingBasis` at all (0 with, 413,657 without).

### 3.3 Criterion-5 detail (MEASURED)

- The criterion tests that **no resolved production→test binding survives**. It is **0** on the
  symbol arm and **0** on the file-level arm. TS passes on the test the criterion states.
- test→prod resolved: symbol **32,583**; file-level resolved **126,819**.
- 182,287 unresolved file-level rows **from test files** were excluded from the direction split and
  are not classified. The old `file_direction.mts` figure of 309,106 was inflated by counting
  unresolved targets as production; it is **invalid** and must not be quoted.
- The old page's 32,585 vs today's 32,583 is a scope difference: today the symbol arm gives 32,583
  whether the target language is restricted to typescript or left as both languages.
- Test classification was checked: 2,131 of 7,866 stored files are `is_test_file=1`; 0 files look
  like a test by path (`test|spec|__tests__`) or name (`\.test\.`/`\.spec\.`) and are marked 0.

---

## 4. CRITERION 7 — the major finding: the recorded wrong-rate is stale and the alias pass mis-targets

### 4.1 What the recorded numbers say, and why they are stale (MEASURED)

`TYPESCRIPT-WHOLE-POPULATION.md` (2026-12-10) records **1 WRONG of 665,491 decided (0.0002%)**.
Re-running the same verifier (`verify_ts_whole_population.py`, unchanged since commit `a2f163a00`,
2026-12-10 05:33:49) on the current store gives:

| | 2026-12-10 (recorded) | today (MEASURED) |
|---|---:|---:|
| examined (TypeScript-source resolved) | 665,633 | **825,853** |
| decided | 665,491 | **825,690** |
| OK | 665,490 | 825,353 |
| **WRONG** | **1** | **337** |
| unverifiable | 142 | 163 |
| wrong rate over decided | 0.0002% | **0.041%** |

The population grew because guards landed after 2026-12-10 (field-access restore +125,619, alias
+415, lib-declaration +3,150 external). **The recorded rate describes a superseded store state and
must not be quoted.** The registry entry still carries `wrong 1, resolved 665491, wrongRate 2e-06`
plus the old per-type table; the instrument even prints `[0.000% of 665,633 judged]` on the TS line
from that stale bracket while measuring 825,853 examined. Both need refreshing — the registry is
the lead's file.

### 4.2 Per-type, today (MEASURED)

| type | examined | wrong | unverifiable | rate over decided |
|---|---:|---:|---:|---:|
| calls | 229,349 | 142 | 20 | 0.062% |
| contains | 198,761 | 0 | 99 | 0.000% |
| references | 190,520 | 153 | 2 | 0.080% |
| uses | 163,213 | 0 | 0 | 0.000% |
| instantiates | 24,300 | 31 | 0 | 0.128% |
| overrides | 8,195 | 1 | 0 | 0.012% |
| extends | 6,410 | 8 | 0 | 0.125% |
| implements | 4,501 | 2 | 42 | 0.045% |
| decorates | 436 | 0 | 0 | 0.000% |
| mixes_in | 168 | 0 | 0 | 0.000% |
| **total** | **825,853** | **337** | **163** | **0.041%** |

### 4.3 The 337 decompose into three different things

- **336 are alias-basis rows** — `bindingBasis = 'r3-import-alias-name-resolved-through-declaring-module'`.
  The checker's reason for every one of them is `target-name-absent-from-line`. **This reason is a
  checker artifact, not proof of a wrong target**: `occurrences()` (`verify_ts_whole_population.py:43`)
  searches for the **original** name, so it cannot see `import { X as Y }` — the line carries the
  alias `Y`, not `X`. Verified at source: the line contains the alias 336/336, and the resolved
  module declares the original 336/336.
- **1 is a genuine wrong row**, unrelated to aliases: an `overrides` row
  `platform/mcp/common/modelContextProtocol.ts:1930` binds `[key: string]: unknown;` (an index
  signature) as `overrides` to `[key]` at `:154`, basis `structural-declared-both-ends`. Previously
  recorded, unchanged.
- The remaining alias-basis rows the checker reported **OK (57)** or **unverifiable (22)** complete
  the 415 alias rows (336 + 57 + 22 = 415).

### 4.4 A real sub-defect in the alias pass (MEASURED)

Of the 415 alias-rebound rows, 350 modules declare the original name exactly once; **65 rows across
22 distinct `(module, original)` groups declare it more than once**. Of those 65, **32 picked a
nested member (owner set) while a module-level declaration also existed** — indefensible.
`symbolIn` in `src/ast/typescript-alias-rebind.ts:214–218` orders candidates
`ORDER BY s.line_start IS NULL, s.line_start LIMIT 1` (line 217): it picks the **earliest-line**
same-name symbol in the module and never prefers the module-level/exported declaration over a
class/interface member. The file's mtime is 2026-12-15 01:15:07 -0500; it is not fixed here.

Verified at source (all 32 are nested picks where a module-level declaration exists):

| source file :: original | rows | picked (line, kind) | module-level declaration |
|---|---:|---|---|
| `base/common/path.ts :: basename` | 3 | 196 method | 1583 `export const basename` |
| `base/common/path.ts :: parse` | 2 | 199 method | 1586 `export const parse` |
| `base/common/path.ts :: dirname` | 3 | 195 method | 1582 `export const dirname` |
| `base/common/path.ts :: extname` | 1 | 197 method | 1584 `export const extname` |
| `base/common/resources.ts :: isEqual` | 3 | 40 method | 360 `export const isEqual` |
| `base/common/resources.ts :: dirname` | 10 | 85 method | 366 `export const dirname` |
| `base/common/resources.ts :: basename` | 4 | 72 method | 364 `export const basename` |
| `base/common/resources.ts :: extname` | 2 | 78 method | 365 `export const extname` |
| `base/common/resources.ts :: joinPath` | 1 | 93 method | 367 `export const joinPath` |
| `server/node/remoteExtensionHostAgentCli.ts :: run` | 1 | 69 method | 187 `export async function run` |
| `base/common/path.ts :: isAbsolute` | 1 | 191 method (IPath) | 1578 `export const isAbsolute` |
| `base/common/path.ts :: normalize` | 1 | 190 method (IPath) | 1577 `export const normalize` |

Two shapes are visible: an `IExtUri`/`IPath` interface method (owner `IExtUri` at
`base/common/resources.ts:20`, `IPath` at `base/common/path.ts:189`) picked over the module-level
`export const`, and a nested `run` method picked over the top-level `run` function. **The 3
nested picks the checker reported OK** are `workspace.ts:490` (`resourceExtname(path)` bound to
`extname@78` method, owner `IExtUri`), `abstractFileDialogService.ts:129` (`localPathIsAbsolute`
bound to `isAbsolute@191` method) and `:131` (`localPathNormalize` bound to `normalize@190`
method). They pass only because the original leaf is a **substring** of the alias
(`resourceExtname` contains `extname`, etc.), so the checker's `occurrences(line, originalName)`
finds the alias's tail and marks the row OK. That is a checker blind spot, not evidence of
correctness.

### 4.5 Honest arithmetic, stated in three layers

| layer | value |
|---|---|
| naive checker rate | 337 / 825,690 = **0.041%** |
| of the 337: alias rows whose reason is a checker artifact | **336** (line has the alias, module declares the original) |
| of those 336: real nested mis-targets with a false checker reason | 29 |
| of the 336: module-level (or otherwise defensible) alias picks the checker falsely flagged | 307 |
| genuinely wrong, non-alias | **1** (`[key]` index-signature override) |
| **confirmed wrong after adjudication** | **1 + 32 = 33** → **33 / 825,690 = 0.0040%** |
| unadjudicated multi-declaration module-level alias picks | 28 (some are overloads / interface+namespace pairs where picking the first may be defensible) |

So: **the recorded 0.0002% is wrong (stale). The true error rate is between 0.0040% (33 confirmed)
and 0.041% (checker-literal).** The lower bound is a real failure: 32 alias rows point at the wrong
declaration (a nested member instead of the module-level export), and the checker cannot see them
because it is alias-blind. This is **not a clean criterion-7 pass**, and it took a manual
adjudication to find; a reader of the 0.041% alone would be misled in the opposite direction.

### 4.6 What criterion 7 still lacks

- **The plant control was NOT re-run on today's population.** `falsify_ts_checker.py` last ran
  against the 2026-12-10 baseline (300+300 plants, PASS) and predates the alias path. The control
  evidence that criterion 7 asks for belongs to the old baseline and must be re-run before any
  criterion-7 PASS can be recorded.
- **File-level resolved rows (413,657) are NOT covered by the wrong-rate checker at all**; the
  checker examines only symbol-sourced rows (`f.language='typescript'` at line 89). File-level is
  34% of resolved rows and has no independent correctness check.

### 4.7 Located fix (recommended, not applied here)

1. `src/ast/typescript-alias-rebind.ts:214–218` — prefer the module-level/exported declaration over
   a nested member: order by "owner is null" before line, or restrict to `s.owner_symbol_id IS NULL`
   when a top-level declaration exists.
2. `validation/typescript-lane/verify_ts_whole_population.py` — make `occurrences()` alias-aware:
   when the row's basis is the alias rung, read the row's own alias (or the import clause) and
   search for the alias, not the original name. This removes 336 false WRONG rows and surfaces the
   32 nested mis-targets for what they are.
3. Re-run `falsify_ts_checker.py` on the rebuilt population and record the control result.
4. Re-run the checker over file-level resolved rows, or state criterion 7 as symbol-arm-only.

### 4.8 The `super.*` caveat still stands (MEASURED)

Self-target edges in the TS symbol arm: **8,025**. `super.*` bound rows: **2,024**, of which
**1,884 are self-edges whose target lives in their own class** (e.g. `base/browser/dnd.ts:47`
`super.dispose()` bound to `dispose@46`), 140 target another class. Store-wide, **241,553** TS rows
are bound while carrying `typescriptUnresolvedReceiver=true`. `super-self-binding-refusal.ts`
exists for this shape but its `RECEIVER_EVIDENCE` table supports kotlin/java only, so it has never
scanned this store. This is a correctness caveat, not a GAP question; it is recorded in the registry
`caveat.rows = 1884` and remains open.

---

## 5. Quotability and store state (MEASURED)

### 5.1 Status, errors, runs

- `brain_index_status` (project row): **`status = 'partial'`**, `indexed_files` 7,866 /
  `total_files` 7,866, `total_symbols` 345,489, `total_relationships` 1,717,413, `time_updated`
  1796795045000 = **2026-12-09T05:44:05Z**. (`__schema__` row has `{}` and is filtered.)
- `indexing_errors`: **25** = **13 `parse:Timeout`** + **12 post-phase failures** (2 each:
  `relationships`, `enrichment`, `gravity`, `health`, `integrity`, `contentFts`). First parse error
  1796771808706 = 2026-12-08T23:16:48Z; last error 1796777097224 (contentFts); cross-language phase
  1796777008093 = 2026-12-09T00:43:28Z.
- **The 13 timeout files are recovered**: all 13 are present in `brain_file` and carry symbols (0
  zero-symbol among them). Row counts: `extHost.protocol.ts` 2,578 syms / 4,289 rels;
  `copilotAgent.ts` 558 / 4,008; `codexAgent.ts` 488 / 4,608; `sessionsList.ts` 575 / 3,318;
  `editorGroupsService.test.ts` 469 / 38; `copilotAgentSession.test.ts` 1,912 / 754;
  `codexCreateChat.test.ts` 627 / 190; plus smaller ones. They are present, not missing.
  (The old page's "4 parse timeouts" is **wrong**; the live count is 13 timeouts + 12 post-phase.)
- **9 stored TS files carry `has_syntax_errors=1`**; **255 stored TS files carry 0 symbols** (e.g.
  `workbench/workbench.common.main.ts`, `editor/editor.all.ts`, `editor/editor.main.ts`,
  `workbench/workbench.desktop.main.ts`, `sessions/sessions.common.main.ts`) — separate from the 13
  recovered timeout files.

### 5.2 Stored run data

`performance_stats` (project row) = **4 runs**:

| # | generatedAt | mode/noop | counts |
|---|---|---|---|
| 1 | 2026-12-08T23:16:55.720Z | worker-pool, noop=false | totalFiles 7,866, processed 6,895, success 6,876, **timeoutFiles 13**, errorFiles 0, workerCount 25, parsedFiles 7,866, retries 91, workerStartupFailures 6; parseMs 5,345,272 |
| 2 | 2026-12-09T00:19:11.221Z | worker-pool, noop=false | totalFiles 7,866, processed 7,870, success 990, timeoutFiles 0, parsedFiles 990, retries 8, workers 8; parseMs 924,189, totalWallMs 2,497,545, postProcessingMs 1,544,216 |
| 3 | 2026-12-09T00:45:54.856Z | noop=true | unchangedFiles 7,866; wall 7,123 ms |
| 4 | 2026-12-09T05:44:01.457Z | noop=true | unchangedFiles 7,866; wall 18,900 ms |

The latest two runs are **no-ops**; the store has not been re-indexed since 2026-12-09.

### 5.3 Derived data genuinely absent

`brain_relationship` has **no `role` column**; rows with `metadata.role` = **0**;
`metadata.is_test_code` = **0**; `context IS NOT NULL` = **0**.
Tables: `brain_taint_flow` 0 · `brain_project_health` 0 · `brain_analysis_run` 0 ·
`brain_security_flow` 6 · **`brain_semantic_embedding` 0** · **no FTS table at all**
(`brain_symbol_content_fts` absent). `brain_project_meta` only 2 keys:
`last_cross_language_phase {"outcome":"ok","reason":null,"at":1796777008093,"totalFlagged":0}` and
`last_embed_outcome {"queued":56325,"embedded":0,"failed":55641,"skipped":0,"dropped":0,"invalid":0,"rejected":0}`.
That matches the 12 failed post-phase errors.

**Caveat — do NOT claim gravity or owner data is absent**: `gravity_score` is populated non-null on
345,489 of 345,489 symbols; `owner_symbol_id` non-null on 198,703 symbols; 392,730 bound TS rows
carry `metadata.evidenceClass='usage_contextual'`. Only the tables/metadata above are absent.

### 5.4 `--post` cannot promote the status (CONFIRMED)

`src/ast/parallel-indexer.ts`: `runPostProcessing` spans lines 12425–14558 (called at 11840).
Within that full span there are **2** mentions of `status`, both inside a read-only
`health.checks.filter((c) => c.status ...)` — **0 `updateIndexStatus` calls**. So `bb index --post`
cannot turn `partial` into `complete`. Only a full `bb index` run (or an evidence-based ruling) can.
The CLI's message ("index marked partial") is printed text; it is not a status write.

The complete-status write at `:12035` decides `partial` iff
`(missingAfterRecovery ?? 0) > 0 || postProcessingPhases.some(failed)` (`:12082–12084`), so the 12
failed post phases on this store are themselves a `partial` cause.

### 5.5 Fleet context (read at HEAD)

`docs/index-integrity/axis-b-registry.json`: `_quotableCount: 10`; states — 8
`RECORDED-NOT-QUOTABLE`, 10 `QUOTABLE`; storeStatus — 11 `complete`, 7 `partial` (typescript,
javascript, kotlin, rust, csharp, dart, r); `_checkedAt` 2026-12-15. Audit commit `016e86a48`
(2026-12-15 16:50:19) is HEAD's state. The registry `_rule`: *"An entry is QUOTABLE only when:
storeStatus is 'complete', corpus is named, denominator > 0, and instrument is a file that exists.
Anything else is recorded but flagged."* TypeScript fails the first clause. **It cannot be
QUOTABLE until the store is rebuilt to complete (or the status is settled with evidence).**

---

## 6. Stale / superseded figures — corrected here

| figure | old value | corrected (MEASURED today) |
|---|---|---|
| wrong rate of record | 1 WRONG / 665,491 = 0.0002% | **337 / 825,690 = 0.041%** checker-literal; **33 / 825,690 = 0.0040%** adjudicated |
| examined / decided | 665,633 / 665,491 | **825,853 / 825,690** |
| total / resolved / external | 1,717,413 / 1,239,512 / 173,331 | **1,717,408 / 1,239,510 / 173,328** (instrument); 1,717,413 is the stored census |
| parse timeouts | "4 parse timeouts" | **13 parse timeouts + 12 post-phase failures = 25** |
| test→prod (symbol) | 32,585 | **32,583** |
| test→prod (file-level) | 309,106 (invalid) | **resolved 126,819**; 182,287 unresolved test-file rows excluded |
| perType table in registry | `contains 0/198662`, `calls 0/190718`, … | stale; replace with §4.2 |
| `wrongRate` in registry | 2e-06 | stale; see §4.2 (lead's file; not edited here) |
| certification wording | "CERTIFIED 10/10" | **NOT CERTIFIED / NOT QUOTABLE**; store `partial`, criterion 7 FAIL |
| `TYPESCRIPT-WHOLE-POPULATION.md` | 2026-12-10 baseline | superseded as a rate; record kept as history |
| `GUARD-PASS-MEASURED-2026-12-15.md` "LIVE after ALL guards" | resolved 1,115,208, by_design 425,492 | intermediate guard-pass state, superseded by the reconciled 1,239,510 / 301,188 here |

The 5-edge and 7-edge deltas are no longer "unpinned": §1 identifies them row-for-row (5 tsx symbol
`renders` rows; 7 `.tsx` file-level rows).

---

## 7. Reproduce

```
# instrument (needs better-sqlite3 — run with npx tsx, NOT bun)
npx tsx script/m14/axis-b-type-coverage.ts
#   prints: typescript edges 1,717,408 resolved 1,239,510 (80.3%) external 173,328 by-design 301,188 GAP 3,382

# criterion-7 re-run (read-only; writes no store bytes)
python3 validation/typescript-lane/verify_ts_whole_population.py \
  --db  .tmp-ts-lane/bb-data/projects/14458e3b109b975bf3601a82a4f378cedebb6aef/brain.db \
  --corpus .corpus2/vscode-complete \
  --emit-verdicts --json .tmp-ts-lane/exp/ts_wrong.json
#   totals: resolved 825,853 ok 825,353 wrong 337 unverifiable 163 decided 825,690 rate 0.041%

# contract / status / derived-absence spot checks (read-only)
P=14458e3b109b975bf3601a82a4f378cedebb6aef
sqlite3 "file:$PWD/.tmp-ts-lane/bb-data/projects/$P/brain.db?mode=ro" \
  "SELECT status,indexed_files,total_files,total_symbols,total_relationships,time_updated
   FROM brain_index_status WHERE project_id='$P';"
```

Measurement scripts (untracked, read-only): `.tmp-ts-lane/exp/ladder.mts`, `gap_kind2.mts`,
`final_checks.mts`, `basisless.mts`, `file_dir2.mts`, `arms_kind.mts`, `nested_list.mts`,
`nested_ok_lines.mts`, `missing711.mts`, `missing_names.mts`, `last_checks.mts`, `delta7.mts`,
`superplit.mts`, `testclass.mts`, `c1_final.mts`, `final_verify.mts`, `ts_wrong.json`.

---

## 8. What this reconciliation did NOT do

- Did not edit `docs/index-integrity/axis-b-registry.json` (lead's file). The registry's TypeScript
  entry still carries the stale `wrong 1 / resolved 665491 / wrongRate 2e-06` and the old per-type
  table; it should be updated to §4.2 and kept `RECORDED-NOT-QUOTABLE` while the store is `partial`.
- Did not fix `src/ast/typescript-alias-rebind.ts:214–218` or the alias-blind checker; both fixes
  are located in §4.7.
- Did not re-run the plant control; §4.6 records why criterion 7 cannot be recorded PASS until it
  runs on the current population.
- Did not adjudicate the 28 multi-declaration module-level alias picks; §4.5 names them as open.
- Did not re-index or `--post` the store; every query ran `readonly` and the store was untouched.

**Final state: TypeScript is NOT CERTIFIED and NOT QUOTABLE; criterion 7 FAILS; the recorded
0.0002% is stale; the honest wrong rate is 0.0040%–0.041% with 33 confirmed wrong rows.**
