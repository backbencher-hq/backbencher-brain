# Wave B — row-level A/B classification: HEAD vs v0.2.4

**Question.** For every board row that carries an `accept_cmd`, does the row's own proof actually
*prove a fix relative to the last published release*?

- **HEAD** = `<corpus-root>/mcp/backbencher-brain` @ `90591eec7` (working tree)
- **v0.2.4** = `<corpus-root>/mcp/backbencher-brain/.cmp/v024` (byte-exact export of tag `v0.2.4`
  = `20f13e058`, 2026-11-30; ancestor of HEAD, 781 commits ahead; has `dist/` and `bin/bb`)
- Board: `docs/index-integrity/BOARD.md`, **58 rows**, of which **50 carry `accept_cmd`** and 8 do not
  (EN-1, NEW-3, SC-13, SC-15, SC-26, SC-3, SC-4, XL-9). Six rows carry a **superseded second**
  `accept_cmd` (57 instances total); both are classified.

## Method

Each command was run as `bash -c '<cmd>'` with the working directory set to the tree under test, exit
code captured from the command itself (never through a pipe). Measured 2026-12-06, 16:59–17:25.

Classes as requested: **DISCRIMINATING** (passes HEAD, fails 0.2.4) · **NON-DISCRIMINATING** (same exit
both) · **NOT-IN-0.2.4** (the claimed-broken thing is absent from the tag, verified by grep) ·
**INVERTED** (passes *because* the defect text is present).

Two classes had to be added because the requested four could not honestly cover the data:
**SCRIPT-ABSENT-IN-0.2.4** (the accept_cmd names a path that does not exist at the tag — a defect in the
row, not a verdict on the fix) and **SLOW-UNRUN** (>85 s, per instructions).

**The hard constraint that shapes this whole result:** `script/xl/` **does not exist in v0.2.4** — the
entire directory postdates the tag. Every `npx tsx script/xl/...` accept_cmd is therefore structurally
undecidable against the release. Those scripts were **not** run from the HEAD tree while claiming to test
0.2.4 (they import `../../src` relative to their own path and would execute HEAD code — a false
differential). Their HEAD arm was run and passes; their 0.2.4 arm is **UNMEASURED**.

## (a) Classification table

`accept_cmd` truncated to 70 chars. Exit codes are real; `—` = not run (reason in note).

| id | state | accept_cmd (≤70) | HEAD | 0.2.4 | class | note |
|---|---|---|---|---|---|---|
| SEM-1 | FIXED | `BB_DATA_DIR=$(mktemp -d) ./bin/bb doctor >/dev/null 2>&1` | 0 | **1** | **DISCRIMINATING** | 0.2.4 says "uses local word vectors"; HEAD says "keyword-only … supported mode". Declared 0 ✓ |
| SEM-2 | FIXED | `npx tsx script/xl/verify-sem2-all-sites.ts` | 0 | — | SCRIPT-ABSENT | `script/xl/` absent at tag. But defect marker `embedding_blob IS NOT NULL` = 15 hits HEAD / **0** in 0.2.4 ⇒ **NOT-IN-0.2.4** |
| SEM-3 | FIXED | `npx tsc --noEmit` | 0 | **0** | **NON-DISCRIMINATING** | v0.2.4 still carries `baseVocabulary`/`projectVocabulary`/`initLocalModel` (6 refs) **yet typechecks clean**. The row's claim that the file "did not COMPILE, breaking `tsc --noEmit` repo-wide" is **not reproducible at the tag** — the row is factually wrong about 0.2.4 |
| SEM-4 | FIXED | `npx tsx script/xl/verify-sem4-keyless.ts` | 0 | — | SCRIPT-ABSENT | The gate it fixes, `script/verify-doctor.ts`, is **also absent** in 0.2.4 ⇒ no gate existed at the tag ⇒ **NOT-IN-0.2.4** |
| SC-16 | FIXED | `npx tsx script/xl/verify-sc16-visibility.ts` | 0 | — | SCRIPT-ABSENT | Defect code `visibility: s.visibility \|\| "public"` **present at 0.2.4** (`pool-worker.ts:1716`), **absent at HEAD** — strongest source-level evidence of a real fix in the set |
| EN-2 | PARTIAL | `npx tsx script/xl/verify-en2-en3-consumers.mts` | 0 | — | SCRIPT-ABSENT | `external name outside` = 1 HEAD / **0** 0.2.4 ⇒ fix real; **NOT-IN-0.2.4** for the message |
| RV-A-1 | FIXED | `npx tsx script/xl/verify-rva1-unreadable.ts` | 0 | — | SCRIPT-ABSENT | `UNREADABLE` present 16/12 — behaviour may predate the fix. **Not verified** |
| XL-1 | FIXED | `npx tsx script/xl/measure-route-composition.ts` | 0 | — | SCRIPT-ABSENT | `composeRoute`/`RouteComposition` = 3 HEAD / **0** 0.2.4 ⇒ capability absent at tag ⇒ **NOT-IN-0.2.4** |
| XL-2 | FIXED | `npx tsx script/xl/measure-xl-honesty.ts` | 0 | — | SCRIPT-ABSENT | `pb.cs` handling = 2 HEAD / **0** 0.2.4 ⇒ **NOT-IN-0.2.4** |
| XL-3 | FIXED | `npx tsx script/xl/measure-xl-honesty.ts` | 0 | — | SCRIPT-ABSENT | Shares XL-2's script, and that script **never names XL-3** — one command cannot evidence two defects |
| XL-4 | FIXED | `npx tsx script/xl/verify-xl4-bounded-order.mts` | 0 | — | SCRIPT-ABSENT | `runBoundedPostProcessing` = 6 HEAD / 3 0.2.4 (symbol predates fix) |
| XL-4 ² | FIXED | `npx tsx script/xl/verify-xl-admission.ts` | 0 | — | SCRIPT-ABSENT | **Superseded 2nd command** on the row — tests admission, not bounded order |
| XL-10 | FIXED | `npx tsx script/xl/verify-xl-admission.ts` | 0 | — | SCRIPT-ABSENT | `p02PairIsDeclaredBridge` 1/1 both ⇒ the policy fact predates the tag; "fix" is a documentation claim |
| XL-10 ² | FIXED | `npx tsx script/xl/verify-xl-admission.ts` | 0 | — | SCRIPT-ABSENT | Duplicate of the same command within the row |
| XL-5 | FIXED | `npx tsx script/xl/verify-xl-admission.ts` | 0 | — | SCRIPT-ABSENT | Claim is *"had NO fixture"*; `includeChain` = 0 hits in **both** trees. A fixture-presence check cannot discriminate a product defect even in principle |
| XL-6 | FIXED | `npx tsx script/xl/verify-xl-admission.ts` | 0 | — | SCRIPT-ABSENT | `chainDepthExhausted` = 13 HEAD / **0** 0.2.4 ⇒ **NOT-IN-0.2.4** |
| XL-7 | FIXED | `npx tsx script/xl/verify-xl7-boundary-vs-evidence.mts` | 0 | — | SCRIPT-ABSENT | `1,191` literal = 1 HEAD / **0** 0.2.4 ⇒ frozen comment never shipped ⇒ **NOT-IN-0.2.4** |
| XL-7 ² | FIXED | `npx tsx script/xl/verify-xl-admission.ts` | 0 | — | SCRIPT-ABSENT | Superseded 2nd command — wrong gate for the claim |
| L-1 | FIXED | `npx tsx script/xl/measure-l1-this-receiver.ts` | 0 | — | SCRIPT-ABSENT | Script performs a live index measurement; unmeasurable vs the tag |
| SC-6 | FIXED | `npx tsx script/xl/measure-l1-this-receiver.ts` | 0 | — | SCRIPT-ABSENT | **Wrong command for the claim**: SC-6 is C#/`super_types`; this script measures `this`-receiver binding |
| SC-1 | FIXED | `npx tsx script/xl/verify-sc1-snippets.mts` | 0 | — | SCRIPT-ABSENT | `carriesSnippet` = 2 HEAD / **0** 0.2.4 ⇒ **NOT-IN-0.2.4** |
| L-2 | FIXED | `npx tsx script/xl/verify-l2-containment.mts` | 0 | — | SCRIPT-ABSENT | `refused-non-code-target-language` = 2/1 ⇒ the guard (the defect) exists at 0.2.4 |
| RV-B-1 | FIXED | `npx tsx script/xl/verify-rvb1-3-bridges.mts` | 0 | — | SCRIPT-ABSENT | `declaredAtLine` = 4 HEAD / **3** 0.2.4 ⇒ the field the fix "added" already existed at the tag — **suspicious**; A/B never proven |
| RV-B-2 | FIXED | `npx tsx script/xl/verify-rvb1-3-bridges.mts` | 0 | — | SCRIPT-ABSENT | `_res_name_own_scoped` = 14 HEAD / **0** 0.2.4 ⇒ trap-table rename is post-tag ⇒ **NOT-IN-0.2.4** |
| RV-B-3 | FIXED | `npx tsx script/xl/verify-rvb1-3-bridges.mts` | 0 | — | SCRIPT-ABSENT | `target_external` 226/195 ⇒ column predates fix; the file-path bug's 0.2.4 presence **not verified** |
| RV-A-2 | FIXED | `npx tsx script/xl/verify-rva2-a3.ts` | 0 | — | SCRIPT-ABSENT | `embeddingsUnreadable` = 5 HEAD / **0** 0.2.4 ⇒ **NOT-IN-0.2.4** |
| RV-A-3 | FIXED | `npx tsx script/xl/verify-rva2-a3.ts` | 0 | — | SCRIPT-ABSENT | `Embedding Coverage` 8/8 both ⇒ defect exists at 0.2.4; fix unproven |
| L-3 | FIXED | `npx tsx script/xl/verify-l3-cross-file.mts` | 0 | — | SCRIPT-ABSENT | `isCrossFile` = 0 hits in 0.2.4 `parallel-indexer.ts` ⇒ consistent with **NOT-IN-0.2.4** |
| L-4 | FIXED | `npx tsx script/xl/verify-l4-duplicate-containment.mts` | 0 | — | SCRIPT-ABSENT | Unmeasured vs release |
| SC-25 | FIXED | `npx tsx script/xl/verify-sc25-phase.mts` | 0 | — | SCRIPT-ABSENT | `status: "partial"` literal present 4× at 0.2.4 ⇒ defect shape exists at tag |
| SC-25 ² | FIXED | `npx tsx script/xl/verify-sc25.mts` | 0 | — | SCRIPT-ABSENT | Superseded 2nd proof left on the row |
| SC-27 | FIXED | `npx tsx script/xl/verify-sc27.mts` | 0 | — | SCRIPT-ABSENT | `brain_query_cache` present 4/7 — expected, 0.2.4 must *have* it; unmeasured |
| EN-3 | FIXED | `npx tsx script/xl/verify-en2-en3-consumers.mts` | 0 | — | SCRIPT-ABSENT | `enrichmentCoverage` = 5 HEAD / **0** 0.2.4 ⇒ **NOT-IN-0.2.4** |
| EN-4 | PARTIAL | `npx tsx script/xl/verify-en4-keys.mts` | 0 | — | SCRIPT-ABSENT | `ORDER BY r.confidence DESC` 2/2 ⇒ reader defect exists at 0.2.4; keys unmeasurable |
| EN-4 ² | PARTIAL | `npx tsx script/xl/verify-en3-en4.mts` | 0 | — | SCRIPT-ABSENT | Superseded 2nd command on a PARTIAL row |
| G-1 | FIXED | `npx tsx script/verify-quality-gate.ts` | 0 | **1** | **DISCRIMINATING** | 0.2.4 fails `public MCP surface is exact ten`; HEAD PASS. Declared 0 ✓ |
| G-2 | FIXED | `npx tsx script/verify-deletion-safety.ts` | 0 | **1** | **DISCRIMINATING** | 0.2.4 fails `public surface size is 10`; HEAD PASS. Declared 0 ✓ |
| G-3 | FIXED | `BB_DATA_DIR=$PWD/.g3data npx tsx script/verify-analyze.ts` | 0 | **0** | **NON-DISCRIMINATING** | **The gate cannot see its own defect.** 0.2.4 still holds both tautologies (`anyAsymmetric \|\| coupling.every(c => c.score >= 0)` line 47; `… ?? -1) >= 0` line 81) and still exits **0**. Passing proves nothing, in either direction |
| G-4 | WITHDRAWN | `npx tsx script/verify-evidence-governance.ts` | * | * | **EXCLUDED** | Not a defect; the row itself states the command has **zero** references to `m13` and "neither exercises nor names" the gates. Correctly excluded from fix classification |
| G-5 | FIXED | `npm run verify:indexing-lifecycle` | — | — | **SLOW-UNRUN** | Board records 4m8s. **Structural A/B instead:** the script is `undefined` in 0.2.4 `package.json` and defined in HEAD ⇒ the *unreachability* defect is real at the tag; 219/219 unmeasured |
| G-6 | FIXED | `npx tsx script/m61/verify-orphan-gates.ts` | 0 | **1** | **DISCRIMINATING** | 0.2.4 fails 15 checks (G1/G2/G3/G5: 69 undeclared orphans, 16 undeclared source-named gates, 5 drifted ledgers); HEAD VERIFIED 15/15, 11/11 mutants |
| G-7 | FIXED | `touch src/ast/parallel-indexer.ts && npx tsx script/verify-engine-dist-parity.ts` | **0** | — | **HEAD-FAILS-DECLARED** | **Declared `accept_exit: 1`, HEAD returns 0** — see §c1. The `touch` was **deferred, not executed** (concurrent writers); measured in non-touching form. The 0.2.4 form of this gate is *unusable*: from `.cmp/v024`, `git ls-files src` returns **0 files**, so it fails for a git-export reason, not the defect |
| G-8 | FIXED | `npx tsx script/verify-package-install.ts` | — | — | **SLOW-UNRUN** | >85 s (npm pack → prepack → build → install). **Structural A/B:** 0.2.4 line 52 is `if (!tarball) return` (the fail-open); HEAD line 63 is `if (!tarball) { … process.exit(1) }` ⇒ the defect is real at the tag, exits unmeasured |
| G-9 | FIXED | `npx tsx script/verify-package-install.ts` | — | — | **SLOW-UNRUN** | Same gate; not measured at either tree |
| NEW-1 | FIXED | `! grep -rn 214,122 src/ \| grep -v :// \| grep -qvE "^[^:]+:[0-9]+: *(//\|*)"` | 0 | **0** | **NON-DISCRIMINATING** | Literal absent from **both** trees — `grep -rn 214,122 .cmp/v024/src/` = **0 hits**. The row's premise ("32 hardcoded …") does not describe the 0.2.4 tree ⇒ **NOT-IN-0.2.4** |
| DT-1 | FIXED | `grep -c "local fallback" docs/indexing/embeddings.md` | 0 (n=1) | 0 (n=2) | **INVERTED** | Count is **2 in the unfixed tree, 1 in HEAD** — direction reversed. `grep -c` exits 0 for any count ≥1, so it cannot fail while the phrase survives. The fix *added* "There is no local fallback." keeping the needle alive |
| DT-2 | FIXED | `grep -q "local vector fallback" docs/BB_ASK.md` | 0 | **1** | **INVERTED** | HEAD passes **only because the fix wrote the disclaimer containing that exact phrase**. It tests phrase presence, which the defect also satisfied; the 0.2.4 exit-1 is an accident of wording |
| SC-11 | PARTIAL | `! grep -qE "^\s*(indexed_at\|is_dynamic)\s" src/brain/schema-ddl.ts` | 0 | **1** | **DISCRIMINATING** | Declared 0 ✓ (row is PARTIAL for a different reason — legacy stores) |
| XL-8 | FIXED | `grep -q "AN ANALYSIS-LAYER VOCABULARY, NOT A STORED ONE" …` | 0 | **1** | **INVERTED** | Passes **because the commit inserted that comment**. Proves a comment sentence exists, not that the enum has writers (still **0**). A copy edit re-breaks the proof |
| SC-5 | FIXED | `grep -rq "genericParameters" src/ast/ --include=*.ts` | 0 | **0** | **NON-DISCRIMINATING** | 57 hits HEAD vs **56** at 0.2.4 — ubiquitous (Java/Dart/Nim/F#). Cannot resolve to the one interface-emitter site fixed |
| SC-2 | FIXED | `grep -q adjacentDocstring src/ast/real-typescript-analyzer.ts` | 0 | **1** | **DISCRIMINATING** | Declared 0 ✓ — genuine source-symbol differential |
| SC-10 | FIXED | `grep -q literalApiPath src/ast/real-typescript-analyzer.ts` | 0 | **1** | **DISCRIMINATING** | Declared 0 ✓ |
| DW-1 | PARTIAL | `npx tsx script/m61/verify-orphan-gates.ts` | 0 | **1** | **DISCRIMINATING** | Same gate as G-6; 0.2.4 exit 1 measured |
| DW-2 | PARTIAL | `bash -c "test ! -e script/m14/tmp-anchor.ts && test -e script/tmp-clj-shapes.ts"` | 0 | **1** | **DISCRIMINATING** | 0.2.4 has **both** files (`tmp-anchor.ts` present) ⇒ test fails as designed; HEAD has only the survivor |
| DW-3 | FIXED | `bash -c "[ $(git ls-files \| grep -c ".scratch-") -eq 0 ]"` | 0 | **0** | **NON-DISCRIMINATING** | **The 0.2.4 measurement is invalid**: `.cmp/v024` resolves to the **HEAD** repo (`git rev-parse --git-dir` → `…/backbencher-brain/.git`; `.cmp/` untracked), so that 0 is HEAD's answer. Authoritative per-commit: `git ls-tree -r v0.2.4 \| grep -c .scratch-` = **0**; `88423d8cd^` = **14** ⇒ defect in the fix's parent, **not** in the release ⇒ **NOT-IN-0.2.4** |

`*` not executed (G-4 is WITHDRAWN and its command provably cannot see the claim).
`²` second, superseded `accept_cmd` on the same row.

## (b) Summary count per class

Partition over the **50 rows that carry an accept_cmd** (verified by script — no overlaps, no gaps):

| class | n | rows |
|---|---|---|
| **DISCRIMINATING** | | **9** | SEM-1, G-1, G-2, G-6, DW-1, DW-2, SC-11, SC-2, SC-10 |
| **NON-DISCRIMINATING** | | **5** | G-3, NEW-1, SC-5, SEM-3, DW-3 |
| **INVERTED** | | **3** | DT-1, DT-2, XL-8 |
| **SCRIPT-ABSENT-IN-0.2.4** | | **28** | SEM-2, SEM-4, SC-16, EN-2, RV-A-1, XL-1, XL-2, XL-3, XL-4, XL-5, XL-6, XL-7, XL-10, L-1, SC-6, SC-1, L-2, RV-B-1, RV-B-2, RV-B-3, RV-A-2, RV-A-3, L-3, L-4, SC-25, SC-27, EN-3, EN-4 |
| **SLOW-UNRUN** | | **3** | G-5, G-8, G-9 |
| **HEAD-FAILS-DECLARED** | | **1** | G-7 (see §c1 — declared exit 1, HEAD gives 0) |
| **EXCLUDED (WITHDRAWN)** | | **1** | G-4 |
| **TOTAL** | | **50** | |

**NOT-IN-0.2.4 (cross-cutting, deliberately NOT a 7th bucket).** The four requested classes are not
mutually exclusive with the "the script does not exist at the tag" fact, and forcing NOT-IN-0.2.4 into a
partition would hide rows whose command also cannot run. 13 rows describe a defect whose evidence is
**absent from the 0.2.4 tree**, so there is nothing to discriminate against: **11 confirmed by grep**
(capability/defect marker = 0 hits at 0.2.4): SEM-2, XL-1, XL-2, XL-6, XL-7, SC-1, EN-3, RV-B-2, RV-A-2,
EN-2, NEW-1; **SEM-4** and **DW-3** by a different route (SEM-4: the gate file `script/verify-doctor.ts`
does not exist at the tag; DW-3: `git ls-tree -r v0.2.4 | grep -c .scratch-` = 0). These are real
internal work, but they **cannot** be counted as fixes *relative to the release*.
`RV-A-1`, `RV-B-3`, `L-4`, `SC-27`, `L-2`, `XL-4`, `SC-25`, `RV-B-1` fall in neither bucket: plausible
defects at 0.2.4 with no executable release-relative proof ⇒ **fix status unproven, not refuted**.

**Bottom line: 9 of 50 rows (18%) are proven fixed relative to v0.2.4.** 4 prove nothing about the
release, 3 prove the wrong thing (inverted), 1 contradicts its own declared exit, 28 cannot be run
against the tag at all, 4 were too slow to measure, 1 is withdrawn and excluded.

## (c) REGRESSIONS / SUSPECT ROWS

### c1. A FIXED row whose own proof FAILS at HEAD — most serious

| id | declared | measured at HEAD | finding |
|---|---|---|
| **G-7** | `accept_exit: 1` | **exit 0** | **Proof polarity is inverted.** The gate was rewritten so a *stale* dist **fails** (`process.exit(failed===0?0:1)`); a current dist therefore yields 0. The board still carries the pre-fix expectation `1`. A FIXED row whose declared exit contradicts HEAD is exactly what the board's own rule forbids. Measured in a non-touching form (the `touch` was deferred — concurrent agents hold cards in this tree). |

### c2. INVERTED proofs (3) — passing *because* the needle is present

| id | why |
|---|---|
| **DT-1** | `grep -c "local fallback"` → count **2 in the unfixed tree, 1 in fixed HEAD**; `grep -c` exits 0 for any count ≥1. It cannot fail while the phrase survives, and it counts *higher* in the broken tree. |
| **DT-2** | `grep -q "local vector fallback"` → HEAD passes **only because the fix wrote the disclaimer sentence** containing that phrase. Wording, not defect detection. |
| **XL-8** | `grep -q "AN ANALYSIS-LAYER VOCABULARY, NOT A STORED ONE"` → passes **because the commit inserted that comment**. The actual defect (`0` writers of the 17-value enum, 3,965-line mapper with no entry point) is untouched by the check. |

### c3. NON-DISCRIMINATING proofs (4) — same exit on both trees

| id | measured evidence |
|---|---|
| **G-3** | 0.2.4 still contains **both** tautologies (line 47, line 81) and `verify-analyze.ts` still exits **0** there. The gate passes on the broken tree ⇒ **inert in both directions**; it cannot evidence G-3. |
| **NEW-1** | `214,122` **absent from 0.2.4 src entirely** (0 hits). The row's premise describes a tree that never shipped; HEAD passes because the tree is clean, not because a fix removed something present at the tag. |
| **SC-5** | `genericParameters` 57 vs 56 hits — ubiquitous string in 4+ analyzers; cannot resolve to the interface-emitter site. |
| **DW-3** | `git ls-files` run from `.cmp/v024` traverses the **HEAD** repo (`.cmp/` is untracked; `git ls-files src` = 0 there). The differential is invalid; true 0.2.4 count via `git ls-tree -r v0.2.4` is **0** vs **14** at the fix's parent. Note this row is also **NOT-IN-0.2.4** (see the cross-cutting tally). |

### c4. Proofs that cannot run against the release at all (28 rows)

`script/xl/` does not exist in v0.2.4. Every `npx tsx script/xl/...` accept_cmd is **unrunnable as a
differential** — the proof is HEAD-only by construction. For **11** of these the 0.2.4 grep shows the
capability itself was absent at the tag, so they are genuinely NOT-IN-0.2.4 rather than unproven fixes.
Three rows additionally carry an **unusable 0.2.4 arm for a different reason**: any gate that shells
`git ls-files` inside `.cmp/v024` sees HEAD's file list (0 files for `src`), failing for an export
artifact, not a defect.

### c5. Board hygiene defects that invalidate specific proofs

1. **Superseded duplicate `accept_cmd` left on 6 rows** — XL-4, XL-7, XL-10, SC-25, EN-4 (+XL-10 again).
   In XL-4, XL-7 and XL-10 the second command is a *different* gate (`verify-xl-admission.ts`) that does
   not test the claim; a reader cannot tell which is authoritative.
2. **Wrong command for the claim** — **SC-6** (C#/`super_types`) proven by a `this`-receiver measurement;
   **XL-3** relies on a script that never mentions it; **XL-5**'s "no fixture" claim is proven by an
   admission gate.
3. **RV-B-1** is worth a second look: `declaredAtLine` (the field it says it added) is already present
   **3×** in the 0.2.4 tree, so the fix's claimed new surface partly predates the release.
4. **SEM-3**'s claimed pre-state ("did not COMPILE") is **not reproducible** at v0.2.4 — `tsc --noEmit`
   is clean there.

## Side effects disclosed (all restored)

- The classification ran two gates that **write when executed**: `script/m61/verify-orphan-gates.ts`
  (rewrites `script/m61/orphan-baseline.json` + `validation/m61/results/V5.json`). It mutated HEAD's
  `orphan-baseline.json` and v024's copies of both files. **All three were restored byte-for-byte**
  from `git show <ref>:<path>` and verified (`git status` clean; `cmp` identical to tag for v024).
- `BB_DATA_DIR=$PWD/.g3data` for G-3 created `.g3data/` in both trees. The **v024** copy was removed
  (verified to contain only files written by this run). The **HEAD** `.g3data/` **already existed**
  (Dec 5 19:34) and was left alone — not mine.
- `verify-package-install.ts` at HEAD was killed at 85 s **during its `prepack` hook**, which runs
  `npm run build`. It may have refreshed `dist/` (gitignored) and touched `wasm/` mtimes; `dist/`
  mtime moved to 17:05. **No tracked source file was touched** (all 226 modified paths pre-date this
  run except the baseline I restored).
- **No** `git checkout/reset/restore/clean` was executed. **No** file under `src/` or `script/` was
  edited by hand; `.cmp/v024` restored to byte-exact for every file I disturbed.

## Honest limits

- **Not measured at all:** G-9, G-8, G-5 (SLOW-UNRUN; G-5's own record says 4m8s), G-7's `touch` arm
  (deferred deliberately).
- **Not measured against 0.2.4:** all 28 `script/xl/` rows — those scripts do not exist at the tag.
- **RV-A-1, RV-B-3, L-4, SC-27, L-2, XL-4, XL-8, SC-25** have plausible defects at 0.2.4 but no
  release-relative execution, so their fix status **remains unproven**, not refuted.
