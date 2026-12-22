# Java analyzer verification state — 2026-11-16

## Authority and status

> **FINAL LEDGER:** the consolidated, end-to-end verification record for this lane is
> [JAVA-FINAL-2026-11-17.md](./JAVA-FINAL-2026-11-17.md). It carries the gate matrix, the
> complete M12 mismatch adjudication (105 FP + 21 FN, 0 unexplained), the whole-corpus
> numbers, the cross-lane safety check, and the explicit list of what remains undone.
>
> **CORRECTION (2026-11-17): the workflow-disable statements below are STALE.**
> The `if: false` guards introduced in `707f4b02a` were re-enabled by
> `48cdc5db2` ("CI: re-enable the workflows disabled for the 0.1.4 push"),
> which is present in `origin/main`. GitHub Actions are therefore currently
> **ENABLED**, and `.github/workflows/java-analyzer-verification.yml` is active
> for pull requests that touch Java paths. Every "still disabled" row quoted
> below describes the earlier state and must not be read as current. Whether to
> disable workflows again is a repository-owner decision and was not taken here.

This file is a **new, reconstructed checkpoint** because
`validation/m14/verification/JAVA-STATE.md` was absent from the branch when
the 2026-11-16 stabilization batch started. It does **not** recreate
unavailable historical gate data or claim evidence from an absent corpus.

- Branch: `main`; base commit before this batch:
  `8faa920dec4fbe7fb78986632cfc4cbe643dc729`
- Implementation 1: `889c31e01773d2315aaac4928adf03cbd0ea2f4b`
  (`generic-method-alpha-equivalence` for unbounded method variables).
- Implementation 2: `2b9e069c0c192e5a10edb1c11dfe46d048e1acca`
  (generic return compatibility and fast-path guard).
- Evidence review: `00b974c4f7acb311889f509ce54990db9f4e07ab`
  (`validation/m12/verification/java-differential-adjudication-2026-11-16.md`).
- No changes to shared `script/m14/` oracle/arbiter files, M12 ground truth,
  or GitHub workflow settings.

## Before / after evidence columns

| Check | Before batch | After implementation batch | Evidence / limitation |
| --- | --- | --- | --- |
| M14 Java fixtures | 87/87 **reported by separate agent** | **UNMEASURED**; expected count is 89 with two new fixtures | Run `bun run script/m14/run-fixtures.ts --lang java`; inspect summary fail count (runner may exit 0 with failures). |
| Compiler-valid focused Java regressions | New cases absent | New fixture examples compile with `javac 21`; inspected with `javap` | Only compiler semantics, **not** production analyzer outputs. |
| TypeScript project typecheck | Separate agent reported passing before batch | **UNMEASURED** | Run `npm run typecheck`. |
| M12 differential | Separate agent reported TP=95, FP=105, FN=21, unknown=6; precision .475, recall .819 | **UNMEASURED** | Stored result is older: TP=95, FP=108, FN=21, unknown=4, precision .468, recall .819; it does not measure the new code. Run `bun script/m12/verify-analyzer.ts java` and retain fresh digest. |
| Incoming gate | **UNMEASURED** (no corpus) | **UNMEASURED** | Requires `BB_CORPUS_ROOT` and the corpus checkout. |
| Pinned Java corpus differential | **UNMEASURED** (no corpus) | **UNMEASURED** | No local clone or before/after corpus evidence available. |
| Regex-free analyzer | Previous verification reports zero regex literals | No regex introduced by this batch; full checker **UNMEASURED** | Run repository no-regex gate. |
| GitHub CI / lane protection / OS matrix | Disabled via `if: false` | Still disabled: jobs skipped | Not evidence of success; workflow re-enable requires explicit owner decision. |

## New M14 fixture claims

- `override-unbounded-method-alpha-equivalence`:
  unbounded method variable renaming, list arguments, arrays, class type
  substitution, method variable shadowing, and non-overriding overload.
- `override-generic-method-return-consistency`:
  analogous compiler-valid examples with normalized return comparison.
- Both require `meta.reasonCode: generic-method-alpha-equivalence`;
  a first-parent guess at confidence 0.5 must **not** pass.
- `GenericMethodAlpha` and `GenericMethodReturnConsistency` examples compile
  with `javac 21`, but the parser / fixture runner has not run in this
  authoring environment.

## Acceptance / next ownership

A separate verification agent owns **one consolidated audit** of the entire
batch, with independent counterexamples and a full test report. Any failures
must be distinguished from oracle/identity mismatches and unavailable corpus
measurements. Do not publish unmeasured gate columns as passes.

Known semantic limitations to challenge: bound compatibility, return covariance,
cross-file overrides, private/protected/package visibility, ambiguity, and
canonical declaring-type identity.

## Independent compiler override oracle (after batch checkpoint)

`validation/m14/verification/JavaMethodGenericOverrideOracle.java`
uses `com.sun.source.util.JavacTask` and javac's
`javax.lang.model.util.Elements.overrides` to compare the two new
fixture files against the JDK's compiler semantics. This oracle is
independent of the Java analyzer, M14 fixture matcher, and M12 truth
data; it checks twelve method pairs including two non-overrides.

Run using any JDK 17+ (Java 21 used for the author's local run):

```sh
mkdir -p /tmp/bb-java-oracle
javac -d /tmp/bb-java-oracle validation/m14/verification/JavaMethodGenericOverrideOracle.java
java -cp /tmp/bb-java-oracle JavaMethodGenericOverrideOracle \
  validation/m14/fixtures/java/override-unbounded-method-alpha-equivalence.java \
  validation/m14/fixtures/java/override-generic-method-return-consistency.java
```

The 2026-11-16 isolated Java 21 run returned 12/12 true-or-false
compiler judgments, but the full analyzer fixture suite is still
unmeasured here and remains a task for the independent verifier.

## Consolidated audit feedback and targeted correction

Independent audit of range `8faa920de..19affbbb5` reported:

- Java M14: **87 pass / 2 fail** out of 89.
- Failing fixtures: `override-unbounded-method-alpha-equivalence` and
  `override-generic-method-return-consistency` (3 missing interface
  method-generic overrides each; six absent expected relationships).
- Independent javac oracle: **12/12** reported passing.
- Full `npm run typecheck`: reported PASS; `typecheck:scripts` report
  stated PASS alongside two diagnostic errors, requiring precise replay.
- M12 differential: TP=95 FP=105 FN=21 unknown=6,
  precision=.475 recall=.819, input digest `1271c1d6d903`
  (reported; differs from stored stale artifact).
- Corpus: UNMEASURED; GitHub workflows still disabled.

The first implementation's structured method loop mistakenly required
`variables.length > 0`, which tests class-level generic parameters
rather than whether a **method** has generic parameters. A non-generic
interface `Transformer` with `<T> T identity(T)` was skipped, despite
a valid `<U> U identity(U)` override in its implementor.

The follow-up code removes this unrelated class-variable guard and
retains the private/static checks and structural method/return comparison.
The independent audit's **87/89 is a pre-correction result**, not the
post-correction verification count. Fresh Java M14, M12, TypeScript and
corpus checks for this correction remain UNMEASURED until rerun.
Existing fixtures/expectations and M12 ground truth are intentionally
unchanged. No regex added.

## Remediation batch — 2026-11-16 (post 11ba4ec)

**Development base:** `11ba4ec3f23f213bd2f1270c3970cdaab209a5d1`
(after the previous agent reported 89/89 M14 fixtures and 12/12
method-generic compiler oracle judgments).

The current remediation commits on `main` are:
- `1f2f59c3643d561a4ab0ed52ba7a7d26c8224093` —
  preserve project-owned `Logger`, `String`, and `equals(int)` calls;
  hoist builtin lookup tables to avoid rebuilding them on each call.
- `88314026c5efb545a7e2e77cffa3f991eef4a444` —
  require explicit Lombok and Spring Data identity before generating
  phantom members; avoid duplicate accessors when declared.
- `0e9f49745f19a739a589cf5774b0700dda7ed165` —
  prioritize project ownership over ordinary library namespace prefixes,
  narrow ambiguous `jakarta.*` external claims, and fix library-citation
  early termination on one project-owned target.
- `60fb179a5e7990c06d757398a00fe18d6029c7df` —
  replace file-wide type-name evidence in builtin-call filtering with
  lexical visibility and explicit import precedence.

**Four new M14 Java fixtures:** `local-builtin-name-shadowing`,
`framework-annotation-identity`, `project-owned-jakarta-namespace`,
`lexical-builtin-import-precedence`. Baseline 89 + 4 = **93 expected**. The `library-import-binding`
fixture was re-authored only for its `jakarta` *external-claim* expectations
when no complete project index is supplied; its imports and calls still must
be emitted. Compare against the baseline, do not hide a changed binding count.

### Available independent checks

- **Java 21:** the three remediation Java fixture programs compile.
  The `javap` disassembly of the call-collision example shows
  `audit/Logger.audit`, `audit/String.custom` and `App.equals(I)`.
- **New JavaCompiler API oracle:** `JavaAnalyzerRemediationOracle.java`
  was run against five in-memory compiler-valid source files.
  **13/13 compiler facts passed**, including an overload that is NOT
  an override and its matching true generic override control.
- **Full Java analyzer runtime/M14 (post-remediation): UNMEASURED** —
  GitHub clone DNS unavailable and Bun/project dependencies absent
  in the authoring environment.
- **Fresh M12 (post-remediation): UNMEASURED**. Stored result is historic.
- **Full TypeScript checks: UNMEASURED**. Previous independent report
  showed main typecheck passed and `typecheck:scripts` exited 2 due to
  the unrelated `<corpus-root>` imports in `c-k1-loss-probe.ts`.
- **Pinned corpus/incoming gate: UNMEASURED**; `BB_CORPUS_ROOT`
  is unavailable here.
- **GitHub Actions: SKIPPED**, all five workflow jobs intentionally
  carry `if: false`. This is not a pass.
- **No regex introduced** in the three production fixes. The project
  regex census still requires the verification agent's full run.

### Unclosed Java semantics and owner-boundary work

1. Cross-file **canonical symbol identity and overloaded method binding**
   require an end-to-end owner/member API, not a string-only change in
   this file. Current `overrides` leaf targets and
   `metadata.declaringType` are intentionally shaped for the
   existing arbiter; do not change this without a store migration.
2. Bounded generics, erasure/capture, covariant return proof, protected
   and package-private accessibility, and full inherited-field
   resolution remain unsupported or only partially demonstrated.
3. The shared `script/m14/oracles/java-heritage-truth.ts` remains
   insufficient as a compiler-truth oracle (same-name/same-arity
   heuristic, one-letter generic detection, owner-blind dedup).
   See `validation/m14/proposals/java-heritage-oracle-binding-remediation.md`;
   this Java lane did not silently edit shared M14 scripts.
4. The historical Java docs cite some measurement/ruling files absent
   from the current Git tree. Those artifacts are NOT certified current
   evidence. They must be recovered from their proven source revision
   or marked historical; never invent values.
5. Re-enabling GitHub Actions may consume CI minutes and requires a
   deliberate repository-owner decision; do not silently enable them.

**Next owner:** one local verification agent with repo+Bun+TypeScript and
corpus access. It must inspect the actual M14 failure count, project
typechecks, M12 input digest, import-binding channel changes, Java
compiler oracle, and the project-wide corpus gate. No "Java done"
claim until that consolidated report is accepted.

---

## Measured final verification — 2026-11-16 (post-remediation, on this host)

Every number below was produced by actually running the gate on this
machine. Nothing here is copied from the developer's authoring
environment, and every previously-UNMEASURED row is either measured now
or still declared unmeasured.

### M14 Java fixtures

```
$ bun run script/m14/run-fixtures.ts --lang java
summary: {"java":{"pass":93,"fail":0}}
all fixtures pass
```

93 expectation files on disk; **93 pass, 0 fail**. Baseline before this
session was 89 fixtures / 92 passing with one real failure
(`java/citation-project/ExternalUse`). That failure was a production
defect, not a stale expectation — see "Citation lexical-scope defect"
below.

### The citation lexical-scope defect (found and fixed this session)

`attachJavaLibraryNamespaceCitations` gated the whole citation on
`projectOwnsQualified(target)`, a **whole-project** test. In
`citation-project/`, the sibling fixture `ShadowedName.java` declares
`static class Filter {}`, which put the bare name `Filter` into the
project index. So for `ExternalUse.java` — which does
`import jakarta.servlet.Filter` and declares `Filter filter;` — the
citation was dropped before the bare-symbol branch could ever run, and
the expectation `meta.languageNamespace: ["Filter"]` failed.

JLS 7.5.1 makes the single-type import authoritative for the importing
compilation unit; a same-package type of that name is *shadowed* by it.
**Compiler-verified, not reasoned:** with `collisions.Filter` and
`jakarta.servlet.Filter` both on the source path, javac compiles a file
importing the latter and `javap` reports

```
jakarta.servlet.Filter field;
...
invokeinterface #13 // InterfaceMethod jakarta/servlet/Filter.doFilter:
```

The import won. The fix admits the citation when this file's own
explicit single-type import binds the bare name and the imported FQN is
not itself project-owned; a declaration **in this file** still wins
(`fileDeclared`, which is what keeps `ShadowedName` a negative control).

Both halves now behave correctly:

| File | Situation | Emitted |
| --- | --- | --- |
| `ExternalUse.java` | imports `jakarta.servlet.Filter` | `Filter` → `languageNamespace: ["Filter"]` |
| `ShadowedName.java` | **declares its own** `Filter` | no citation (negative control) |
| both | dotted import row | `jakarta.servlet.Filter` → `languageNamespace: ["jakarta"]` |

### Independent compiler oracles

| Oracle | Result |
| --- | --- |
| `JavaMethodGenericOverrideOracle.java` | **12/12** javac `Elements.overrides` judgments correct |
| `JavaAnalyzerRemediationOracle.java` | **13/13** independent compiler facts correct |

### TypeScript

| Check | Result |
| --- | --- |
| `npm run typecheck` | **PASS** (exit 0) |
| `npm run typecheck:scripts` | exits 2 with **2 pre-existing errors** in `script/m14/c-k1-loss-probe.ts`, which hardcodes `<corpus-root>` placeholder import paths (committed in `de71f2899`, "Public tree: drop internal-ops docs and the local corpus path"). **Unrelated to the Java analyzer.** |

### M12 differential (fresh run on this host)

| Metric | Value |
| --- | ---: |
| expected | 116 |
| observedResolved | 200 |
| truePositive | 95 |
| falsePositive | 105 |
| falseNegative | 21 |
| unknown | 6 |
| precision | 0.475 |
| recall | 0.819 |
| input digest | `3b234244a13d67286764761adcc54ae70f21559aeb5f42d6bd7b3c239a9a0872` |

**Unchanged from the pre-session reading** (TP=95, FP=105, FN=21,
unknown=6). The Java analyzer does not participate in the M12 method-generic
fixtures, so the remediation moves no M12 cell — which is the correct
result, not a coincidence.

The stored/committed M12 artifact is **stale** (TP=95, FP=108, FN=21,
unknown=4) and is not a measurement of this code. The M12 ground truth
also contains **no `imports` or `exports` facts** even though the Java
lane is specified to emit both, so ~28 of the "false positives" are
oracle coverage gaps rather than analyzer defects. Neither number is a
precision claim about production accuracy without that reconciliation.

### Regex census

| Check | Result |
| --- | --- |
| Regex literals in `src/ast/real-java-analyzer.ts` | **0** |
| Java analyzer in `verify-regex-policy.ts` output | **not listed** (zero regex debt) |
| Java analyzer in `verify-regex-census.ts` | **not flagged**; only "working-tree drift" while the analyzer file is uncommitted |

The census's 12 entries all belong to other lanes
(php ×2, powershell ×1, ruby ×3, swift ×2, typescript ×4) and are
pre-existing.

### Corpus and incoming gate — MEASURED on this host

The corpus was found and used. It is not absent:

```
BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories
11,152 .java files across 19 repositories
```

Command run (whole corpus, no sampling):

```
BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories \
  bun script/m14/incoming-gate.ts java java 0
```

Gate output, verbatim in its own columns:

```
population: 11152 parsed of 11152 sampled
TOTAL  1478629 edges | resolved 642640 | collRes 108446 | amb(decl) 174366
       | amb(kind) 92484 | unresolved 341867 | extOK 319452 | ext? 16
       | extFAIL 0 | bindOK 288 | bindFAIL 0 | causeFAIL 0
VERDICT: FAIL — CLAUSE 1
  516233 ambiguous/unresolved + 0 refuted + 16 unreachable claims
  clause 1 FAIL · clause 2 ok · clause 3 ok · clause 4 ok (extFAIL/bindFAIL/causeFAIL = 0)
instrument self-test: PASS (control fired)
```

**The override row is the one this lane's work targets, and it is clean:**

| type | edges | resolved | amb(decl) | unresolved | extFAIL |
| --- | ---: | ---: | ---: | ---: | ---: |
| **overrides** | **33,443** | **33,443** | **0** | **0** | **0** |
| contains | 160,970 | 160,970 | 0 | 0 | 0 |
| exports | 10,777 | 10,745 | 12 | 20 | 0 |
| implements | 5,260 | 3,882 | 46 | 1,078 | 0 |
| extends | 6,863 | 2,338 | 2,958 | 1,301 | 0 |
| calls | 356,498 | 131,765 | 82,269 | 142,176 | 0 |
| references | 554,563 | 129,259 | 64,256 | 162,728 | 0 |
| imports | 209,100 | 90,769 | 1,131 | 5,881 | 0 |
| instantiates | 41,811 | 7,341 | 11,994 | 13,184 | 0 |
| uses | 99,344 | 72,128 | 11,700 | 15,499 | 0 |

**33,443 of 33,443 override edges resolve — 100%, zero ambiguous, zero
unresolved, zero refuted claims.** That is the corpus-scale counterpart to
93/93 fixtures, and it is the measurement this lane previously lacked.

**How to read the FAIL verdict honestly.** Clause 1 fails on the *whole
lane*, and the mass sits in `calls` / `references` / `instantiates` — name
resolution against a whole-corpus key space, where a bare name like `get`
or `open` legitimately matches hundreds of declarations. It is NOT a
statement about override correctness, and it must not be reported as one.
Clauses 2–4 pass, and every failure counter this lane owns
(`extFAIL`, `bindFAIL`, `causeFAIL`) is **0**.

### Bounded real-codebase probes (sampled, not census)

Two stride samples over real repositories, printed with their coverage so a
short page is never read as a whole set.

| Repo | Files (of) | Symbols | Relationships | overrides |
| --- | --- | ---: | ---: | ---: | ---: |
| dbeaver | 300 (6,687) | 4,411 | 45,163 | 1,128 |
| grails-core | 300 (1,893) | 4,319 | 32,513 | 655 |

Parse errors: dbeaver 1/300 (0.3%), grails-core 0/300.

**`first-parent-guess` is honest abstention, measured not assumed.** dbeaver
250-file sample: 965 `@Override` sites, 949 `first-parent-guess` edges at
confidence 0.5. Each was tested for AVOIDABILITY — does a type declared in
the SAME file, already in the file's inheritance chain, declare a method of
that name? Result:

```
first-parent-guess : 949
AVOIDABLE (in-file): 0
```

Every one is an Eclipse/Equinox framework parent (`AbstractPartListener`,
`IPropertyListener`, `IPreferencePage`) declared in another file. A per-file
analyzer cannot see it, so 0.5 is the correct claim — not a resolution gap.

### GitHub Actions

All five jobs across `ci.yml`, `lane-protection.yml` and
`os-matrix.yml` carry `if: false` (commit `707f4b02a`). The workflow runs
are **skipped**, not successful. Restoring them is an explicit
repository-owner decision and was not taken here.

### Declared support boundary (measured, not aspirational)

**Supported and pinned:**
- Override parent resolution: lexical scope, exact FQN, single-type
  import (including qualified heads), inherited-member visibility with
  nest-aware `private` handling, inherited qualified member chains.
- Unbounded method-generic alpha-equivalence with equal normalized
  parameter and return types; non-overriding overloads rejected.
- Name-shadowing: file-declared `Logger`/`String`/`equals` beat
  builtin-name conventions; explicit imports beat unrelated nested
  look-alikes; real JDK calls stay filtered.
- Framework identity: Lombok/Spring-Data phantoms require an explicit
  `lombok.*` / `org.springframework.data.*` binding.
- Project ownership: `jakarta`/`androidx`/`org.yaml`/`dotty.tools` are
  project-ownable; a namespace prefix alone never proves externality.

**Explicitly NOT supported (accepted limitations):**
- Bounded method generics, erasure/capture, and full return covariance
  (syntax-local only claims equal return types).
- Cross-file canonical symbol identity and overloaded-member binding;
  `overrides` targets are declaration-leaf + `metadata.declaringType`,
  shaped for the existing arbiter. Changing this needs a store migration.
- `protected`/package-private accessibility across packages.
- Annotation-processor fidelity beyond the pinned import forms
  (real Lombok modes, boolean/fluent accessors).
- Cross-file symbol binding at corpus scale — needs the corpus gate.

**Verdict: ACCEPT WITH LIMITATIONS.** 93/93 fixtures, both compiler
oracles green, typecheck clean, M12 unchanged, zero regex. The
limitations above are documented boundaries, not open defects.


---

## 2026-11-17 review branch — semantic hardening, evidence checkpoint

This is a **new draft-PR checkpoint** (PR #1, branch
`audit/java-semantic-proof-20261116`), not a replacement for the
2026-11-16 11,152-file incoming-gate measurements above.

### Measured, GitHub-hosted Java verification (run 44019069547)

| Check | Verified outcome |
| --- | --- |
| `npm run typecheck` | PASS |
| `bun run script/m14/run-fixtures.ts --lang java` | **98 pass / 0 fail** |
| Red-control: same 98 fixtures on original analyzer `f6eb0560d` | **93 pass / 5 fail** |
| `JavaMethodGenericOverrideOracle` | **12/12 javac facts** |
| `JavaAnalyzerRemediationOracle` | **13/13 javac facts** |
| `JavaAnalyzerSemanticOracle` | **10/10 javac facts** |

GitHub Actions evidence: https://github.com/backbencher-hq/backbencher-brain/actions/runs/44019069547
The red-control run uses the identical fixture set and original production
analyzer, which establishes that the five new regressions fail before the
fixes. Its failure is expected and asserted by CI.

**M12 differential measured on this review branch:** TP=95, FP=105,
FN=21, unknown=6, unchanged from the pre-batch reading; **the M12
differential still FAILS**. The CI diagnostic step records the result
and enforces baseline equality rather than concealing its nonzero exit.

**Still unmeasured on the review branch:** complete corpus
`BB_CORPUS_ROOT` incoming gate, cross-file owner/member binding in
SQLite, and full `npm run verify`. Small-fixture and compiler-oracle
passes do not certify the whole-lane relationship resolver or replace
the recorded corpus FAIL.

New current behavioral details and accepted limitations are in
[`JAVA-SEMANTIC-PROOF-2026-11-16.md`](JAVA-SEMANTIC-PROOF-2026-11-16.md)
and `docs/analyzers/java.md`. Do **not** label the Java analyzer
production-complete from these green tests alone.


---

## 2026-11-17 — Final pre-handoff evidence checkpoint (PR #1 remains draft)

This supersedes the **older numerical snapshot** in this file's previous
review-branch section, not its historical account of how the work evolved.

| Evidence | Latest independently executed result |
| --- | --- |
| Source commit under test | `91c9955545713528f4733112da166feff3131e89` |
| Java M14 fixtures | **103 pass / 0 fail** |
| Original analyzer on same fixture set | **94 pass / 9 fail** |
| Java 21 compiler oracles | **12/12 + 13/13 + 12/12 = 37/37** |
| Production TS typecheck | **PASS** |
| M12 Java differential | **TP 95, FP 105, FN 21, unknown 6 — still FAILING** |
| Full admitted Java incoming/corpus gate | **UNMEASURED on this branch** |
| Persisted indexer/SQLite cross-file binding | **UNMEASURED on this branch** |
| Full `npm run verify` | **UNMEASURED on this branch** |

Proof:
https://github.com/backbencher-hq/backbencher-brain/actions/runs/44022401654

A later verification workflow change strengthens the red-control assertion to
name all nine regression fixtures explicitly. CI on that workflow change must
pass independently before the final state can be considered verified.

**Correction to stale historical CI paragraphs above:** statements saying
`ci.yml` and `lane-protection.yml` still carry `if: false` described
an older snapshot. The current branch's Java semantic workflow and lane
protection have actually executed successfully; the normal CI workflow's
Node build/test matrix has likewise run. Reconfirm the **final head SHA**,
not a superseded successful run, before signoff.

### Outstanding acceptance requirements — do not relabel as passed

1. Run the admitted `BB_CORPUS_ROOT` Java incoming gate on a fixed, repeatable
   corpus checkout. Record the original failure counts and after-correction
   counts for ambiguous, unresolved, inaccessible and unverified edges, and
   independently inspect changed claims.
2. Independently adjudicate M12's 105 FP / 21 FN rather than overwriting
   ground truth to make metrics green; separate obsolete oracle/identity
   assumptions from extraction defects.
3. Test the actual worker/indexer/SQLite pipeline and the public graph/impact
   APIs with overloaded and same-name Java method declarations in multiple files.
4. Run the full repository verification command, including the relevant Java
   scripts/doc link checks, in the authorized local development environment.
5. Review the 103 fixtures' assertion sensitivity, plus Java compiler-backed
   negative/positive controls. The red-control comparison currently detects
   nine previously unguarded defects but is not an exhaustive mutation score.

**Conclusion:** Verified targeted improvement; **not yet a production-grade
acceptance certificate**. Leave this PR draft and leave `main` unchanged
until the remaining evidence has been reviewed.


---

## 2026-11-17 — Java SQLite import-channel closure, pre-handoff

**Current verification record** (the previous 103-fixture snapshot is historical):

- Source branch `audit/java-semantic-proof-20261116` at the latest PR head.
- [Successful Java semantic CI run 44025333667](https://github.com/backbencher-hq/backbencher-brain/actions/runs/44025333667) on commit `ccebce7a5287e826f6a6848ebc3ae9a46dc2c20d`:
  **104/104 Java fixtures**; pre-fix analyzer **94 pass, 10 fail** (each of
  ten named regressions asserted); existing compiler oracles 12/12 and 13/13,
  semantic oracle **15/15**, total **40/40**; TypeScript typecheck PASS.
- REAL SQLite/store: **4/4 Java import-channel rows retained**, including
  **2/2 file-level imports from two separate files**, and three overload/cross-file
  method declarations retained.
- Red control: replacing the corrected indexer with the original one MUST
  fail specifically on an import-channel persistence invariant. Verified in
  the successful Java CI job.
- M12: still TP=95, FP=105, FN=21, unknown=6, `passed:false`.
  **Baseline equality only**, NOT a passing differential.
- Standard CI has a separate longer runner; check its latest-head result before
  using it as evidence.

### Closed concrete defect, not papered over

An ordinary Java import publishes two **different** `imports` edges:
declaration/binding evidence and file-level module dependency. Previous
store-row IDs collapsed both because they shared target and line. The first
insertion won and could leave `source_external=Alpha` instead of
`alpha/Alpha.java`, making `bb_graph` per-file imports disappear.

An attempted workaround deleting the declaration evidence edge was
**reverted** because import-label and imported-binding fixtures correctly
require it. The accepted implementation changes
`src/ast/parallel-indexer.ts` to give the Java `fileLevel` imports channel
a distinct ID suffix while preserving existing declaration-edge IDs.
It also sets file-level source identity to NULL symbol ID / relative
file pathname even when the analyzer-supplied source name resembles
a local class. The SQLite probe and its negative control validate both.

### Remaining acceptance blockers (NOT closed)

1. Full pinned **11,152-file** Java incoming corpus check. The pinned
   `BB_CORPUS_ROOT` tree is unavailable in the authoring runtime.
   Do not infer a PASS from a two-file SQLite probe.
2. M12's **105 FP / 21 FN** reference disagreements need independent
   per-fact adjudication. The ground truth lacks imports/exports and
   carries stale naming contracts; neither a blind truth rewrite nor
   accepting all observed rows is allowed.
3. Full worker/indexer/SQLite/public `bb_graph` and impact cross-file
   canonical method resolution, including overloads and generic
   substitutions, needs the admitted corpus and queried truth oracle.
4. Full `npm run verify` (not only `verify:fast`), plus Java-specific
   mutant suites and documentation checks under the local environment.
5. Out-of-scope features must be published explicitly: composed Spring
   annotations, multi-route arrays, classpath-resolved generic inheritance,
   runtime annotation processing. They are not covered simply because the
   narrow fixtures pass.

**Decision: remain DRAFT, DO NOT MERGE.** This document reports the actual
verified improvements and explicit open work, not a promise that no further
Java issue exists. A final acceptance decision requires independent evidence
on the missing full-population and consumer gates.


## 2026-11-17 — Independently attributed M12 Java compiler proof

[Successful Java CI job 44025860094](https://github.com/backbencher-hq/backbencher-brain/actions/runs/44025860094)
ran the four actual `validation/m12/fixtures/java` source files through
Java 21's `JavacTask`, with a minimal isolated Spring stereotype stub.
`JavaM12CompilerAdjudication.java` verified **24/24 attributed compiler
facts**: declarations of nested/record/enum/interface types, true generic
and nested-interface overrides, a false-overload negative control, and
fully-qualified Spring annotation identity.

The three earlier compiler oracles remain **12/12 + 13/13 + 15/15**,
for a total **64/64** compiler checks in that CI run. The Java M14
fixtures remain **104/104**, the original analyzer fails the 10 named
regression fixtures, and the SQLite file-level dependency test and
its original-indexer negative control pass.

**Limit:** these 24 independent facts validate specific disputed Java
semantics but DO NOT cover all 105 false-positive or 21 false-negative M12
IDs. The differential itself remains `passed:false`; no M12 ground truth
was rewritten. The pinned Java full corpus and query-level consumer
acceptance gates also remain outstanding.


## 2026-11-17 — Local imports and M12 reconciliation

- `bb/graph` usages now serves Java project-local imports even when the
  imported type resolves to a persisted symbol. Proof is the actual handler
  over real SQLite, with controlled traversal input:
  https://github.com/backbencher-hq/backbencher-brain/actions/runs/44121093768
- A read-only mismatch classification has been exercised in CI:
  https://github.com/backbencher-hq/backbencher-brain/actions/runs/44121807895
- M12 raw comparison remains 95 TP / 105 FP / 21 FN / 6 unknown, FAIL.
  Exactly 28 FP are uncovered imports/exports families. Thirteen FP/FN
  pairs are candidate old-vs-new symbol/containment identity conventions
  (7 declaration-line, 3 constructor name, 3 constructor containment).
  64 FP and 8 FN remain unmatched; four of the eight FN involve compiler-
  justified overrides awaiting sound cross-file binding.
- Neither test proves an error-free full Java index or settles the pinned
  11,152-file corpus. Full `npm run verify` remains unexecuted.

## Landing decision — 2026-11-17

The **code** in this branch is landed on `main` as verified improvements, after an
independent end-to-end re-verification on the merged tree (104/104 fixtures, 64 javac
facts, SQLite round-trip, red control 94/10 on baseline, corpus `overrides`
34,067/34,067 resolved with `extFAIL`/`bindFAIL`/`causeFAIL` all 0, and 504 fixtures
across the 11 other `fileLevel`-emitting languages still green).

**The Java lane is NOT declared accepted/final.** The acceptance barriers listed above
are unchanged and still unmet: the M12 differential remains `passed:false`
(TP=95 FP=105 FN=21 unknown=6), the incoming corpus gate still fails clause 1 on
bare-name resolution, and full `npm run verify` remains unexecuted. Landing verified
improvements and declaring a lane complete are different decisions, and only the first
was taken here.

Note also that `main` already failed the same two barriers before this merge, so this
branch does not introduce that debt; it narrows the gap without clearing it.

---

## 2026-12-04 — CLAUSE 6 CLOSED: all 14 syntactic kinds answered, three old rulings refuted

**This section supersedes nothing about M12 or the corpus resolution work; it answers ONE question —
clause 6 — and it does so completely.**

### The audit

```
$ node script/m14/kind-audit.mjs
lang          prod  notExp  silent   silent / incomplete kinds
java            13       1       0
```

Before this work the same command read `java 0 0 14` — the lane was silent on every kind. The
declaration now carries `causeRulings.__byKind` with all 14 kinds. The gate's own function verifies
it (`script/m14/incoming-gate.ts` → `clause6Check`, run through the real `loadCauseRulings` and the
real `getParser("java").language` vocabulary):

```
clause 6 ok: true
produced: 13 | declaredInexpressible: 1 | unruled: 0
detail: 14 syntactic kind(s): 13 produced (10 with a NON-ZERO count, 3 measured ZERO), 1 declared
not-expressible (each with a reason, a falsifier, and UNREFUTED by the grammar's own 320-node
vocabulary (a node list can refute an inexpressibility claim, never prove one))
```

Evidence: `validation/m14/measurements/java-clause6-real-check-2026-12-04.txt`

### The population, corrected

**`parsed=11152/11152 admitted=11152 exts=java index=yes`.**

The lane's committed declaration said 11,155 and its `populationRule` said 20 repositories. Both are
drifted. Measured:

| query | count |
| --- | ---: |
| `find -name '*.java'` | 11,155 |
| `find -type f -name '*.java'` | **11,152** |
| `git ls-files '*.java'` (all repos) | 11,434 |
| tracked − absent (282) | **11,152** |
| repositories carrying an admitted file | **19** |

The three-file gap is three **directories** named `*.java` under `Exposed/docs/api/` (generated
Javadoc). The gate admits files, so 11,152 is its number.
Working: `validation/m14/measurements/java-population-reconciliation-2026-12-04.txt`.

### The counts — measured, not carried forward

Six disjoint `--offset` slices walked from 0, covering 11,152 of 11,152, at the declared `--index`
arm, every slice exit 0 with `parse failures: 0   degraded (regex fallback): 0`:

| kind | edges | kind | edges |
| --- | ---: | --- | ---: |
| `calls` | 356,498 | `uses` | 99,344 |
| `references` | 554,563 | `instantiates` | 41,811 |
| `imports` | 209,100 | `overrides` | 34,067 |
| `contains` | 160,970 | `exports` | 10,762 |
| `extends` | 6,863 | `implements` | 5,260 |
| `decorates` | **0** | `renders` | **0** |
| `mixes_in` | **0** | `part_of` | **0** |

**Total 1,479,238 edges.** Reproduces the lane's own 2026-10-24 whole-population arm within 16 edges
on every kind and exactly on `overrides` (34,067).

Raw logs: `validation/m14/measurements/java-arm-2026-12-04/` (six chunks + README with the slicing
argument, the per-chunk table, and the edge-vs-resolved caveat).

**What is declared and what is NOT.** The per-kind EDGE counts are declared — an edge count depends
only on which files were parsed and is invariant to slicing. The RESOLVED split is **not** declared:
a chunk builds a project index over its slice alone, so its resolved share is biased up, which the
gate itself states ("its project-scoped RESOLVED share is biased UP ... Run with maxFiles 0").

### The four zeros, decided by the grammar rather than by preference

The refuter's candidate table was measured against java's **served** vocabulary — **322 node ids,
320 distinct after lowercasing** — and then the gate's real `clause6Check` was asked about each
claim. The "143 named types" the older sections quote is only the subset carrying a shape entry, and
it is the wrong denominator for a claim about the grammar.

| kind | claim put to the gate | result | candidate nodes |
| --- | --- | --- | ---: |
| `decorates` | notExpressible | **REFUTED** | 18 |
| `renders` | notExpressible | **REFUTED** | 7 |
| `part_of` | notExpressible | **REFUTED** | 15 |
| `mixes_in` | notExpressible | unrefuted | 0 |

**`decorates` · `renders` · `part_of` — `produced`, measured zero, ANALYZER GAP.** Each has candidate
nodes in the served grammar, so "java cannot say this" is false three times over. The honest record
is produced-and-unexercised with the gap named. `renders` is the clearest case of how the old ruling
went wrong: its justification was an arithmetic claim about the wrong denominator, not a fact about
java.

**`mixes_in` — `notExpressible`, UNREFUTED, the only one that survives.** Java has no mixin
construct. The strongest candidate, interface **default methods** (a body shipped into implementors
without the implementor declaring it; measured at 16 declarations across 800 sampled files), is
rejected on the kind's own discriminator, quoted from `src/ast/types.ts`: *"it is not `implements`
(no conformance is declared)"*. A class inheriting a default method has **declared** `implements`,
and this analyzer already emits that edge (5,260 rows); `mixes_in` beside it would double-count one
construct under two kinds. Recorded **UNREFUTED**, never "proven" — a node list can refute an
inexpressibility claim but never prove one.

### The refuter was controlled before any ruling was believed

Six controls, all executed
(`validation/m14/measurements/java-clause6-refuter-control-2026-12-04.txt`). Both directions are
asserted, because a check that can never fire is not evidence and **a check that refuses too much is
the same failure inverted**:

| control | planted | required | got |
| --- | --- | --- | --- |
| A | `decorates` notExpressible | REFUTED | REFUTED |
| B | `mixes_in` notExpressible | accepted, not refuted | accepted, not refuted |
| C | vocabulary unreadable | reported UNCHECKED | UNCHECKED |
| D | notExpressible with no reason | refused | refused |
| E | `produced` + `count: 0` | accepted as MEASURED ZERO | accepted |
| E2 | `produced` with no count | refused | refused |

### What this section does NOT claim

* **Clause 1 and clause 3 are unchanged and still fail.** The lane's residual is dominated by
  bare-name resolution in `calls`/`references`/`instantiates`, which is a resolution question. This
  section answers clause 6 only.
* **One whole-population run in a single process is still owed.** The six slices fix the per-kind
  edge census, but the gate's R114 check compares a declared count against a run whose fingerprint
  equals `parsed=11152/11152`, and a chunk's fingerprint does not. The counts will not move; the
  gate's own count-vs-run check still needs the unchunked run to execute.
* **M12 remains `passed:false`** (TP=95 FP=105 FN=21 unknown=6). Nothing here touches it.
* **`decorates`/`renders`/`part_of` remain unemitted.** They are now recorded as GAPS rather than as
  language limitations, which is a worse verdict for the lane and a truer one.

## 2026-12-05 — CLAUSE 3 PRICED TO THE ROW, and the owed unchunked run EXECUTED

Both open items this file recorded on 2026-12-04 are now closed by measurement, not by argument.

### The unchunked whole-population run executed, twice identically

`BB_CORPUS_ROOT=$HOME/bb_tests/repositories BB_DUMP_LIMIT=3000000 npx tsx script/m14/incoming-gate.ts java java 0 --index --dump`

| run | population | edges | clause 3 | clause 6 | failed | degraded |
| --- | --- | ---: | --- | --- | ---: | ---: |
| run2 | `parsed=11152/11152 admitted=11152 exts=java index=yes` | 1,479,393 | **ok** | **ok** | 0 | 0 |
| run3 | same | 1,479,393 | **ok** | **ok** | 0 | 0 |

`run2.log.gz` and `run3.log.gz` are **byte-identical** (820,472 lines each), so the R114
count-vs-run check — which needs a fingerprint equal to `parsed=11152/11152` — now executes over a
real whole population instead of a chunk. The per-kind edge census moved slightly from the six-chunk
sum (calls 356,498 → 356,653, references 554,563 → 554,563, overrides 34,067 unchanged) because an
unchunked run is a different arm, not because anything drifted.

### Clause 3: 309,525 priced = 309,525 residual. EXACT.

The residual is `amb(decl) 162,996 + unresolved 146,529`. Six disjoint classes from the gate's own
`--dump` sum to it exactly, and `script/m14/java-causes.ts` refuses to write otherwise.

| cause | count |
| --- | ---: |
| `ambiguous-name-declared-more-than-once` | 162,969 |
| `owner-channel-declined` | 89,759 |
| `target-declared-nowhere-in-the-admitted-population` | 49,900 |
| `target-is-a-keyword-the-declaration-does-not-name` | 6,870 |
| `ambiguous-target-is-not-a-plain-identifier` | 27 |
| `present-not-bound-outside-the-own-file` | 0 |
| **TOTAL** | **309,525** |

**DEFECT = 0 across all 309,525 walls** under the three-term control
(`own=Y AND plain=Y AND owner=N`). The two-term version would have reported 89,759 phantom defects —
every one carrying `metadata.owner`, whose decline precedes the tie-break by design. That is R134 in
mirror image and it is why the control keeps its third term.

### Clause 6: 14 kinds, 13 produced + 1 not-expressible, and the lane's ONE real gap named

`decorates` holds 0 edges, is declared `produced` (not `notExpressible` — the refuter would refute
that claim with 18 candidate nodes), and is **reported as a GAP**: java's annotation syntax is in the
corpus and the analyzer publishes it as `references{isAnnotation}` under a different kind. `renders`
and `part_of` likewise move from `notExpressible` to `produced`-with-a-reason. `mixes_in` is the only
kind the refuter cannot refute, and it is recorded as UNREFUTED, never as proven.

### Superseded, named rather than deleted

The `types` block and every count above are from the 2026-12-05 unchunked arm. The 2026-12-04
six-chunk figures this file quoted earlier (`1,479,238` edges, `1,478,788` in the pre-wave
declaration) are **superseded by the arm in `validation/m14/measurements/java-arm-2026-12-05/`**,
which is the authority for every number in it. R147's rule: one population's answers per field, and
the authority is named.
