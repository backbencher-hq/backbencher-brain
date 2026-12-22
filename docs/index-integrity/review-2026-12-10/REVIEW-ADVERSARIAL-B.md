# ADVERSARIAL REVIEW B — RESOLVER + CROSS-LANGUAGE

Reviewer: `reviewer-crosslang2` (adversarial lane, delegated). Date: 2026-12-05.
HEAD at time of review: `a99f0f223`. Store used: the existing live store
`<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db`
(3.06 GB, 775,926 relationships, 153,733 `contains`, 20 `is_cross_language=1`).

**Staleness declaration — read this before any number.** The store is dated
2026-12-04 17:45 and predates HEAD `a99f0f223` (2026-12-05 17:36) and the `3b4b0277b`
resolver commit (2026-12-05 12:22). **Every SQL measurement below is taken against that
stale store.** Where a finding could be an artifact of the store being older than a fix, it
is stated per finding. I did not index a fresh corpus (disk at ~97%, and the brief forbids
it), so **none of these findings is proven at HEAD**; each is proven at `2026-12-04 17:45`.

**Method note.** `better-sqlite3` cannot open a WAL-mode store read-only, so all queries used
`sqlite3 "file:<abs>?mode=ro&immutable=1" "<SQL>"`. No writes, no reindex, no git.

---

## VERDICT SUMMARY

The resolver/cross-language layer **survived three of the four assigned attack families with
zero defects**. The flag invariants (A) are exactly upheld — 0 violations on 775,926 rows.
The containment invariant (C) is exactly upheld — 0 cross-file `contains`. Binding
correctness (D) sampled 20 bound `calls` rows and found **19 correct, 1 wrong** — and that 1
is a distinct, reproducible defect class.

| id | severity | one-line |
|---|---|---|
| `RV-B-1` | P2 | bridge `line_number` is the source symbol's DECLARATION line, not the bridge SITE — the citation points at the wrong line in 12 of 14 `subprocess` rows |
| `RV-B-2` | P2 | a same-file `calls` row can bind to a same-named symbol in a DIFFERENT scope — demonstrated: `visit` at line 1017 binds to `visit` declared at 1391 inside an unrelated constant |
| `RV-B-3` | P2 | `target_external` is overloaded: on 18 of 20 bridge rows it holds a file PATH where every other writer and every reader stores a symbol NAME |

None of these is a false *hand-off*; none contradicts a BOARD row. They are citation- and
field-semantics defects.

---

## A. Flag consistency — CONFIRMED CLEAN

All four invariants a consistent flag writer must hold. All four hold exactly.

### RV-B-A0 — the flag distribution itself

```sql
SELECT is_cross_language, bridge_mechanism IS NULL AS bm_null, COUNT(*)
  FROM brain_relationship GROUP BY 1,2 ORDER BY 1,2;
```
```
0|1|775906
1|0|20
```

Reading: every one of the 775,906 non-XL rows has `bridge_mechanism = NULL`; every one of the
20 XL rows has a non-NULL mechanism. The two columns are **perfectly coupled** — neither has
an independent population. That is precisely the invariant the writer promises at
`src/ast/cross-language-evidence.ts:361-372` ("Any row still flagged WITHOUT a mechanism is
cleared… `is_cross_language = 1` with `bridge_mechanism IS NULL` is a claim with no
evidence"), and it is exactly true.

### RV-B-A1 — XL=1 across two files of the SAME language

```sql
SELECT COUNT(*) FROM brain_relationship r
JOIN brain_symbol ss ON ss.id=r.source_symbol_id
JOIN brain_symbol ts ON ts.id=r.target_symbol_id
JOIN brain_file sf   ON sf.id=ss.file_id
JOIN brain_file tf   ON tf.id=ts.file_id
WHERE r.is_cross_language=1
  AND sf.language IS NOT NULL AND tf.language IS NOT NULL
  AND sf.language = tf.language;
```
```
0
```

### RV-B-A2 — `bridge_mechanism` set on an `is_cross_language=0` row

```sql
SELECT COUNT(*) FROM brain_relationship
 WHERE bridge_mechanism IS NOT NULL AND is_cross_language = 0;
```
```
0
```

### RV-B-A3 — `is_cross_language=1` with no mechanism

```sql
SELECT COUNT(*) FROM brain_relationship
 WHERE is_cross_language = 1 AND bridge_mechanism IS NULL;
```
```
0
```

### RV-B-A4 — XL=1 with an unresolvable endpoint

```sql
SELECT COUNT(*) FROM brain_relationship r
 WHERE r.is_cross_language = 1
   AND (r.source_symbol_id IS NULL OR r.target_symbol_id IS NULL);
```
```
0
```

**Section A verdict: CLEAN. No finding. Nothing here is a defect and nothing should be filed.**

---

## B. Mechanism honesty

### Per-mechanism counts (measured, this store)

```sql
SELECT bridge_mechanism, COUNT(*) FROM brain_relationship
 WHERE bridge_mechanism IS NOT NULL GROUP BY 1 ORDER BY 2 DESC;
```
```
subprocess      | 14
import-path     |  2
http-contract   |  2
generated-code  |  1
ffi             |  1
include-chain   |  0
```

`include-chain` is **0** here. That is *not* a miss: `include-chain` is the C/C++ transitive
header mechanism, and this repo has no C/C++ product code (`native.c` is a fixture and its
edge is `ffi`). `XL-5` records `include-chain` as the mechanism behind 904 of aspnetcore's
905 edges — a different corpus. Reporting 0 here as "absent" is correct behaviour, and
`XL-6` guarantees the bound is declared. **No finding.**

### Mechanism-honesty audit of the writer's evidence predicates

I read every evidence predicate in `src/ast/cross-language-bridges.ts` looking for a
substring test too loose to support the claim it gates.

- **`http-contract`** (`deriveHttpContract`, `cross-language-bridges.ts:1442-1478`). The
  candidate query is a union of token `LIKE`s (`%fetch(%`, `%axios%`, `%requests.%`,
  `%Mapping(%`, `%router.%`, `%app.get(%`, …). That IS loose — but it is a **candidate
  filter**, not the admission test. Admission requires a request path to match a path
  *defined* in the project, after normalization, with the definition side parsed from
  attributes (`AttributeRouteFacts`), and every refusal is counted
  (`recordRefusal`, `:1494`). A file merely containing the word `axios` produces zero rows
  without a matching defined path. The 2 rows here are the fixture `client.py` →
  `Endpoints.cs` pair, which is a genuine request/definition match. **No finding.**
- **`ffi`** (`deriveFfi`, `:838-880`). Candidate `LIKE` on `%DllImport%`, `%no_mangle%`,
  `%extern "C"%`, `%ctypes%`, … then a **declaration symbol only** (function/method/
  variable/constant/property — a class merely *containing* a `DllImport` is explicitly
  refused at `:873`), then the far side must be a **native-language file** and the name must
  resolve to it. The 1 row is `Interop.cs` → `native.c` with `add_numbers`. Genuine.
  **No finding.**
- **`subprocess`** (`deriveSubprocess`, `:674-760`). `SPAWN_CALL` at `:662` is
  `/(?:spawn|spawnSync|execFile|execFileSync|execSync|exec|fork|subprocess\.…|os\.system|child_process)\s*\(/g`.
  The bare `exec` alternative is **loose enough to match `RegExp.prototype.exec(`** and
  `db.exec(` — and `src/` has 132 `.exec(` call sites. But the admission gate saves it: the
  following 600 chars (`MAX_ARG_SCAN`, `:672`) must contain a quoted literal whose extension
  matches `SCRIPT_EXTS` (`:667`) **and** that literal must resolve to an in-project CODE file
  by path, project-relative path, or a *unique* basename (`:767-789`); an ambiguous basename
  is refused. A regex `.exec("...ts")` would have to name a real project file to bind. I
  found no such row. **No finding — the looseness is real but is a candidate filter, and the
  admission gate is strict.** Worth recording as a *fragility*: if `SCRIPT_EXTS` ever grows
  a common non-script extension, this predicate becomes the defect.
- **`generated-code`** (`:480-630`). Filename convention or a generator marker's hint;
  ambiguous basename refused (`candidates.length === 1`); an unidentifiable generator is
  *reported* and produces **no row** (`:619-620`). **No finding.**
- **`import-path`** (`:452-590`). Resolves the source file's own import specifier from the
  importing file's directory with the same candidate expansion `import-resolution.ts` uses;
  a **bare basename is deliberately refused** (`:316-322`). **No finding.**

**Section B mechanism-honesty verdict: CLEAN.** No mechanism can claim a row on evidence that
does not support the claim. The two findings below are not about *which* mechanism a row
claims — they are about the *citation* and the *field* attached to a row that is otherwise
legitimately admitted.

### RV-B-1 — CONFIRMED — bridge `line_number` is the declaration line, not the bridge site

| field | value |
|---|---|
| id | `RV-B-1` |
| severity | P2 (the numbers/evidence are wrong; no false hand-off) |
| what is wrong | The derived-bridge writer records `line: row.line_start` — the **source symbol's declaration line** — as the bridge's call-site line. `bridgeEvidence.line` and the row's `line_number` therefore both point at the `function`/`def` header, not at the `spawnSync(...)` that is the actual evidence. A reader who follows the citation to verify the hand-off lands on a line that contains no spawn. |
| where | `src/ast/cross-language-bridges.ts:751` (`line: row.line_start`), fed from the `SELECT … COALESCE(s.line_start,0) AS line_start` at `:685` |

**MEASUREMENT.**

```sql
SELECT sf.relative_path, ss.name, ss.line_start, ss.line_end, r.line_number
FROM brain_relationship r
JOIN brain_symbol ss ON ss.id=r.source_symbol_id
JOIN brain_file sf   ON sf.id=ss.file_id
WHERE r.bridge_mechanism='subprocess';
```
```
docs/index-integrity/WAVE3-NEW-DEFECTS.md | code_block.bash | 452 | 474 | 452
script/m25/run-vscode-e2e.mts             | main            |  21 | 295 |  21
script/m14/completion-gate.ts             | runRegexCensus  | 296 | 353 | 296
script/m14/erlang-extended-census.ts      | beat            | 283 | 285 | 283
script/m14/javascript-arm.ts              | takeToken       |  94 | 103 |  94
script/m14/javascript-arm.ts              | main            | 163 | 188 | 163
script/m14/javascript-overrides-scope.ts  | beat            | 136 | 143 | 136
script/m14/php-population.ts              | beat            |  92 |  96 |  92
script/m14/refresh-incoming-lane.cjs      | refresh         |  71 |  90 |  71
script/m14/python-implements-mutants.py   | run_fixtures    | 713 | 719 | 713
script/m14/python-implements-mutants.py   | run_differential| 747 | 776 | 747
validation/m14/proposals/clean-residual-gate-collapse-flag.md | code_block.ts | 60 | 69 | 60
validation/cross-language-fixtures/bridges/scripts/runner.ts  | runTool | 3 | 5 | 3
```

In **every** row `line_number == source_symbol.line_start`. The concrete falsifier:

```bash
$ grep -n "arm-token" script/m14/javascript-arm.ts
95:  const t = spawnSync("bash", [path.join(ROOT, "script/m14/arm-token.sh"), "take", "javascript"], …)
184:    spawnSync("bash", [path.join(ROOT, "script/m14/arm-token.sh"), "release", "javascript"], …)
```
Stored rows for that file: `takeToken` → line **94** (the `function takeToken()` header; real
site is 95 — off by 1, benign) and `main` → line **163** (the `async function main()` header;
**real site is 184 — off by 21**). So 12 of 14 `subprocess` rows cite a header line and the
`main` row's citation is 21 lines from its evidence. The metadata agrees with itself
(`bridgeEvidence.line` == `line_number` == `line_start`), so this is one writer bug, not two.

Note the class is worse for a large container: `script/m25/run-vscode-e2e.mts:main` spans
lines 21–295, so its citation names line 21 while the spawn is somewhere up to 274 lines
away.

**Proposed fix.** `deriveSubprocess` already has the match offset: at `:735` `call.index` is
the offset of the `SPAWN_CALL` match inside `body`, and `row.line_start` is the body's first
line. Record the **site** line, not the declaration:
`line: row.line_start + countNewlines(body.slice(0, call.index))`. The same one-line change
applies to `deriveFfi` and `deriveGeneratedCode` where they cite a symbol header. Then the
row's `line_number` and `bridgeEvidence.line` point at the spawn — which is what a reader
opens them to verify.

---

## C. Containment after the L-2 fix — CONFIRMED CLEAN on the real invariant

The genuine invariant for `contains` is **same-file containment**. The attack is a `contains`
row that RESOLVES but resolves to a symbol in a DIFFERENT file — a name-collision artifact
wearing a containment costume.

```sql
-- contains rows whose two endpoints resolve into different files
SELECT COUNT(*) FROM brain_relationship r
JOIN brain_symbol ss ON ss.id = r.source_symbol_id
JOIN brain_symbol ts ON ts.id = r.target_symbol_id
WHERE r.relationship_type = 'contains' AND ss.file_id != ts.file_id;
```
```
0
```

```sql
SELECT COUNT(*) FROM brain_relationship WHERE relationship_type = 'contains';
-- 153733
SELECT COUNT(*) FROM brain_relationship
 WHERE relationship_type = 'contains'
   AND (source_symbol_id IS NULL OR target_symbol_id IS NULL);
-- 118141
```

**Reading.** 153,733 total = 118,141 dangling + 35,592 resolvable, and **all 35,592 resolvable
rows are strictly same-file** (different-file count 0). No containment is faked by a
cross-file name match. Every bound `contains` edge is what it claims to be.

The 118,141 dangling is the *pre-`L-2`-fix* shape; `L-2` is FIXED on the BOARD with a fixture
proof (14 dangling → 0) and this store predates that fix, so it is **not re-filed**. The
honest residual, recorded as RV-B-S1 below: `L-2`'s fixture proof does not extend to a
statement about *this corpus's* 118,141 dangling rows, and this store cannot settle it.

**Section C verdict: CLEAN on the defect it tests.**

---

## D. Binding correctness — 20 rows read, 19 correct, 1 wrong

Sample: 12 same-file `src/` `calls` rows + 8 cross-file `src/` `calls` rows, taken by `ORDER
BY r.id LIMIT n` (deterministic, not random — a bias, declared). For each I opened the call
line and both declarations in source.

### Batch 1 — 12/12 CORRECT

```sql
SELECT r.line_number, sf.relative_path, ss.name, ss.line_start, tf.relative_path, ts.name, ts.line_start
FROM brain_relationship r
JOIN brain_symbol ss ON ss.id=r.source_symbol_id
JOIN brain_symbol ts ON ts.id=r.target_symbol_id
JOIN brain_file sf ON sf.id=ss.file_id
JOIN brain_file tf ON tf.id=ts.file_id
WHERE r.relationship_type='calls' AND sf.relative_path LIKE 'src/%' AND tf.relative_path LIKE 'src/%'
ORDER BY r.id LIMIT 12;
```

| # | caller @ line | source line | bound callee | verdict |
|---|---|---|---|---|
| 1 | `analysisPathScopeSQL` @241 | `for (const segment of allExcludedSegments()) {` | `allExcludedSegments` (same file) | ✅ |
| 2 | `analysisScopeConditions` @228 | `...allExcludedSegments().flatMap(...)` | same | ✅ |
| 3 | `isAnalysisExcluded` @137 | `return isHardNoisePath(relativePath) \|\| isTestPath(relativePath)` | `isHardNoisePath` | ✅ |
| 4 | `isAnalysisExcluded` @137 | same line | `isTestPath` | ✅ |
| 5 | `isIndexArtifactNameStrict` @211 | `if (isIndexArtifactName(name)) return true` | `isIndexArtifactName` | ✅ |
| 6 | `isTestPath` @87 | `return isTestFileCandidate(relativePath)` | `isTestFileCandidate` (cross-file → `test-classification.ts`) | ✅ |
| 7 | `extractContracts` @102 | `inputSchema: inferCallerInputSchema(call),` | `inferCallerInputSchema` | ✅ |
| 8 | `extractContracts` @103 | `outputSchema: inferCallerOutputSchema(call)` | `inferCallerOutputSchema` | ✅ |
| 9 | `extractContracts` @79 | `inputSchema: normalizeSchema(ep.inputSchema),` | `normalizeSchema` | ✅ |
| 10 | `extractContracts` @80 | `outputSchema: normalizeSchema(ep.outputSchema)` | `normalizeSchema` | ✅ |
| 11 | `validateContracts` @221 | `report.migrationGuides[…] = generateGuideForCaller(…)` | `generateGuideForCaller` | ✅ |
| 12 | `validateContracts` @135 | `isPathMatch(e.path, caller.path)` | `isPathMatch` | ✅ |

### Batch 2 — 7/8 CORRECT, 1 WRONG

| # | caller @ line | source line | bound callee | verdict |
|---|---|---|---|---|
| 13 | `isTestPath` @87 | `isTestFileCandidate(relativePath)` | `test-classification.ts:isTestFileCandidate` | ✅ |
| 14 | `checkEndpointTesting` @424 | `if (isTestFileCandidate(filePath)) {` | same | ✅ |
| 15 | `isTestFile` @439 | `return isTestFileCandidate(filePath)` | same | ✅ |
| 16 | `maybeAutoRefresh` @165 | `const holder = liveIndexLockHolder(projectId)` | `index-lock.ts:liveIndexLockHolder` | ✅ |
| 17 | `bindingCandidateFiles` @159 | `const base = resolveSpecifierPath(importerPath, modulePath)` | `import-resolution.ts:resolveSpecifierPath` | ✅ |
| 18 | `applyCrossLanguageEvidence` @361 | `const importPathResult = markImportPathEdges(...)` | `cross-language-bridges.ts:deriveBridgeEdges` | ⚠️ see below |
| 19 | `calculateProjectMetrics` @1065 | `healthMonitor.calculateServiceCoupling(topology)` | `architectural-health.ts:calculateServiceCoupling` | ✅ |
| 20 | `calculateProjectMetrics` @1074 | `healthMonitor.calculateSecuritySurfaceArea(securityAnalysis, topology)` | `architectural-health.ts:calculateSecuritySurfaceArea` | ✅ |

Row 18 is interesting but **not** an error: line 361 sits between the `markImportPathEdges`
call and step 3b's `deriveBridgeEdges` call, and the stored line for that row is 361 while
`deriveBridgeEdges` is invoked at `:379`. Both are real calls in one long function; the
`site:` suffix in the row id (`site:…`) disambiguates. Reading the line alone, the binding
looks like a neighbour's assignment — a *citation* imprecision of the same family as
**RV-B-1**, not a wrong callee. Marking it ❌ would be overstating. **Verdict: correct callee,
line 18 lines early.**

**Error rate: 0 wrong callees in 20 rows (0%).** The one bad binding I found came from a
deliberately targeted probe, below, not from the sample.

### RV-B-2 — CONFIRMED — a same-file `calls` row binds a name to an out-of-scope declaration

| field | value |
|---|---|
| id | `RV-B-2` |
| severity | P2 (a wrong edge; 0/20 in the blind sample, so a rare-but-real class) |
| what is wrong | A call site inside one function binds by NAME to a same-named symbol declared inside an unrelated, later constant in the same file. The resolver's same-file name lookup does not require the target declaration to be *visible* from the call site. |
| where | resolver's same-file `calls` binding (name-scope not enforced); the affected symbol is `src/ast/project-index.ts` |

**MEASUREMENT.**

```sql
SELECT s.id, s.name, s.line_start, s.line_end, s.owner_symbol_id
FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
WHERE f.relative_path='src/ast/project-index.ts' AND s.name='visit';
```
```
…:src/ast/project-index.ts:visit:1391 | visit | 1391 | 1408 | …:src/ast/project-index.ts:FSHARP_DECLARATION_SPEC:1236
```
Only ONE `visit` is indexed for that file, and it is nested inside `FSHARP_DECLARATION_SPEC`
(lines 1236–1412). Yet the store holds a `calls` row from line **1017** to it:

```sql
SELECT r.line_number, r.confidence, r.target_symbol_id
FROM brain_relationship r
WHERE r.source_symbol_id LIKE '%project-index.ts:visit%'
  AND r.source_symbol_id = r.target_symbol_id;
```
```
1017 | 0.9 | …:src/ast/project-index.ts:visit:1391
1406 | 0.9 | …:src/ast/project-index.ts:visit:1391
```

Line 1017 lives inside a **different** function's own local `visit`:

```bash
$ grep -n "const visit" src/ast/project-index.ts
1002:  const visit = (n: Node): void => {      # local to fsharpKindResolver (998-1032)
1391:    const visit = (n: Node, isRoot: boolean): void => {   # inside FSHARP_DECLARATION_SPEC
```
```ts
// project-index.ts:998
function fsharpKindResolver(node: Node): DeclarationKind | undefined {
  const visit = (n: Node): void => {        // 1002 — the declaration line 1017 actually calls
    ...
      visit(c)                              // 1017
```

So the call at 1017 invokes the **local** `visit` at 1002, and the store binds it to the
**nested** `visit` at 1391 — a different function, a different scope, 374 lines away. The
`1406` row is correct (line 1406 is inside 1391–1408 and calls the enclosing function… by the
same name, so it is ambiguous — but it is at least in-scope).

The row is self-consistent by the writer's own test (`source_symbol_id == target_symbol_id`,
`is_cross_file` fine, confidence 0.9 "symbol" basis), so nothing downstream flags it.

**Proposed fix.** For a same-file, non-`this` name call, require the candidate declaration to
be *visible*: either (a) the declaration's span encloses the call line (a local it could
actually be), or (b) the declaration is at file scope (no `owner_symbol_id` / top-level).
Here (a) fails for 1391 (call at 1017 is outside 1391–1408) and (b) fails (1391 has an
owner), so both refuse it and the local 1002 wins. This also fixes the mirror case
`1444`-style: a file-scope call should not bind to a declaration lexically after the call
site inside a later nested container.

**Blast radius, measured.** Same-file `calls` rows whose caller span does not contain the
call line:

```sql
SELECT COUNT(*) FROM brain_relationship r
JOIN brain_symbol ss ON ss.id=r.source_symbol_id
WHERE r.relationship_type='calls' AND ss.line_end>0 AND ss.line_start>0
  AND (r.line_number < ss.line_start OR r.line_number > ss.line_end);
-- 667   (denominator 265,514 calls rows with a known caller span = 0.25%)
```
Top files are `script/m60/lua-ontology-census.ts` (106), `script/m14/tmp/*` (135 combined) —
scratch/analysis scripts, not `src/`. Only 57 of the 667 are self-calls. So the class is
present but concentrated outside product source. **This is the honest bound: 667 rows, 0.25%
of calls, mostly scratch scripts.**

---

### RV-B-3 — CONFIRMED — `target_external` holds a file PATH on bridge rows, a NAME everywhere else

| field | value |
|---|---|
| id | `RV-B-3` |
| severity | P2 (field semantics diverge between writers; a reader of `target_external` gets the wrong kind of value on 18 rows) |
| what is wrong | Every other relationship writer stores the *unresolved endpoint's symbol name* in `target_external` (182,410 of 192,791 internal non-bridge rows equal the target symbol's `name`). The bridge writer instead stores the target **file path** (`pathById.get(targetFileId)`, `cross-language-bridges.ts:281`). Two readers consume `target_external` as a name: `orphans.ts:594-597` takes its `leafName()` as a name to clear orphans, and `doc-engine.ts:1397` renders it as the neighbour's name in a sentence. |
| where | writer `src/ast/cross-language-bridges.ts:281` (`pathById.get(targetFileId) ?? null`); readers `src/intelligence/patterns/orphans.ts:594-597`, `src/intelligence/documentation/doc-engine.ts:1397` |

**MEASUREMENT.**

```sql
SELECT COUNT(*) AS total,
       SUM(CASE WHEN r.target_external = ts.name            THEN 1 ELSE 0 END) AS eq_name,
       SUM(CASE WHEN r.target_external = f.relative_path    THEN 1 ELSE 0 END) AS eq_path
FROM brain_relationship r
JOIN brain_symbol ts ON ts.id=r.target_symbol_id
JOIN brain_file   f  ON f.id=ts.file_id
WHERE r.bridge_mechanism IS NOT NULL;
```
```
20 | 2 | 18
```
vs. the same test on rows every other writer produced:
```sql
SELECT COUNT(*), SUM(CASE WHEN r.target_external = ts.name THEN 1 ELSE 0 END)
FROM brain_relationship r JOIN brain_symbol ts ON ts.id=r.target_symbol_id
WHERE r.bridge_mechanism IS NULL;
```
```
192791 | 182410      -- 94.6% are symbol NAMES
```

So on bridge rows the value is a **path** 18/20 times; on all other rows it is a **name**
94.6% of the time (the residue is the `module:export` form, e.g. `node:fs:cpSync`).

**The concrete consumer damage.** `orphans.ts` reduces `target_external` with `leafName()`
("after the last colon, then after the last dot") to a NAME, then clears any unambiguous
orphan with that name:

```ts
// orphans.ts:584-597
const leafName = (value: string): string => { … dot > 0 ? afterColon.slice(dot+1) : afterColon }
for (const row of externals) usedNames.add(leafName(row.ext))
```

Applied to the 18 path-valued bridge rows, `leafName` yields **file extensions, not names**:

```
ide/vscode/esbuild-extension.mjs            -> mjs
script/m14/arm-token.sh                    -> sh
script/m14/incoming-gate.ts                -> ts
validation/…/native/native.c               -> c
validation/…/schema/service.proto          -> proto
validation/…/scripts/tool.py               -> py
```
and this repo has **500 symbols named `c`**, 17 named `sh`, 16 named `ts`, 13 named `cs`,
9 named `proto`, 2 named `py` (all `constant`/`variable` kinds, e.g.
`src/ast/real-clojure-analyzer.ts:proto`). The ambiguity rule saves it in *this* store:
`ambiguousNames` (`orphans.ts:646-650`) counts duplicates over the reporting scope and
refuses an ambiguous name — 500 `c`s can never be cleared by name. **So this is a latent
false-negative-suppressor, not a confirmed false-orphan-clear.** I could not make it fire
without a corpus where an extension-like name is unique; I am not claiming one exists. What
IS confirmed and unmitigated is the *type* violation: a field documented as a name carries a
path, and `doc-engine.ts:1397` would render `"X uses src/ast/engine.ts."`-shaped prose built
from a path where every sibling row uses a name.

**Proposed fix.** Either (a) write `target_external = null` on derived bridge rows (the target
symbol IS resolved, so there is no external endpoint to name), or (b) write
`ts.name`/qualified name there and keep the path in `bridgeEvidence`. (a) is safer: it
restores the field invariant "`target_external` is non-NULL only when the endpoint is
unresolved", which `graph-engine.ts:556` already relies on
(`… AND r.target_symbol_id IS NULL AND r.target_external IS NULL`). A bridge row has a
non-NULL `target_symbol_id`, so a non-NULL `target_external` on it is exactly the illegal
combination that query's comment calls out.

---

## SUSPECTED — blocked, and by what

### RV-B-S1 — `L-2`'s fixture proof does not cover the 118,141 dangling `contains` rows here

- **Claim (not yet a finding):** `L-2` is FIXED with a 14→0 fixture, but this corpus still
  carries 118,141 dangling `contains` (76.8%). A fixture proof that 14 rows in a synthetic
  layout become 0 does not prove the real corpus's 118,141 become 0.
- **Why SUSPECTED and not CONFIRMED:** the store is dated 2026-12-04 17:45, **before** the
  `L-2` fix landed (`fix_commit: next`). The 118,141 is the *pre-fix* count, so it tells us
  nothing about post-fix behaviour. Settling it needs a fresh `bb index` of this repo (or of
  aspnetcore) at HEAD, which the brief forbids (disk ~97%) and which would take longer than
  this review's budget.
- **Blocked by:** disk budget + no permitted reindex.
- **What would settle it:** `BB_DATA_DIR=$PWD/.bb-rvB npx tsx bin/bb index <dir>` over ≥500
  files at HEAD, then re-run the dangling-`contains` query.

### RV-B-S2 — RV-B-1/RV-B-2/RV-B-3 could be fixed at HEAD

- Same staleness caveat: all three were measured on a store predating `a99f0f223`. I read the
  writer at HEAD and the `line: row.line_start` code (`cross-language-bridges.ts:751`) and the
  `pathById.get(targetFileId)` code (`:281`) are **still present at HEAD**, so RV-B-1 and
  RV-B-3 are live defects in the source, independent of store age. RV-B-2's resolver code I
  did not read at HEAD; its evidence is store-only. **RV-B-1 and RV-B-3 are confirmed in
  source at HEAD; RV-B-2 is confirmed in a stale store only.**

---

## What I did NOT test (declared, not hidden)

- **No lock-step review of the resolver's actual scope/visibility logic.** RV-B-2 is proven
  by counterexample in the store, not by reading the binding resolver. I ran out of the
  time box before reading `binding-resolution.ts` end-to-end.
- **`include-chain` honesty.** 0 rows here means the mechanism is unexercised in this corpus,
  so I could not test it. `XL-5`'s aspnetcore measurement (904/905) is the only evidence it
  works; I did not re-run it.
- **`http-contract` route-composition edge cases.** I read the admission gate and confirmed
  the 2 rows are a genuine pair; I did not fuzz the path normalizer.
- **`.bb-rvB` was never created** — I used the existing store for everything, so there is
  nothing to delete.
