# APPLY-ALL — the six indexer-plumbing defects, consolidated into one patch

**Status: NOT APPLIED. Nothing under `src/` has been modified.**
**Artifact:** `docs/second-lanes/APPLY-ALL-indexer-plumbing.patch` · 3 files · 22 hunks · 24 edit points
**Built against:** `4205bd8` (`parallel-indexer.ts`, `import-resolution.ts` and
`strict-absent-contradiction-restore.ts` are byte-identical at `9fcaad6`, so the context still holds)
**Regenerate:** `python3 validation/second-lanes/instrument/build-apply-all.py`

Six defects were proven across five documents, each with its own falsifier, and none could land because
`src/ast/parallel-indexer.ts` is a shared file this workstream may not edit. This bundle exists so the owner
reviews one artifact instead of six.

---

## 1. The six defects

| # | defect | file:site | rows | what moves | proof |
|---|---|---|---:|---|---|
| **1** | eight name-ladder passes ignore `metadata.importProjectFile`, so `applyImportFileClaims`' correct detachment is undone one pass later | `parallel-indexer.ts` 8 sites | **52** mis-binds | lua: 52 mis-bound → **0** | `lua/verify-i13-claim-guard.ts` |
| 1c | `leafUpdate` stamps no `bindingBasis`, so the EN-4 backfill (`:12820`) mislabels its rows `structural-declared-both-ends` | `parallel-indexer.ts` `leafUpdate` | **7** mislabelled | 7 rows relabelled `r2-bare-name-leaf` | same falsifier, §5 |
| **2** | `resolveDottedTargets` is never invoked by a FULL index (its only call site is the bounded path), so `applyClojureQualifiedExactBindings` — and the slash-only arm — is unreachable | `parallel-indexer.ts` after the ranked plan | **+4,721** | clj: 108 → **4,829** of 8,396 qualified calls | `clojure/verify-full-index-dotted.ts` (5 arms) |
| **3a** | `applyStrictAbsentContradictionRestore` compares `s.name` where the spelling lives in `s.qualified_name`, so the guard reports "project is silent" about a name the project declares | `strict-absent-contradiction-restore.ts:115` | **4,552** rows refused | claim no longer survives a real declaration | `clojure/verify-qualified-binding.ts` |
| **4** | `applyR1ScopingRefusal` withdraws every `r1` binding using a PATH premise, which cannot hold for a namespace language; the bindings were made and then destroyed | `parallel-indexer.ts` `unbind` (`:4631`) | **7,629** | php: 1 → **7,630** bound | `php/verify-fqn-edge-binding.ts` (5/5, 2 controls) |
| **5** | the external-claim gate UNBINDS the row and leaves the claim standing; any later binder re-binds it, and nothing re-checks the contradiction | `parallel-indexer.ts` (new pass) | **888** contradictions | scala: 5,806 → the genuinely mis-certified subset | `scala/oracle-scala.ts` ARM 4 |
| **5b** | the name arms never test the analyzer's TRUE external claim, so a `java.io.InputStream` import binds to a project `InputStream` by LEAF | `import-resolution.ts` 7 sites + `parallel-indexer.ts` 2 | **185** wrong binds | scala ARM 3 control-open: 185 → 0 | `scala/verify-arm3-control.ts` |

6 is a count of *defects*; the table has seven rows because **1c** is the separate one-line stamp the
claim-guard proposal records as its own smaller defect, and **5**/**5b** are the two halves the scala
document states as ARM 4 and ARM 3. They are bundled because they touch the same two files and the same
gate, and splitting them would make the owner re-review the same context twice.

---

## 2. Apply order — and why it is this order

The hunks are ordered inside the patch so that **no hunk's context is moved by an earlier hunk**, and the
apply order below is what that requires. `git apply` processes hunks in file order; the patch is already
sorted, so a plain `git apply` is correct. Do not reorder.

```bash
cd <corpus-root>/mcp/backbencher-brain
git apply --check docs/second-lanes/APPLY-ALL-indexer-plumbing.patch   # proves it lands
git apply         docs/second-lanes/APPLY-ALL-indexer-plumbing.patch
npx tsc --noEmit -p tsconfig.json                                      # must exit 0
```

| step | hunk(s) | why it must come here |
|---:|---|---|
| 1 | **H2** — `resolveDottedTargets` in the full pass | Cheapest, and it unlocks clojure: without it four lanes' fixes stay unobservable. It inserts at a point no other hunk touches. |
| 2 | **H3** — strict-absent `qualified_name` | One column, upstream of every lane that emits a `strict-absent` claim. Must precede the scala hunks so H5/H6 read refuted metadata rather than claims H3 would have retired. |
| 3 | **H1 + H1c** — claim guard at 8 sites + `leafUpdate` basis | Independent of 1-2 in behaviour, but the largest diff (11 hunks); landing it after the two one-liners keeps the review diff legible. |
| 4 | **H4** — php `applyR1ScopingRefusal` exemption | Touches only `:4631`, far above everything else. Position is immaterial; kept last for review order. |
| 5 | **H5** — scala ARM 4 claim refutation | **Must run after every binder in the resolution phase** — it is a post-binding refutation, so it is inserted at the phase tail (before the cross-language evidence call). |
| 6 | **H6** — external-claim guard at 9 binding sites | Must precede H5 at runtime: H6 stops a claimed row being bound by leaf; H5 cleans up rows already bound. In the file H6 is spread across two files, so it is the last block. |

**H5 and H6 are a pair and must land together.** H6 alone leaves the 5,806 already-contradictory rows in
place; H5 alone stops future contradictions but does not prevent the leaf binds. Both are
language-agnostic and neither can lose a binding.

---

## 3. Verification performed on this artifact

| check | result |
|---|---|
| `git apply --check` (today's tree) | **applies cleanly** — 3 files, 22 hunks, 0 drift |
| `patch -p1 --dry-run` | **applies cleanly**, all 3 files |
| patched-tree `npx tsc --noEmit -p tsconfig.json` | **exit 0** (scratch copy of `src/`, never the real tree) |
| unpatched baseline `tsc --noEmit` | exit 0 — so the patched result is not inherited |
| every injected statement PREPARES against a real store | **10/10** — `validation/second-lanes/instrument/verify-apply-all-sql.ts` |
| the `-` lines in the diff | exactly **2** real deletions (`WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`, and `AND s.name = ...`), each re-added in widened form on the next line; the rest are `---` file headers. **No line is deleted without a replacement.** |

No hunk drifted. The clojure and php lanes' own patches also still apply to today's tree (verified
separately: `git apply --check` → hunk #1 at offset 2 in each), so this bundle is a superset of both,
re-anchored so the offsets cancel.

---

## 4. Acceptance test — after applying, re-index and assert **bound rows are NON-DECREASING**

The invariant is `validation/second-lanes/instrument/stage-invariant.ts`, and the rule it encodes is:

> after the binding phase, a refusal pass may not reduce the number of bound rows unless it NAMES the
> class it withdrew and that class is accounted for.

```bash
# 0. capture the BEFORE numbers (the SQL verifier and the census both read a store read-only)
npx tsx validation/second-lanes/instrument/census-apply-all.ts <brain.db> <projectId> <label>

# 1. re-index — the owner's call, not this document's. `bb index --force` on the lane corpus.

# 2. the invariant: every withdrawal named, and no single class swallowing the store
npx tsx validation/second-lanes/instrument/stage-invariant.ts <brain.db>
#    exit 0 = every reduction is named by a refusal stamp
#    exit 1 = a reduction with no recorded reason

# 3. the same census AFTER, and diff the two
npx tsx validation/second-lanes/instrument/census-apply-all.ts <brain.db> <projectId> <label>-after
```

**The assertion, stated exactly.** For every `<label>`, `bound_after >= bound_before`. A patch that
*refuses* rows is expected to keep this true because hunks H1/H1c/H4/H6 only change WHICH candidate a
statement accepts, and H5/H3 only remove a claim — none of them converts a binding into an unbound row
except H6, and H6's removals are the 185 leaf-collisions whose binding was wrong. If `bound_after <
bound_before` for a lane whose rows H6 does not cover, the guard is too wide: it must not touch a row
whose claim is ABSENT (`IS NOT 1` is 0 for a missing key and for NULL, so it should not).

`stage-invariant.ts` prints the per-class check that catches the original failure mode:

```
WARN  a single refusal class holds more than 5% of this store's bound rows:
          7891  refused-r1-bare-leaf-unscoped  (10.04% of bound)
```
That warning stands on the **unpatched** php store and is precisely defect 4; after the patch the class
must fall from 7,891 and `bound` must rise by ~7,629. The instrument does not decide whether a withdrawal
is a bug — it makes the largest unexplained decision impossible to miss.

---

## 5. What this bundle does NOT do

- It does not touch `brain_import.is_external = 1`, the *second* reason php reachability is empty. That
  filter changes every lane's reachability verdicts and needs its own falsifier (`PATCH-fqn-edge-binding.md` §4).
- It does not delete the lane-local `src/ast/clojure-qualified-binding.ts`. Defect 3's recommended fix is
  **(c) both**: H3 is the fix, the lane arm is the belt for stores already written.
- It does not claim 4,829 clojure bindings is the *correct* number — only what the sequence produces.
  473 ambiguous and 3,379 undeclared rows stay unbound by design.
- It does not run `bb index` and does not commit.

## 6. Provenance

| document | defect(s) |
|---|---|
| `docs/second-lanes/PROPOSAL-indexer-plumbing.md` | 1-5 (the umbrella; §"THE COUNT") |
| `docs/second-lanes/PROPOSAL-i13-claim-guard.md` | 1 + 1c, site table for the 8 ladder statements |
| `validation/second-lanes/php/PATCH-fqn-edge-binding.md` + `fqn-edge-binding.patch` | 4 |
| `validation/second-lanes/clojure/PATCH-dotted-full-index.md` + `patch-dotted-full-index.diff` | 2 |
| `validation/second-lanes/scala/PATCH-arm3-leaf-collision.md` | 5b (ARM 3); 5 (ARM 4) is `PROPOSAL-indexer-plumbing.md` §"Defect 5" |

**Rows recoverable, summed with no double counting** (defect 2's +4,721 already contains the 170 rows
defect 3a is about, so 3a contributes no *additional* full-index bindings — it is what makes them survive
on the BOUNDED path and in stores already written):

```
defect 2   (clojure)   +4,721  qualified calls newly bound
defect 4   (php)       +7,629  file-level imports no longer withdrawn
defect 5   (scala)        888  contradictions retired, binding preserved
─────────────────────────────
newly bound or newly justified  13,238
defect 1   (lua)           52  mis-binds corrected to 0 (not new bindings)
defect 5b  (scala)        185  wrong binds removed (not new bindings)
defect 3a  (clojure)      170  calls that stay bound instead of being re-refused
defect 1c                  7  rows relabelled to the pass that made them
```
