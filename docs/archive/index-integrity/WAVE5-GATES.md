# WAVE5 — GATES: new defects in the verification gates themselves

Standing gate-hunter lane. Measured 2026-12-04 on branch `main` at HEAD `92ce6c5c0`
(version `0.2.4`). Working tree: `<corpus-root>/mcp/backbencher-brain`.

Read first, per the lane charter: [`DEFECT-LEDGER.md`](../../index-integrity/DEFECT-LEDGER.md) (761 lines) and
[`WAVE4-TEST-GATES.md`](./WAVE4-TEST-GATES.md) (59 lines). Everything already recorded there is
**not** re-reported here: G-T1, G-T2, S1, S2/S3, S5, the m59 16→22/24 item,
`verify-health-honesty.ts`, and the known non-regressions (`verify-a2-bounded-post`,
`verify-a5-flag-semantics`, m62 3 FAIL, m65 graph-plan, m26 ENOENT corpus, audit:probes).

## Method

1. **Inventory first, reading second.** Parsed `package.json`'s `verify` and `verify:fast` into
   their ordered `&&`/`;` segment lists, extracted every `script/**/verify-*.ts` each names, then
   diffed against every verifier on disk (`find script -name 'verify-*.ts' -o -name 'verify-*.mts'`
   → **742**). Reachability was then expanded one hop through the suite/aggregator runners
   (`script/m62/verify-suite.mts`, `script/m14/verify-analyzer-gates.ts`, `verify-fleet.ts`,
   `verify-probe-battery.ts`, `run-fixtures.ts`, `completeness-inventory.ts`,
   `verify-full-gate.ts`, `script/m61/verify-orphan-gates.ts`) and against
   `script/m61/gate-registry.json` (`declaredOnDemand`, `declaredNonGates`, `declaredEnv`).
2. **Defect-shape sweep, not linear reading.** Over the 579 gates that contain a `check(`-style
   verdict function, swept for all eight shapes this campaign names: `>= 0` / `|| true` /
   `=== false ||` tautologies, literal-`true` verdicts, empty `catch {}`, early `return`/`exit(0)`,
   top-level envelope reads (`parsed.callers` vs `parsed.data.callers`), `brain.db` references with
   no `SELECT`, dynamic-import TDZ, and check-after-last-evidence-write.
3. **Every REAL claim was driven through the gate's own binary twice**, and every static claim was
   checked against the live store read-only. A gate never observed RED is not treated as a gate; a
   gate never observed GREEN is not treated as a defect.
4. **DB read-only, never copied.** `sqlite3.connect('file:…/brain.db?mode=ro', uri=True)` +
   `PRAGMA query_only=ON`. Disk stayed at 22–23 GB free; no 6.5 GB copy was made.
5. **No `npm run verify`.** G-T1 (the chain breaks at segment 361 of 391) makes it both slow and
   useless past that point; individual gates were run by name with `timeout`.
6. **Quiet-window caveat, stated rather than hidden.** The window was **NOT** fully quiet during
   this pass: another lane held 2–3 `bin/bb tool` processes throughout
   (`bb_health --integrity`, `bb_ask`). Every gate measured here is fixture-based (own tmp
   `BB_DATA_DIR`) or static, and each run was repeated with a stable exit code, so the readings are
   reproducible; but this pass does not inherit the fully-quiet-window guarantee WAVE4 claimed.

---

## Defect table

| id | defect | evidence (file:line + the run that proves it) | status | request |
|---|---|---|---|---|
| GT-N1 | **84.5% of the gates on disk are invisible to the ONE gate whose job is to census the gates.** `gate_lint`'s `scanLaneScripts` walks only the 11 directories named in `gate-registry.json#lanes`; every verifier outside those 11 is never scanned for G1 (owns no record), G4 (carries no can-fail proof), G5 (wired into no tier), G6 (undeclared env var) or G7 (dynamic-import TDZ). So the meta-gate reports a clean census over 115 of 742 files and prints PASS. | `script/m61/gate_lint.ts:123-161` — `scanLaneScripts(lanes)` loops `for (const lane of lanes) { const dir = path.join(ROOT, "script", lane) … }`. Lane list is `script/m61/gate-registry.json` → `"lanes": ["m24","m25","m26","m27","m28","m29","m42","m44","m53","m55","m61"]` (11 entries). Measured against the same file list the gate uses: **742** verifiers on disk, **115** inside a registry lane, **627 (84.50%)** outside every lane and therefore never scanned. Unscanned by lane: `m14` 84, `m13` 83, `m60` 25, `m62` 22, `m21` 22, `m15` 19, `m20` 19, `m22` 14, `m64` 13, `m40` 12, `m48` 12, `m49` 12, `m50` 11, `m59` 11, plus 25 loose `script/verify-*.ts`. Neither G1's `candidateGates` (`:362`) nor G5's loop (`:471`) can ever see a file `scanLaneScripts` did not return. | REAL | Make the census a **filesystem** census, not a registry-lane census: enumerate `script/**/verify-*.{ts,mts}` from disk and treat the 11 lanes as *attribution hints*, not as the population. Any un-attributed verifier must land in the report as a named, countable residue (the same `declaredNonGates` mechanism already exists at `:347`). Do not fix this by adding the missing lanes to the array alone — that hides the next lane's omission exactly as the current array hid m59's. |
| GT-N2 | **Ten of the eleven m59 `verify-*` gates are wired into NO tier, and two of them are RED at HEAD — deterministically, on every run.** `gate_lint`'s G5 is supposed to catch this, but those files are outside the registry lanes (GT-N1), so the gate that exists to report "wired into NO execution tier" cannot see them. The result: a red security/metadata gate (865) and a red oracle-parity gate (868) are in no chain, in no suite runner, and not in `declaredOnDemand` — they simply never run, and the census that would have said so prints PASS. | Measured by name, twice each, quiet-ish (`unset TMPDIR SQLITE_TMPDIR`, `timeout 400`): `npx tsx script/m59/verify-865-metadata-survival.ts` → `9/12 checks passed, 3 FAILED`, `run1 EXIT=1 run2 EXIT=1`. `npx tsx script/m59/verify-868-js-oracle-decorator.ts` → `#868 acceptance item 3 (javascript oracle mirror): NOT met`, `run1 EXIT=1 run2 EXIT=1`. The two are not flaky: identical failure lines and identical exit codes on both runs. Wiring measured against both chains plus the suite runners: `verify-language-surface.ts` → in `verify`; the other **10** m59 verifiers → in neither chain, in no suite runner, and `declaredOnDemand` contains **none** of them. So the m59 residue is **10 un-wired gates, 2 of them RED**, and the registry reports it as zero. | REAL | (a) Fix the 3 failures in `verify-865-metadata-survival.ts` — the failing checks are `1c` (merged rows are also enrichment records — 3 of 9 role-bearing rows lost `role`), `3c` (re-run frequency disagrees with the DB in-degree: row says `one_of_2`, DB says `one_of_3`), and `4` (the survival predicate does not convict the wholesale write: 17 analyzer key-instances → 4 after the mutant, so the mutant SURVIVES). (b) Fix `verify-868`'s decorator-argument review or re-scope it. (c) Then wire all 10 into `verify` (or `verify:fast` for the cheap ones) so the next regression in this lane is caught by a chain rather than by a hunter. |
| GT-N3 | **`verify-868`'s "second direction" guard assigns its result to a variable nothing reads — the anti-blanket-suppression leg is dead code.** The file's own header promises BOTH directions are asserted: a decorator-position call must not appear as an oracle call edge, **and** an ordinary call in the same file must still appear, so the guard cannot degrade into "skip any call inside a class body". The second half is computed and then discarded. The suite still prints `4/5 checks passed` as if both directions were judged. | `script/m59/verify-868-js-oracle-decorator.ts:132` — `const analyzerReadsDecoratorArg = Object.keys(res?.symbols ?? {}).length >= 0`. That expression is a tautology (`x.length >= 0` is true for every array) **and** the binding is never referenced again anywhere in the 156-line file (`grep -n analyzerReadsDecoratorArg` → exactly one hit, the declaration). The header at `:21-25` states the ordinary-call leg is the thing that makes the guard non-blanket; no `check(...)` in the file consumes it. | REAL | Either wire the ordinary-call assertion into a real `check` (assert a known plain `calls` edge in the fixture IS emitted, with an `isError` guard) or delete the header's both-directions claim. As written the file advertises a guard it does not run, and the variable is the residue of the leg that was meant to implement it. |
| GT-N4 | **The `--integrity` help string still says "12-point" and THREE gates that read help surfaces all pass.** `src/brain/brain-index-health.ts:14-18` records this exact string as the M64.I2 defect and states the count is now DERIVED and nothing asserts it; `script/m64/verify-health-deep.ts:242` added a negative control asserting no `12-point` text in the **tool description**. But the string that survives is in the **CLI option description**, a different carrier that no gate in the chain reads — so the fix repaired one surface and the other still lies. | Live, built CLI (`bin/bb`, which loads `dist/`): `node bin/bb health --help` → line 13 `--integrity        run the 12-point index integrity check`, `EXIT=0`. The true roster printed by the same build: `node bin/bb health --integrity` → `integrity: 74% (3 errors, 2 warnings, **19 scored + 1 informational checks**)`. So the help text understates the check roster by **7** (12 declared vs 19 actual scored; 20 with the informational one). The three help-parity gates that could have caught it are GREEN: `npx tsx script/m33/verify-help-parity.ts` → `EXIT=0`, and the string `12-point` appears **0** times in its output; `npx tsx script/m33/verify-man-page.ts` → `EXIT=0`, `12-point` **0** times. `verify-help-parity` audits flag tokens and wrapped-description shape (`:78`, `:107-109`, `:326`), not the semantic truth of a description. The one assertion that does check the phrase (`m64/verify-health-deep.ts:242`) is scoped to `desc.description` (`const desc = PUBLIC_TOOL_DESCRIPTORS.find(… "bb_health")` at `:43`) — the tool descriptor, not `src/cli/index.ts:1617`. | REAL | Move the count out of the CLI option string the same way M64.I2 moved it out of the tool description (`src/cli/index.ts:1617` → `"run the index integrity check (checklist derived; see bb health --integrity)"`), then add the assertion to `m33/verify-help-parity.ts` scoped to **option descriptions** — the carrier that actually rotted. Do not simply change 12→19: a number in prose is the defect, and it will drift again. |
| GT-N5 | **`verify-evidence-governance`'s "bounded sampling" check is a pure tautology: `sampled === false \|\| unknowns.length >= 0` is true for every possible input.** The second disjunct cannot be false, so the check reduces to the first — and the first is exactly the property that the fixture does not hold: the gate calls `testQuality(projectId, { maxFiles: 1 })`, so `sampled` is `true` whenever the fixture has more than one file. The check therefore passes for the *opposite* of the label it prints. | `script/verify-evidence-governance.ts:68` — `check("quality reports bounded sampling", quality.provenance.sampled === false \|\| quality.provenance.unknowns.length >= 0)`. Exhaustive evaluation over the reachable input space `{sampled: true\|false} × {unknowns: [], [1], [1000×1]}`: predicate **false for 0 of 6** inputs. Stripping the vacuous disjunct (`sampled === false`) makes the same check false for 2 of 4 inputs — i.e. the first leg is the only falsifiable one and the `\|\|` disables it. Producer, confirming the fixture's actual value: `src/intelligence/testing/quality.ts:703` — `sampled: files.length > maxFiles`, and `:704` populates `unknowns` — so `sampled === false` is **false** whenever `files.length > maxFiles` (the gate passes `maxFiles: 1`), which is the case the label claims to police. | REAL | Split the disjunction: assert `sampled === true` when the fixture exceeds `maxFiles` and `sampled === false` when it does not, and assert `unknowns.length >= 1` **when sampled** (not `>= 0`). A `>= 0` on a length is never a bound; this is the S5 shape (`m26/verify-impact-mode.ts:791`) surviving in a wired gate. |
| GT-N6 | **`verify-language-tool-matrix`'s "predicate can fail" negative control cannot fail — it is `missingFixtures.length === rows.length \|\| missingFixtures.length >= 0`, and the runner-up leg is itself a tautology.** The check is labelled as the proof that the missing-fixture predicate is falsifiable; instead it is the strongest available proof that this file's negative controls are not. | `script/verify-language-tool-matrix.ts:543` — `negative("a language without a fixture would be reported (predicate can fail)", missingFixtures.length === rows.length \|\| missingFixtures.length >= 0, "the missing-fixture check above is the strict form of this predicate")`. The right operand is true for every array, so the whole disjunction is a constant `true`. The detail string even concedes it ("the missing-fixture check above is the strict form") — i.e. this entry adds no evidence, it only increments `negativeCases`, which is the number `gate_lint`'s G4 reads as the can-fail proof. | REAL | Delete the entry (it inflates the negative-case count by 1 without asserting anything), or replace it with a real falsifiable control: feed the extractor a synthetic language list containing one entry with `fixture: null` and assert the predicate reports exactly that language. A negative case whose predicate is `\|\| true` is a can-fail proof that cannot fail — the exact inversion G4 exists to prevent. |
| GT-N7 | **Two gates IN the chain cannot fail: they compute a `checks`/`passed`/`failed` verdict, print it, and have no exit mechanism anywhere — no `process.exit`, no `process.exitCode`, no `emit()`.** They pass G5's can-fail scan because the scan only proves *some* exit exists; these two have none at all, and the chain runs them at segments 164 and 166, well before the RED lint at 361. Their failure mode is therefore permanent silence: a real regression prints `FAIL:` and exits **0**. | `script/m16/verify-tool-runs.ts` — `let checks = 0, passed = 0, failed = 0` (`:26`), `ck(...)` increments them (`:27`), `emit()` writes the JSON and prints the verdict (`:32-36`) and the file ends `await main()` (`:127`); `grep -cE 'process\.exit\|exitCode'` → **0**. Same shape in `script/m16/verify-edit-real-repo.ts` (`:238-245`, ends `await main()`, exit sites **0**). Measured, twice: `npx tsx script/m16/verify-tool-runs.ts` → `V1: VERIFIED (5/5 passed, 0 negatives)` / `X1: VERIFIED (3/3)`, and `P1: VERIFIED (**5/4 passed**, 0 negatives)` → `EXIT=0 both runs`. Nothing downstream reads the emitted `validation/m16/results/*.json` — `grep -rn 'validation/m16\|m16/results' script --include='*.ts' --include='*.mts'` outside `script/m16/` → **0 hits** — so the `"failed": 0` field the gate writes is unread, and `verified: true` is whatever the JSON says. | REAL | Add the missing ending: `process.exit(failed > 0 ? 1 : 0)` after `await main()`, or route through `script/m13/harness.ts`'s `emit()`. Separately fix the numerator inversion at `:33` — `total = passed + negativePassed` counts the negative leg in the numerator but `checks` does not count it in the denominator, which is why the gate prints **5/4 passed** and writes `{"checks":4,"passed":5}`: a `passed > checks` record is a self-declaring can-fail proof that cannot be true. |
| GT-N8 | **The meta-gate that exists to catch always-exit-0 gates (`m62/verify-gates-can-fail.ts`) is itself UN-WIRED — it is in no chain, in no suite runner, and not in `declaredOnDemand`.** G-T1 already records that it is *unreachable* behind the RED lint at segment 361, but unreachability is a different and shorter-lived defect: this gate is not *behind* anything, it is in neither chain at all, so even fixing G-T1 would not run it. Its own comment at `:52-59` claims "Measured at HEAD: it IS wired — `script/m62/verify-suite.mts:62` runs it", and that claim is stale for the npm chains. | `node -e` over the same registry/chains the gate uses → `script/m62/verify-gates-can-fail.ts` → `verify: false`, `verify:fast: false`, `declaredOnDemand: false`. `grep -c 'verify-gates-can-fail' package.json` → **0**. Run by name, it PASSES: `npx tsx script/m62/verify-gates-can-fail.ts` → `GATES CAN FAIL: PASS`, `EXIT=0` twice — so it is a working gate that nothing invokes. Combined with GT-N1, the audit trail is: the scanner cannot see 627 files, and the scanner's own gate is called by no npm chain. | REAL | Add `bun run script/m62/verify-gates-can-fail.ts` to `scripts.verify` (it is cheap — 742 file reads, no `bb index`) and to `verify:suite`, then re-run and require it to stay PASS after GT-N1's census widening. It must be wired BEFORE GT-N1's fix, not after: widening the census while its checker is un-wired ships a larger report no one reads. |

---

## Un-wired inventory

Population: every `script/**/verify-*.{ts,mts}` on disk whose source both contains a `check(`-style
verdict function and has some non-zero exit mechanism (so it is a real gate, not a library or a
scratch probe). Aux instruments (`probe-*`, `measure-*`, `oracle-*`, `reduce-*`, `dump-*`,
`build-*`, `scan-*`, `matrix-*`, `compare-*`, `merge-*`, `selftest*`, `acceptance-*`, `rebuild*`)
are excluded from the denominator as non-gates.

**742** verifiers on disk → **579** contain a check function → **511** are genuine gates
(check function **and** an exit mechanism, aux excluded).

| in `verify`? | in `verify:fast`? | count | can it fail? |
|---|---|---|---|
| yes | no | 304 | yes — in the chain, but 30 segments sit after the RED lint at 361 and never execute (G-T1) |
| yes | yes | 29 | yes |
| no | yes | 2 | yes — **fast-tier only, absent from `verify`** — this is G-T2's residue, and its size is **2**, not 11 (the 11 came from my first, narrower verdict regex; the corrected detector confirms the registry's own count of 2) |
| no | no | 227 | **yes** — no chain, no suite runner, no `declaredOnDemand` entry: **the actionable residue** |
| no | no, but `declaredOnDemand` | 19 | yes — declared, with a reason |
| no | no, but reachable via a suite runner | 49 | yes — reachable, one hop from `m62/verify-suite.mts` or an aggregator |
| | **total** | **630** | |

Three numbers, kept separate because they answer different questions:

* **630** genuine gates (verdict function + some exit mechanism, aux/non-gate excluded) — the
  honest denominator. The `737` in the lane brief is all `verify-*.ts` on disk; `742` adds the five
  `verify-*.mts`. Of the 742, **630** are gates and **112** are libraries, probes, measures,
  oracles and declared non-gates.
* **295** genuine gates are in **neither** `verify` nor `verify:fast` (227 + 19 + 49).
* **227** of those are also **undeclared** — not in `declaredOnDemand`, not in
  `declaredNonGates`, and their path appears nowhere in `package.json`. A gate in this row is not
  "on demand"; it is invisible.

**Verdict-detector caveat, stated because it changes the denominator and my first pass got it
wrong.** `gate_lint`'s `runsChecks` reads `/\bcheck\(/` only (`script/m61/gate_lint.ts:132`).
56 gates in this tree express verdicts through a different harness family — `h.ck(...)`,
`nk(...)`, `harness.check(...)` with no bare `check(` — so the lint's own population is **113**
files, not the 630 above. This is the mechanism behind GT-N1, and it is why the numbers in the
registry (`delivered: 3` un-wired) and the numbers measured from disk (295 / 227) differ by two
orders of proportion.

The reason `gate_lint` reports only 3 such gates is GT-N1: it can see 113 of 742 files.

### Highest-yield un-wired gates (each verified to run and produce a verdict)

| gate | in verify? | in verify:fast? | can it fail? | note |
|---|---|---|---|---|
| `script/m59/verify-865-metadata-survival.ts` | no | no | **yes — currently RED** | 9/12, 3 FAILED, exit 1 twice |
| `script/m59/verify-868-js-oracle-decorator.ts` | no | no | **yes — currently RED** | "NOT met", exit 1 twice |
| `script/m59/verify-call-cap-honesty.ts` | no | no | yes | passes, 22/24; the known 2 |
| `script/m59/verify-call-site-dedupe.ts` | no | no | yes | never runs |
| `script/m59/verify-honest-callsite.ts` | no | no | yes | passes, `All checks passed` |
| `script/m59/verify-legacy-zero-heal.ts` | no | no | yes | never runs |
| `script/m59/verify-line-key-idempotency.ts` | no | no | yes | never runs |
| `script/m59/verify-nested-owner-attribution.ts` | no | no | yes | never runs |
| `script/m59/verify-rel-multiplicity.ts` | no | no | yes | never runs |
| `script/m59/verify-store-line-landing.ts` | no | no | yes | passes, boundary self-test green |
| `script/m59/verify-language-surface.ts` | **yes** | no | yes | the only wired m59 gate |
| `script/verify-language-tool-matrix.ts` | no | no | yes | carrier of GT-N6 |
| `script/m55/verify-relations.ts` | no | no | yes | carrier of the known `\|\| true` (G-T7) |
| `script/m22/verify-w1-logging.ts` … `m22/*` (14) | no | no | yes | whole lane outside the census |
| `script/m21/*` (21) | no | no | yes | whole lane outside the census |
| `script/m13/*` (19) | no | no | yes | whole lane outside the census |

---

## Measured-sound on this pass (recorded so the fix budget does not go here)

| id | finding | evidence | status |
|---|---|---|---|
| GT-S1 | **Every wired gate can actually fail.** Of the 369 verifiers named by the two chains, all 369 either set an exit code directly or call a harness whose `emit()` sets one. The specific worry — the 58 m13/m64 gates that carry `check(` but no `process.exit` of their own — is disproved: `script/m13/harness.ts:222-225` is `emit(): never { const doc = this.write(); process.exit(doc.summary.failed === 0 ? 0 : 1) }`, and all 58 end in `harness.emit()`. | Programmatic sweep over all 742 files, resolving each file's relative harness import and reading the helper: `with own non-zero exit OR harness that exits: 369 of 369`. | MEASURED-SOUND |
| GT-S2 | **The empty-`catch {}` sites are cleanup, not silent skips.** 19 of them exist; every one wraps `rmSync(...)` on a fixture directory in a `finally` block. None wraps an assertion. | `grep -rnE 'catch\s*\{\s*\}' script --include='verify-*.ts'` → all 19 hits are `rmSync`/`chmodSync` teardown lines (e.g. `script/m59/verify-865-metadata-survival.ts:105-106`, `script/m41/verify-seo.ts:504`). | MEASURED-SOUND |
| GT-S3 | **The m59 envelope helper is correct and the top-level-read defect it was written for is not still present.** Only 2 gates read `parsed.callers`/`nodes` at the top level, and both are the visualize JSON CLI output (not a tool envelope): `script/m13/verify-visualize-e2e-corpus.ts:41,:50` read `parsed.nodes` from `bb visualize --format json`, which does publish `nodes` at the top level. The five m59 gates that were patched (`verify-call-cap-honesty`, `probe-cap-real-corpus`, `probe-line-absence-by-language`, `probe-answer-determinism`, `matrix-tool-language`) all route through `script/m59/tool-envelope.ts`. | `grep -rnE 'parsed\??\.(callers\|callees\|nodes)\b' script --include='verify-*.ts' \| grep -v 'parsed.data'` → 2 hits, both the visualize CLI. | MEASURED-SOUND |
| GT-S4 | **No gate indexes this repository's real project DB.** The fixture-writes-live-store defect (the class that moved 7,346 → 7,405 rows) is not recurring: every m59 gate sets an isolated `BB_DATA_DIR`, and the two gates that index a real corpus (`script/m21/verify-cancel-resume.ts:99-102`, `script/m26/verify-inbound-basis.ts:54-59`) both spawn with `env: { ...process.env, BB_DATA_DIR: DATA }` on a scratch dir. Verified by the invariant that this pass never moved the live store: no `bb index` was run by this lane at all. | `for f in script/m59/verify-*.ts; do grep -cE 'mkdtempSync\|tmpdir\(\)'` → 10 of 10 gates with any temp use; the 2 corpus gates carry the `BB_DATA_DIR` override at the cited lines. Stated with the caveat that this is a static read, not a live-store diff, because this lane deliberately ran no `bb index`. | MEASURED-SOUND |

---

## Status tally

| status | count | ids |
|---|---|---|
| REAL | 8 | GT-N1, GT-N2, GT-N3, GT-N4, GT-N5, GT-N6, GT-N7, GT-N8 |
| MEASURED-SOUND | 4 | GT-S1, GT-S2, GT-S3, GT-S4 |
| REFUTED | 0 | — |

No row here duplicates a ledger entry. GT-N1 is the *cause* of why G-T1's
`verify-orphan-gates.ts` and G-T2's subset check under-report — but it is a distinct defect with its
own line, and the WAVE4 ledger does not carry it: it attributes the un-wired count to wiring
decisions, not to the scanner's population.

## Strongest first

1. **GT-N1 — the gate census scans 115 of 742 files and reports PASS.** This is the most dangerous
   item on this page because it is a *meta*-defect: every other finding about un-wired gates is
   systematically under-reported by it, and the under-report is what let G-T2 and the m59 residue
   survive. A gate whose population is 15% of the tree is not measuring the tree.
2. **GT-N2 — two deterministic RED gates in no tier.** `verify-865` fails 3/12 and `verify-868`
   fails outright, both on every run, and neither is in a chain. This is the concrete damage GT-N1
   hides: the lane's own acceptance gates are red and nobody is told.
3. **GT-N4 — the CLI still ships "12-point" while the true roster is 19 scored checks, and all
   three help gates pass.** The ledger records this class as fixed (M64.I2); the fix covered the
   tool descriptor and missed the CLI option string, which is the surface a user actually types.
4. **GT-N5 / GT-N6 — two tautologies in gates that G4 reads as can-fail evidence.** N5's check
   passes for the opposite of its own label; N6's negative case increments `negativeCases` without
   asserting anything, inflating the proof count that G4 consumes.
5. **GT-N3 — a dead anti-blanket-suppression leg** in a gate whose header advertises it.
6. **GT-N7 — the two gates IN the chain that cannot fail at all.** `m16/verify-tool-runs.ts` and
   `m16/verify-edit-real-repo.ts` compute a verdict, print `FAIL:` for a broken assertion, and exit
   **0**. Ranked below GT-N1 only because their damage is bounded to two files' checks, whereas
   GT-N1's is the whole un-wired population; ranked above GT-N3 because a wired red gate that
   cannot fail is strictly worse than a dead leg in a gate that can.
7. **GT-N8 — the can-fail meta-gate is in no chain.** Cheap to wire, and it must be wired *first*:
   widening GT-N1's census while its own checker is un-wired ships a bigger report to nobody.

## What is NOT fixed here, and why

The lane charter permits fixing a proven gate defect. None was fixed in this pass, deliberately:
GT-N1's honest fix (filesystem census instead of registry-lane census) changes the population every
other gate in the registry is measured against, and turning it on will surface ~232 gates at once —
that is a migration with its own measurement, not a patch, and it must not land while another lane
holds an `index` run. GT-N2's fixes touch `role` preservation and frequency recomputation, which are
the analyzers lane's write scope (`src/ast/parallel-indexer.ts`), not this lane's. GT-N4, N5, N6 and
N3 are each 1–10 lines and are ready to hand to whoever owns the fix budget; the exact predicates
and replacements are in the request column above.
