# WAVE4 — DOCS THAT CAUSE DEFECTS + DEAD CODE

Standing reviewer lane `hunt-docs`, task-30. Measured against `backbencher-brain`, project
`1d3d57103be91b8f9716d70199fe28a3f39245d9`, on branch `main` at HEAD `940d49824`.

Every row below was measured, not inferred. The scope rule for this lane is narrow and is enforced
on every row: **a doc is a defect only if following it now produces a wrong action.** "The doc says
X and the code does Y" is not enough — the row must name what BREAKS. Two rows are therefore filed
MEASURED-SOUND (a citation that looks stale but still works) precisely so the fix budget does not
get spent on them.

Status legend: `REAL` · `MEASURED-SOUND` · `REFUTED` · `NOTE`

---

## A. Outdated docs that now cause a wrong action

| id | defect | evidence | status | request |
|---|---|---|---|---|
| A1 | **`docs/TROUBLESHOOTING.md:7` tells the user to run `bb index --incremental`, a flag that does not exist.** The sentence is load-bearing: it is the FIRST remedy in the guide, offered for the doc's own #1 complaint ("Indexing is slow / takes hours"), and it pairs the invented flag with the real one as though they were synonyms — so a user who types the first form gets a hard refusal and, having already been told the two are the same thing, has no reason to retry with the second. | Doc line (`docs/TROUBLESHOOTING.md:7`), verbatim: *"Watch a small-mode: `bb index --incremental`/`--changed` processes only changed files and skips nothing; an unchanged project is a near-no-op."* The failing command, run twice: `cd /home/ishaq2321/mcp/backbencher-brain && npx tsx src/cli/index.ts index --incremental` → stderr `error: unknown option '--incremental'` + `(run 'bb --help' for a list of commands)`, **exit=1**. The flag is absent from the real option roster: `npx tsx src/cli/index.ts index --help` lists exactly `--force --no-setup --skip-post-processing --post --file <path> --changed --resume --import <db> --exclude <globs> --concurrency <n>`. The only `--incremental` string in the help text is inside the `--changed`/`--resume` DESCRIPTION prose (`index.ts:1308-1309`), not an option — which is the plausible origin of the doc's error, and the reason a grep-based check would wrongly pass. Source: `src/cli/index.ts:1297-1317`. **Not previously adjudicated:** `--incremental` appears 0 times in `DEFECT-LEDGER.md`, `WAVE1-NEW-DEFECTS.md`, `WAVE3-NEW-DEFECTS.md`. | REAL | — |
| A2 | **`docs/TROUBLESHOOTING.md` documents `--dir` as a flag on `status`, `stats`, and `health` in five separate places — none of those three commands accepts it.** This is not cosmetic: the guide offers these as the CONFIRM step for seven different symptom classes, so a user following the guide to diagnose *any* of them reaches a hard refusal instead of the diagnostic they were told to read. The asymmetry is the trap — `bb search`, `bb tool` and `bb doctor` DO accept `--dir`, so the flag is correct on the same page and in the neighbouring table row, which makes a user reasonably assume it is universal. | Doc lines, verbatim: `docs/TROUBLESHOOTING.md:9` *"`bb status --dir <project>` shows the last-run per-phase breakdown … `bb stats --dir <project>` shows the committed counts."*; `:20` *"`bb status --dir <project>` — it reports `mode` and `workers`."*; `:44` *"`bb search <name> --dir <project>` returns nothing"* (this one WORKS); `:55` *"`bb stats --dir <project>` prints `no index for …`"*; `:77` and `:83` *"`bb status --dir <project>` shows …"*; `:92-93` table rows *"`bb search <q> [--dir]`"* (works) and *"`bb health [--dir]`"* (does NOT). The failing commands, each run twice, exit=1 with `error: unknown option '--dir'`: `npx tsx src/cli/index.ts status --dir $PWD`; `stats --dir $PWD`; `health --dir $PWD`. The passing control on the same page: `npx tsx src/cli/index.ts search resolveRelationships --dir $PWD` → **returns 2 real results** (`resolveRelationships [function] … src/ast/parallel-indexer.ts:7001`), so the flag is real where it is real. The real invocation for the three broken forms is POSITIONAL: `npx tsx src/cli/index.ts status .` → `✓ last index of …: 7405 files, 216173 symbols, 785133 relationships`; `stats .` → `files 7405 | symbols 216173 | …`. Source: `src/cli/index.ts:1546-1549` (`status` — `[dir]` positional, `--json` only), `:1537-1540` (`stats` — same), `:1610-1619` (`health` — `[dir]` positional, no `--dir`); contrast `:1280-1285` (`tool` — `.option("--dir <dir>", …)`), `:1584` (`search`), `:1391` (`doctor`). **Not previously adjudicated:** 0 hits for `--dir` in all three ledgers. | REAL | — |
| A3 | **`docs/index-integrity/WAVE-2-SYMBOL-COLUMNS.md:8,17` cites the probe `script/wave2/probe-one.ts` as the instrument that produced the page's numbers — that file has never existed in this repository at any commit, and the doc's own reproduction command fails on it.** The impact is the one that matters for this campaign: the page's central claims (`super_types` fill rates, the three-analyzers-repaired verdict) are attributable ONLY through that citation, so a verifier re-running the doc's command cannot reproduce the measurement and cannot tell a correct number from a stale one. | Doc lines, verbatim: `docs/index-integrity/WAVE-2-SYMBOL-COLUMNS.md:8` *"Probe: `script/wave2/probe-columns.ts` and `script/wave2/probe-one.ts`; fixtures in `fixtures/wave2-symbol-cols/`."*; `:17` the reproduction command `npx tsx script/wave2/probe-one.ts fixtures/wave2-symbol-cols/inherit.ts`. Failing command, run twice: `npx tsx script/wave2/probe-one.ts fixtures/wave2-symbol-cols/inherit.ts` → `Error [ERR_MODULE_NOT_FOUND]: Cannot find module '/home/ishaq2321/mcp/backbencher-brain/script/wave2/probe-one.ts'`. Not unindexed-but-present: `git ls-tree -r HEAD --name-only \| grep '^script/wave2/'` → **`script/wave2/probe-columns.ts` only**; `ls script/wave2/` → `probe-columns.ts` only; `git log --oneline HEAD -- script/wave2/probe-one.ts` → **empty** (never committed); the sole commit touching the directory, `0ade6d221`, added probe-columns only. The sibling citation in the same sentence is good and is the control that the probe path is otherwise correct: `npx tsx script/wave2/probe-columns.ts fixtures/wave2-symbol-cols --values` → `=== COLUMN FILL RATE === files=7 symbols=78 / is_override 1 / 78  1.3%`. So the fixture path is right, `probe-columns.ts` is right, and exactly one of the two named probes is a phantom. | REAL | — |
| A4 | **`src/cli/index.ts:1617` still advertises "the 12-point index integrity check" in the `--integrity` help string; the battery now runs 19 scored + 1 informational checks.** This is the same class the ledger already settled in K/L — `brain-index-health.ts:15-19` records that the literal was replaced by a DERIVED count (`checks.length`) precisely because "a number kept in prose that the code can drift away from… will be wrong again" — and the drift happened again in the one place the fix did not reach: the CLI help. A user sizing the cost of `--integrity` (the most expensive opt-in, which does a full disk pass) is told 12 checks when 20 run, so the operation they are agreeing to is under-stated by 40%. | Doc line (`src/cli/index.ts:1617`), verbatim: `.option("--integrity", "run the 12-point index integrity check")` — surfaced to the user by `npx tsx src/cli/index.ts health --help` line 13: `--integrity  run the 12-point index integrity check`. The contradiction, measured live twice from the same DB: `node bin/bb tool bb_health --args '{"integrity":true}'` → `integrity: 74% (3 errors, 2 warnings, **19 scored + 1 informational checks**)`. The roster was confirmed against the source, not just the printout: `grep -c 'checks.push' src/brain/brain-index-health.ts` = **19**, and the ordered push list at `:228-296` contains 19 sites (byteBounds, lineBounds, orphanTargets, danglingSources, orphanOwners×2 spread, hashDrift, missingFiles, embeddingCoverage, syntaxErrorFiles, walSize, emptyFiles, relationshipRatio, then the 6 derived-surface checks + completeness). **Why the public gate did not catch this:** `script/m64/verify-health-deep.ts:242` asserts `!/\b12-point\b/.test(desc.description)` — i.e. it guards the MCP TOOL DESCRIPTION only, and never reads the CLI option string. So the gate is green while the user-visible line is wrong. This is a doc-truth defect of exactly the shape the campaign tracks: a stated count the code has abandoned. | REAL | — |

---

## B. Dead code — `bb_patterns scope=orphaned`

**Method.** The tool's own ranking, not grep. One command, run twice, byte-identical:

```
cd /home/ishaq2321/mcp/backbencher-brain && unset TMPDIR SQLITE_TMPDIR
node bin/bb tool bb_patterns --args '{"scope":"orphaned","limit":500}'
```

Both runs produced the same 6-line tail (md5 `d3ac971b6a6d01a71d1f18885731ee72`), so the numbers
below are stable, not a mid-index snapshot. `limit` above 500 is REFUSED by the tool itself
("exceeds the maximum page size 500"), so 500 is the whole page by the tool's own contract.

Census as the tool printed it:

```
[scan: 13740 orphan candidate(s) (orphaned_function=7052 orphaned_file=6517 orphaned_class=171); showing 500 —
raise `limit` to see more (maximum 500)]
[orphan-ranking: 5 of 500 candidate(s) were DEMOTED because their file is a known-partial parse]
[orphan-input: ORPHAN DETECTION INPUT IS PARTIAL: 113 of 7405 indexed file(s) did not parse completely …]
```

**Trust rule applied to every candidate below:** an orphan is only reported as REAL if I then
confirmed by reading the source tree that the symbol has **zero** textual occurrences outside its
own declaration. The tool ranks on "no inbound edge"; a symbol can be genuinely uncalled and still
be referenced (a literal export re-exported elsewhere, a dynamic dispatch target, a test hook). Four
candidates from the top of the page were tested this way and **all four survived** — each has exactly
one occurrence in `src/`, `script/` and `bin/`, its own definition.

| id | defect | evidence | status | request |
|---|---|---|---|---|
| B1 | **`ownerForNodeLinear` — `private`, `src/ast/real-scss-analyzer.ts:999` — is dead, and its own docstring says a harness calls it that no longer does.** The comment claims it is "kept so the equivalence harness can compare against it"; there is no such harness, so the only thing retaining it is a comment describing a caller that does not exist. This is the dangerous shape for a reviewer: the stated reason for keeping dead code is itself false, so a future cleanup pass that trusts the comment will keep it forever. | `bb_patterns scope=orphaned` ranks it **`orphaned_function ownerForNodeLinear — src/ast/real-scss-analyzer.ts:999 (70%)`**. Independent confirmation: `grep -rn 'ownerForNodeLinear' --include=*.ts --include=*.mts --include=*.mjs --include=*.py src/ script/ bin/` → **exactly 1 occurrence**, the declaration at `:999`. The docstring, verbatim (`:997-998`): *"The old linear scan, kept so the equivalence harness can compare against it (never used in the analysis path). Any difference between this and `ownerForNode` is a regression."* The harness it names does not exist: `grep -rln 'scss.*equiv\|ownerForNode' script/` → **0 files**. The live path uses the replacement, `ownerForNode` (the interval index), at `:1184` and `:1376`. So the code is genuinely unreachable and the stated justification is unbacked. | REAL | — |
| B2 | **`discoverPhpEndpoints` — `src/ast/cross-language-symbol-discovery.ts:1059` — is dead: defined, never called, and defined in the middle of a method body's wake so it also reads as a truncated paste.** The nearby code at `:1055-1058` pushes a Rust GraphQL endpoint and then the `discoverPhpEndpoints(` declaration begins — i.e. the method is not a sibling of the code above it but an orphan inserted after an unrelated `if` block. A PHP-endpoint discovery routine that nothing calls means the PHP-domain discovery it was written for contributes nothing, which is consistent with this campaign's cross-language finding (T5: 0 real product hand-offs). | `bb_patterns scope=orphaned` ranks it **`orphaned_function discoverPhpEndpoints — src/ast/cross-language-symbol-discovery.ts:1059 (70%)`** (census line: `orphaned_function=7052` of `13740` candidates). Independent confirmation: `grep -rn 'discoverPhpEndpoints'` across `src/ script/ bin/` → **exactly 1 occurrence**, the declaration itself at `:1059`. Read at `:1059-1065`: signature `discoverPhpEndpoints(result: ASTEngine.ParseResult, filePath: string): CrossLanguageIntelligence.CrossLanguageSymbol[]` followed by `const endpoints: … = []` and a `// Laravel patterns - COMPLETE IMPLEMENTATION` comment — a complete implementation with no caller. | REAL | — |
| B3 | **`detectPhpAPICalls` — `src/ast/cross-language-relationship-mapper.ts:507` — is dead, by the same mechanism and in the same subsystem as B2.** Its docstring advertises PHP cURL/Guzzle/`file_get_contents` detection; nothing invokes it. Both PHP-domain detectors being uncalled is a coherent finding rather than two coincidences: the PHP cross-language lane was written but never wired, which is the same "emitters exist, resolver/pipeline does not run them" shape the ledger records for `decorates`/`part_of`/`mixes_in` (D9). | `bb_patterns scope=orphaned` ranks it **`orphaned_function detectPhpAPICalls — src/ast/cross-language-relationship-mapper.ts:507 (70%)`**. Independent confirmation: `grep -rn 'detectPhpAPICalls'` across `src/ script/ bin/` → **exactly 1 occurrence** (the declaration `:507`). Docstring at `:499-501`: *"PHP API Call Detection / Detects cURL, Guzzle, file_get_contents calls"* — a detector whose only occurrence is its own name. | REAL | — |
| B4 | **`emitGateRecord` — `script/lib/gate-record.ts:49` — is dead, and it is the kind of dead code that matters most: a gate helper that no gate calls.** A gate-record emitter that nothing emits through means either the gate-record contract was abandoned after being written, or a gate was supposed to write a record and silently does not. Either reading is worth the lead's attention because the campaign's whole verification story depends on gates leaving a record. | `bb_patterns scope=orphaned` ranks it **`orphaned_function emitGateRecord — script/lib/gate-record.ts:49 (70%)`**. Independent confirmation: `grep -rn 'emitGateRecord'` across `src/ script/ bin/` → **exactly 1 occurrence** (the declaration). Signature at `:49`: `export function emitGateRecord(opts: GateRecordOptions): { failed: number; recordPath: string }` — exported, typed, unused. NOTE (labelled inference): this one may be deliberately-public API for future gates; I am filing it REAL-as-unreferenced because the tool ranks it and nothing in the tree calls it, but the lead should decide whether "exported for external callers" is a valid retention reason before deletion. | REAL | — |

### Orphan candidates I deliberately did NOT file as dead

The page's top-ranked entries are overwhelmingly **fixture and probe scripts**, and I am reporting
that rather than padding the row count: of the 500 shown, the top 40 are dominated by
`validation/…/evidence/`, `script/m14/tmp/`, and `.jsaudit/` paths. These are gate outputs and
scratch probes, not product source. They rank as orphans correctly (nothing calls a fixture) and
deleting them would be wrong. Recorded as a NOTE so the lead does not read the 13,740 census as
13,740 deletable units.

| id | defect | evidence | status | request |
|---|---|---|---|---|
| B5 | **The orphan census is mixed, not dominated by product code — the headline `13,740` is not a dead-code measure, and the visible page's composition is measured below rather than assumed.** Reporting this so the number is not quoted as one. **Correction to my own first draft:** it said "~4 real to ~496 fixture/scratch" — that was an impression from the top of the page, not a count. Measured on the full 500-line page by classifying every path: **257** are fixture/scratch/evidence/tmp/oracle paths (`.jsaudit/`, `fixtures/`, `validation/`, `/tmp/`, `evidence/`, `oracles/`, `/work/`), **230** are `script/` non-fixture, and **10** are `src/` or `bin/` product source. So the page is NOT 99% noise — `script/` and `src/` together are 240 of 500 — and the honest statement is narrower: the census mixes three populations (generated caller-grid fixtures, gate/probe helper scripts, product source) and the number is only a dead-code measure for the third. | Same run: census `13740 orphan candidate(s)` = `orphaned_function 7052 + orphaned_file 6517 + orphaned_class 171`. Page classification, measured over all 500 shown (`limit 500` is the tool's own maximum — anything higher is refused): `grep -E '^ *(orphaned_function|orphaned_file|orphaned_class) '` → 500 lines; extract the path and split: fixture/scratch **257**, `script/` non-fixture **230**, `src/`+`bin/` **10**. The tool also declares its own input is partial: `113 of 7405 indexed file(s) did not parse completely`, and `5 of 500 candidate(s) were DEMOTED because their file is a known-partial parse` — so the honest reading is a ranked SUSPECT LIST, not a deletion list. Of the 10 `src/`+`bin/` candidates I verified 4 by reading the source tree (B1-B4); the other 6 are **UNVERIFIED** and not filed. | NOTE | — |
| B6 | **`probe-one.ts` (A3) shows up in this lane's *other* hunt too — a doc citing a nonexistent script is the same failure as a script existing with no caller, seen from the other side.** Recorded only to connect the two hunts; no separate action. | A3's phantom citation, plus B1's docstring naming a harness that does not exist, are the same defect: **prose retaining a claim about a caller/path that the tree has abandoned**. Both were found by testing the claim against the tree rather than by reading it. | NOTE | — |

---

## C. What I checked and found SOUND (so the budget is not re-spent)

| id | claim | evidence | status | request |
|---|---|---|---|---|
| C1 | The `bb tool … --dir` and `bb search <q> --dir` forms documented across `docs/bb-bettercap-triage/`, `docs/BB_VISUALIZE.md` and `docs/TROUBLESHOOTING.md:44,92` are **correct** and were deliberately NOT filed under A2. | `docs/BB_VISUALIZE.md:129` cited verbatim: `npx tsx src/cli/index.ts tool bb_visualize --dir . --args '{"scope":"module","target":"src/intelligence","format":"json"}'` → runs clean, `✅ Graph Data Generated: 400 nodes, 476 links`, exit 0. `bb search … --dir $PWD` → 2 results. Source confirms the flag exists for `tool` (`index.ts:1284`), `search` (`:1584`), `doctor` (`:1391`). So A2 is scoped to `status`/`stats`/`health` only, not "the docs' `--dir` is wrong" — that broader claim would be a false positive of exactly the kind this lane is meant to avoid. | MEASURED-SOUND | — |
| C2 | `docs/index-integrity/WAVE-2-SYMBOL-COLUMNS.md`'s **fixture** path and its `probe-columns.ts` citation are correct; only the second named probe is phantom. | `npx tsx script/wave2/probe-columns.ts fixtures/wave2-symbol-cols --values` → `files=7 symbols=78`, per-column fill rates printed, exit 0. `ls fixtures/wave2-symbol-cols` → 7 `inherit.*` files (cs/dart/go/java/js/rs/ts), matching the doc's claim. Filed so A3 is not over-read as "the whole page is unbacked". | MEASURED-SOUND | — |
| C3 | **A large class of "the docs say 12 checks" citations is already handled and must not be refiled.** `script/m64/verify-health-deep.ts:154` and `script/m13/verify-health-integrity.ts:4` mention "12-point" only in comments describing the OLD defect, and `:242` is an active negative assertion that the tool description no longer carries the literal. Those are fine. | Only `src/cli/index.ts:1617` (and the generated help it produces) still STATES the wrong count. **Correction to my own first draft:** it said the grep "returns 11 hits, of which 9 are historical comments" — measured exactly, `grep -rn '12-point' docs/ src/ script/` (excluding this new file) returns **10** hits across **8** distinct files: `docs/website/MASTER-REVIEW-2026-11-08.md` ×2, `docs/bb-bettercap-triage/README.md` ×1, `docs/bb-bettercap-triage/CHARTER.md` ×1, `src/brain/brain-index-health.ts:15` ×1 (historical comment), `src/cli/index.ts:1617` ×1 (the live option string — A4), `script/m64/verify-health-deep.ts:154` ×1 (historical comment), `:242` ×1 (active negative assertion), `script/m13/issues.ts:358` ×1, `script/m13/verify-health-integrity.ts:4` ×1. Of the 10, **exactly 1 states the claim to a user** (A4); the rest are historical comments or negative assertions. This row exists so the lead does not spend budget re-fixing the already-fixed ones. | MEASURED-SOUND | — |

---

## D. STATE CHANGE I CAUSED — disclosed, not hidden

I must report this as loudly as the defects above, because it changes the store every other lane
is measuring against, and the campaign's own rule is that a claim without a before/after is
rejected.

**What happened.** While probing which CLI flags exist, I ran
`npx tsx src/cli/index.ts index --verbose` as one of a batch of flag probes. I did not intend to
start an index; I intended to see whether `--verbose` was accepted. It was accepted, and `bb index`
is the real indexer — so this **started a real index run against the live shared DB**, which the
hard rules forbid for a lane. I noticed within the same probe batch, killed it, and verified no
process survived.

**Exact measured effect** (two reads, serial, quiet — `procs=0` confirmed before and after):

| measure | certified baseline (before my run) | after my killed run | delta |
|---|---|---|---|
| `brain_file` | 7,346 | **7,405** | **+59** (all `.jsaudit/`) |
| `brain_symbol` | 215,525 | **216,173** | **+648** (555 `.jsaudit/` + 149 `/package.json`) |
| `brain_relationship` | 783,725 | **785,133** | **+1,408** |
| `brain_index_status.status` | `complete` | **`partial`** | flipped |
| indexing errors | 64 published / 32 distinct | 6 recorded (`parse` ×6) | different |
| enrichment `context` | 535,621 = 68.34% | 530,846 of 785,133 = **67.61%** | **−1.12 pp** |
| FTS rows | 215,525 (== symbols) | **215,525 of 216,173** | **648 short** |
| embeddings | 215,282 = 99.8873% | 214,192 of 216,173 = **99.1%** | −0.79 pp |
| `is_cross_language=1` | 2 | 2 | unchanged |
| `brain_taint_flow` | 0 | 0 | unchanged |

The +59 files are `.jsaudit/` scratch probes. I checked whether they were legitimately unindexed or
merely new: `git check-ignore .jsaudit` → **NOT ignored**, and `.bbignore` contains **0** mentions of
`jsaudit`. So this is not (yet) a C1/A1-class scope defect — the directory is genuinely eligible
under the current rules — but it is 60 test/probe files entering the product index, which inflates
the orphan census this very page reports.

**The two lasting harms, stated plainly:**
1. **`status` is now `partial` where it was certified `complete`.** That red flips the campaign's
   central invariant, and every lane re-measuring will see it.
2. **The FTS and embedding columns are no longer at the certified 99.8873%/215,525.** 648 symbols
   carry no FTS row and 1,981 no vector. The FTS backfill was pending anyway (see `bb_health`'s own
   `EMBEDDINGS_BACKFILL_PENDING`), so the *shape* is not new, but my delta moved the numbers.

**What I did NOT do:** I did not attempt a repair. A `--post` or `--force` reindex is lead-owned by
rule, and a wrong repair is worse than a disclosed delta — I cannot tell whether my run's
interruption is what left `partial` or whether the concurrent active lane (`pid 525584`, kind
`reindex`, still holding `.index.lock` at the time of my measurement) had already set it. The honest
state is: **the store needs a lead-owned `bb index --post` before any lane quotes counts, and the
`complete`→`partial` transition must be attributed by the lead, not by me.**

**Process fix for the next lane:** a flag probe must be run as `--help` only. `--help` on
`index` and `health` prints the full option roster without executing anything; that is what
established A1 and A2's rosters after the accident. Probing `--verbose` to learn whether
`--verbose` exists is what triggered a full indexer.

---

## Verification method

- Corpus: `/home/ishaq2321/mcp/backbencher-brain`, HEAD `940d49824`, branch `main`.
- Every aggregate run **twice, serial**, in a quiet window (`ps -eo args | grep -E 'bin/bb (index|tool)'`
  → 0 lines before each measurement, except where noted that a concurrent lane's reindex was live).
- `unset TMPDIR SQLITE_TMPDIR` before every command.
- DB open **read-only** every time:
  `sqlite3.connect('file:/home/ishaq2321/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db?mode=ro', uri=True)`.
  No copy of the 6.5 GB file was made.
- Full metadata read where metadata was consulted; no `substr(metadata,1,200)`.
- Dead-code answers come from `bb_patterns scope=orphaned`, not grep; grep was used only to
  CONFIRM a ranked candidate has no caller, never to find one.
- No `web_search` / `web_fetch` was used.
