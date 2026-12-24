# `npm run verify` — what to keep, what to change, what to remove

**Status:** APPROVED and APPLIED (2026-12-22). The design below is implemented as the
verify orchestrator (`script/verify/run.ts` + `script/verify/gates.json`), the
tier commands (`verify:pr`, `verify`, `verify:release`, `verify:corpus`, `verify:all`,
`verify:changed`), the read-only default with the single evidence writer
(`evidence:update`), and input-fingerprint freshness. Section 1 records the chain as it
was measured before the redesign; the live contract is `docs/VERIFICATION.md`.
**Purpose:** make the verification chain a bounded, repeatable check that gives the
same answer tomorrow and to a contributor on another machine — not a multi-day
re-stamping exercise.

## 1. Measured state of the chain today

| measure | value |
|---|---|
| steps in `package.json` `scripts.verify` | **386**, chained with `&&` (first failure stops the rest) |
| closure gates in the chain | 21 (each re-runs its own subordinate gates — 4 to 30 `verify-*` spawns each; some nest closure inside closure) |
| governance gates | 28 |
| `audit:*` scripts in the chain | 32 (mostly M14 analyzer audits) |
| gates that write into `validation/` | 312 of the `verify-*` scripts |
| tracked evidence files under `validation/` | **15,173** of 23,728 tracked files (147.8 MB tracked; 11 GB on disk) |
| evidence records with `currentCommit` | 401 |
| evidence records with `sourceFingerprint` | 104 (the fingerprint mechanism exists, used by ~1/4 of records) |
| gates that query git history (`rev-parse` / `merge-base` / `cat-file` / `is-ancestor`) | 339 |
| files referencing the local corpus root / `bb_tests` | 2,229 |
| evidence-only commits in the last 90 days | **617** (of which commits touching `validation/`: 3,581 of 20,464) |
| steps in `verify:fast` (the PR/CI bar) | 35 |
| last full recheck: previously failing steps still red | 50, **none of them in `verify:fast`** |

## 2. Why a full verify takes days (root causes, not excuses)

1. **Commit identity is the freshness key.** A record is "fresh" only if
   `currentCommit` is HEAD (or an ancestor counted as "landed") and, for closure
   gates, **all** evidence of a milestone shares **one** commit. So:
   - fixing one gate and committing makes every other record of that milestone
     stale — including records for gates that were green;
   - re-running one verifier stamps it at the new HEAD and breaks the
     "one commit consensus" that a closure gate just checked;
   - a merge or history rewrite invalidates every record at once.
   This is a self-invalidating invariant: **the state "green" is destroyed by the
   act of recording that it is green.** It is the mechanical reason a single
   commit's fix turns 19 lanes red (measured this session: `m61/project-lane-ledgers
   --check` reported "drifted: 19 lane(s)" after one fix commit).
2. **Closure gates re-run their subordinates; the chain runs them again.** Up to
   30 spawns per closure gate, in series, after the content gates already ran.
   The 386-step chain is really several thousand process launches.
3. **386 × process start + fail-fast `&&`.** ~0.5–2 s of `npx tsx`/`bun` startup
   per step before any check runs; `&&` means one red step hides the remaining
   385, so a full pass must be repeated just to see the next failure.
4. **Gates write into tracked evidence by default.** Running the chain dirties
   hundreds of `validation/` files. Any later gate that checks "working tree is
   clean" (several do) or compares the ledger to disk can then fail because of the
   previous gate's output.
5. **Host-corpus and host-timing gates are in the default chain.** m19 (8 gates)
   needs `aspnetcore` and `intellij-community` checkouts; m20.C2 needs `flutter`
   and `intellij-community` snapshots; m35.S1 has a latency budget that fails when
   the machine is at load 12–16. These are not product defects — they are
   environment-dependent, and they cannot be made green by code.
6. **One input is not even in the repository.** `m36/verify-governance.ts` reads
   `validation/m36/results/manifest.json`, which was never committed (the commit
   that added M36 says so); only a stale copy exists in an old checkout with a
   commit SHA that is not in this history.

## 3. Decision table

### REMOVE from the default chain (moved to a separate release/corpus tier — not deleted)

| item | count | honest reason |
|---|---|---|
| **Closure gates** (all `verify-closure*.ts`, `m15/verify-matrix-coverage-closure.ts`) | 21 steps | They only check bookkeeping consistency (ledger == evidence == one commit). They add no product-behaviour signal beyond what their subordinates already assert, and they encode the commit-identity invariant that makes the chain self-invalidating. They still have value **once per release**; they do not belong on every run. |
| **Governance gates** (`*/verify-governance.ts`, `m10` governance) | 28 steps | Same category: ledger/schema conformance, not behaviour. One script in the release tier covers all of them. |
| **Corpus-dependent gates** (m19 ×8, m20.C2 and anything reading `resolveOptionalCorpus`) | ~10 steps | They can only pass on a machine that has the clones. Default chain must be green on a clean clone. Run them when `BB_CORPUS_ROOT` is set. |
| **Timing-budget gate** (`m35/verify-s1-read-paths.ts` latency assertion) | 1 check inside a gate | Wall-clock budgets are a measurement, not a CI invariant; a loaded laptop fails them. Move the budget report to a benchmark tier; keep the non-timing checks in the default chain. |
| **m36 gates** | 4 steps | Their ledger input does not exist in the repository. Either commit the ledger first or drop the gates until it exists — a gate whose subject is absent is not a gate. |

### CHANGE (the actual fix for "future" speed and honesty)

| change | how | why |
|---|---|---|
| **Freshness = input content, not commit id** | make `sourceFingerprint` (hash of the gate's declared input files) mandatory for every evidence record; a record is fresh when the fingerprint of the declared inputs matches. Keep `currentCommit` as **informational metadata only**, never a pass/fail key. | A commit id says "green at some commit, unless anything in the repo moved"; a fingerprint says "green for exactly these inputs". The first is wrong for every gate whose subject did not change; the second is right for all of them. It is also what makes a history rewrite cheap (all records are still valid for the same content). |
| **Check mode by default, write mode by explicit command** | `verify` runs gates **read-only**: computes the result, compares with the stored record, fails on mismatch. `npm run evidence:update -- --lanes=m35,m43` is the only command that writes evidence. | The chain must not mutate the tree it is reporting on. Kills the "run dirties 300 files → next gate fails on dirty tree" cascade. |
| **Parallel orchestrator instead of `&&`** | one runner script that runs gates concurrently (bounded workers), enforces per-gate timeouts, prints every failure in one pass and a machine-readable report. | Removes fail-fast blindness and most of the 386× startup cost. |
| **Run only gates whose inputs changed** | `verify --changed` (default for day-to-day): a gate runs if any file in its declared input set changed since the last passing record, otherwise the stored record is verified by fingerprint and reused. | A typical change touches a few gates, not 386. This is the mechanism that keeps the chain fast in the future. |
| **Closures/governance as one aggregate** | `npm run verify:release` runs them once at one HEAD, plus `sync-ledger` for every lane. | Preserves the single-HEAD batch invariant where it actually matters (release) without paying for it on every fix. |

### KEEP (unchanged, because they caught real defects this session)

| keep | public evidence from this work |
|---|---|
| The ~300 behavioural `verify-*` gates (m12/m13/m14/m15/m16/m18/m24/m30/m32/m35/m40/m43/m61/m62 …) | They are the only thing that pins the product surface: every one of the fixes below was a *red gate* first. |
| m14 honesty chain (`audit:honesty`, `audit:fixture-coverage`, `audit:probes`, F1–F9) | Caught a **real fabrication** in the Go analyzer (a sibling-file fallback invented `calls -> Handle` for an interface method), dead node-type literals in the JS/Clojure analyzers, and a regex literal that had slipped back into `doc-engine.ts`. Those are real product defects, not bookkeeping. |
| Mutation / gate-selftest (`verify-gate-selftest`, `*-mutation.ts`) | A gate that cannot fail is not a gate; this is the rule that caught stale mutation anchors (m43 P1 anchored on a line that had moved; m18 X9 deleting a line that no longer existed). |
| `npm test`, `typecheck`, `build`, `verify:engine-dist-parity` | Cheap, and they pin the shipped artefact. |
| `verify:fast` (35 steps) | It is the working PR bar: 0 of the last recheck's failures were in it. |
| Declared-absence behaviour for missing corpora | The opposite (silent pass) is what produced the "m19 measured nothing" class of defect. Keep the honest BLOCK; just don't put it in the default chain. |
| Sealing of evidence (`writeSealed`, `seal-audit`) | Cheap integrity layer around the records; keep it in the write path. |

### ADD

1. `script/verify-run.ts` — the orchestrator (`--tier pr|deep|release|corpus`, `--changed`, `--workers N`, JSON report, per-gate timeout).
2. `npm run evidence:update` — the single writer of `validation/**/results` (replaces hand-sync per milestone; calls each lane's `sync-ledger` where one exists).
3. A **declared input set per gate** (one constant, e.g. `{ scripts: [...], inputs: [...] }`) so the fingerprint and `--changed` have an authority; today the inputs are implicit in each gate's code.
4. `verify:release` — deep + closure + governance + corpus (when present). Run by the owner before publish; not on every push.

## 4. Target chain shape

```
npm run verify:pr       # CI + contributors, ~2 min: typecheck, build, test, verify:fast, changed-only content gates (check mode)
npm run verify          # deep tier: local/nightly, all content gates, read-only, parallel; no closure/governance/corpus
npm run verify:release  # owner, on demand: deep + closure + governance + sync-ledger; refuses to start if the tree is dirty after writing
npm run verify:corpus   # machines with the clones (BB_CORPUS_ROOT); m19, m20.C2, timing budgets
npm run evidence:update # the only writer of evidence; explicit, per-lane or all
```

## 5. Migration order and acceptance criteria

1. Add the orchestrator and `--changed` + declared input sets. **Accept:** `verify:pr` runs in under 3 minutes on a clean clone with no corpora; `--changed` after a one-file source change runs only gates whose inputs include that file.
2. Add check/update split for evidence; make `verify` read-only. **Accept:** a full `npm run verify` leaves `git status --porcelain validation` empty.
3. Move freshness from `currentCommit` to `sourceFingerprint` for all records (backfill via `evidence:update` at one HEAD). **Accept:** committing an unrelated file after a green `npm run verify` keeps every record fresh; `--changed` runs zero gates for that commit.
4. Move closure/governance to `verify:release`, corpus gates to `verify:corpus`. **Accept:** `verify:release` still enforces ledger == evidence == one HEAD (the batch rule is kept where it belongs).
5. Then, and only then, SampleApp sanitization (see §6).

**What we give up, honestly:** the default chain no longer asserts "the ledger and evidence are mutually consistent at this exact commit" on every push. It still asserts every behavioural claim, and `verify:release` still asserts the bookkeeping at release time. That is the price of a chain that stays green when the repository is green.

## 6. Consequence for removing SampleApp and publishing

SampleApp is **not vendored client code in this repository** — it is a *local
checkout* (`~/SampleApp`) used as a corpus. Its name is in **787 tracked files**
(610 under `validation/`, 177 elsewhere). Product source mentions it only in
comments ("measured on SampleApp"); gates use it as a corpus row
(`m15` matrix `homeRepos`, `m11` corpus manifest, m12/m14 measurement scripts).

Removing it means:

1. **Working tree:** replace the name in gates/manifests/docs with a neutral
   corpus id (or drop the row); regenerate evidence that names it. Expect some
   m15/m20/m14 gates to change counts — that is a real change to their inputs,
   so their records must be re-earned.
2. **History:** a `git filter-repo --replace-text` (or equivalent) to remove the
   name from all commits. **This changes every commit SHA.**
3. **Evidence:** with `currentCommit` as the key, every one of the ~401 stamped
   records becomes invalid and the 21-closure/28-governance bookkeeping has to be
   re-stamped. With `sourceFingerprint` as the key (change #1 in §3), the
   records stay valid because the *content* they measured is unchanged, and only
   the records whose content actually changed are re-earned.
4. **Order:** do §3 changes **first**, then remove SampleApp, then run
   `verify:release` + `verify:corpus` (if corpora are present), then publish.
   Doing SampleApp first on the current commit-keyed chain multiplies the re-stamp
   work by the SHA change on top of the behavior change.

**Answer to "will verify be red again after removing SampleApp?":** with the
current design, yes — 787 files change and every SHA changes, so all commit-keyed
evidence goes stale. With the fingerprint-based design above, only the gates whose
measured content changes go red, and one `evidence:update` run settles it. That is
the reason to do the chain change before the sanitization, not after.
