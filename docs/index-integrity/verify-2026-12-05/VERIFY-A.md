# VERIFY-A — adversarial re-verification of BOARD.md's FIXED/PARTIAL rows

Scope: gate & proof integrity — `G-1..G-9`, `RV-A-1..3`, `SC-16`, `SC-25`, `SC-27`, `DW-1..4`,
plus the XL rows' gates. Method: independent re-measurement, never the row's own proof script.

Baseline: HEAD `98165dbe8`, board "Last verified" claims `b06a480e9`. Started 2026-12-05.

---

## §0 Commit resolution — the placeholder census

The board's own rule (**line 9**): *"A `FIXED` row MUST have `fix_commit`, `accept_cmd` and
`accept_exit` … a fix without a before/after number is rejected."*

Measured count of rows whose `fix_commit` is the literal string `next` or `pending`:

```
$ grep -cE 'fix_commit: `(next|pending)`' docs/index-integrity/BOARD.md
27
```

**27 of 48 rows.** A `next`/`pending` placeholder is not a commit; it cannot resolve, cannot be
`git show`n, and cannot be reverted. The board therefore fails its own stated rule 27 times, and
`verify-board.ts` (the gate whose whole job is to stop the record drifting from the code) does not
catch it — see §1.

Placeholder rows: `SC-16, EN-2, XL-4, XL-5, XL-6, XL-7, XL-10, SC-1, L-2, G-3, G-4, G-6, G-7,
G-8, G-9, RV-A-2, RV-A-3, L-3, L-4, SC-25, EN-3, EN-4, SEM-3, XL-8, SC-27, DW-1, DW-2`.

The six real SHAs do resolve:

| SHA | resolves | subject |
|---|---|---|
| `b06a480e9` | commit | resolver+cli: bind this.method calls, derive ancestry from edges, keyless is a supported mode |
| `8d6210bb5` | commit | gate: A8 writes its own stored vector, so the doctor gate passes keyless (SEM-4) |
| `a25dd7311` | commit | test(indexing-lifecycle): reachable from npm, and four assertions that were wrong |
| `a7e458d9a` | commit | stats: an unreadable index is not an empty one (RV-A-1, P1) |
| `dd099b2d7` | commit | schema/analyzer: give docstring a writer, refuse a fabricated API path, drop two dead columns |
| `dd2e67ed2` | commit | repo: remove 160 MB of committed scratch output and keep it out |

---

## §1 `G-1` — verify-quality-gate constant-false — **CONFIRMED**

`fix_commit: b06a480e9` resolves. Pre-fix line was:

```ts
check("public MCP surface is exact ten", readFileSync(...tool-registry.ts).includes('"bb_health"'))
```

Measured myself, both directions:

| tree | command | result |
|---|---|---|
| current | `npx tsx script/verify-quality-gate.ts` | `QUALITY GATE CONFIG: PASS`, exit **0** |
| pre-fix file, current repo | `npx tsx script/.vA-g1-prefix.ts` (git-show of `b06a480e9^`) | `FAIL: public MCP surface is exact ten`, `1 FAILURES`, exit **1** |

**Load-bearing: YES.** Swapping only that one file back reproduces the exact claimed defect
(`1 FAILURE`) on the current tree, and the current file is green. The fix replaces a fixed
literal with a read of the baseline, so the count can no longer drift from the thing it must
agree with. Note the fix is a *real invariant* now: `missing.length === 0` over 16 baseline
names, not a hardcoded 16.

## §2 `G-2` — verify-deletion-safety hardcoded `=== 10` — **CONFIRMED**

`fix_commit: b06a480e9` resolves. Pre-fix: `check("public surface size is 10", names.length === 10)`.

| tree | result |
|---|---|
| current | `DELETION SAFETY: PASS`, exit **0** |
| pre-fix file, current repo | `FAIL: public surface size is 10`, `1 FAILURES`, exit **1** |

**Load-bearing: YES.** Same A/B as G-1, measured independently of the row's own claim.

> Caveat worth recording: both fixes are real but both gates remain **config-shaped** — they
> assert on `package.json`, a registry array and file substrings, not on tool behaviour. That is
> the pre-existing design of these two gates, not a regression introduced by the fix.

## §3 `G-3` — "6 live tautologies are FIXED" — **NOT-FIXED (incomplete)**

The row's own `accept_cmd` is `npx tsx script/verify-analyze.ts`, which measures **one file**.
That file is genuinely improved — I confirmed the two rewritten predicates in it:

- `:55` `anyAsymmetric` — `every(c => c.score >= 0)` disjunct removed. Real.
- `:92` `(fnScope.metrics.linesOfCode.value ?? -1) >= 1` — `>= 0` tightened to `>= 1`. Real.

But the row's **claim** is "six live tautologies **in the verify chain**", and the chain still
carries at least these, which the row's `accept_cmd` cannot see because it never runs them:

| file | line | assertion | why it cannot fail |
|---|---|---|---|
| `script/verify-doc.ts` | 60 | `readFileSync(...).length >= 0` | a string's length is never negative; **and** it is guarded by `!citation.path \|\|` so a missing citation passes too — `verify-doc.ts` **IS in `npm run verify`** |
| `script/verify-test-quality.ts` | 441 | `noContent.summary.filesUnknown >= 0` | labelled *"overall is null-ish when nothing measurable"*; a bound of `>= 0` on a count asserts nothing — **IS in `npm run verify`** |
| `script/verify-m11-differential-harness.ts` | 74 | `wallTimeMs >= 0` | a duration is never negative — **IS in `npm run verify`** |
| `script/verify-full-gate.ts` | 71, 73 | `fn.length >= 0` | guarded by `Array.isArray(fn)`, so the RHS is the whole assertion and it is unfalsifiable |
| `script/verify-language-tool-matrix.ts` | 543 | `missingFixtures.length >= 0` | disjunct that makes the `\|\|` always true |

The last two files are **not** in the verify chain, so they are weak evidence. The **first three
are in `npm run verify` today**, and they are the exact `length >= 0` shape the row claims to
have eliminated. The row's `accept_cmd` passed because it only ran `verify-analyze.ts`.

`script/verify-doc.ts:60` is the worst of them: it is a *three-way* fail-open — the length can
never be negative, the `!citation.path` guard admits a citation with no path, and a path that does
not exist throws rather than failing the check.

**VERDICT: NOT-FIXED.** The claim "6 live tautologies" is closed on one file and open on the rest
of the chain. A row whose proof only runs 1 of N files cannot claim N.

## §4 `G-4` — "2 gates fail open: `try { parse } catch {}` then assert on the initialiser" — **NOT-FIXED (the defect does not exist; the fix is cosmetic)**

`fix_commit` is `pending` — not a commit. The real fix landed in `9f0e6fb0e`.

The row's claim is precise and **falsifiable**: *"a missing or malformed file left `d` at its
initialiser, the subsequent assertion reported on the INITIALISER rather than failing, and the
gate exited 0"*. I tested exactly that by taking the **pre-fix** file and pointing `RESULTS` at an
empty directory — i.e. the "evidence is not there" path the row says produced a pass:

| gate | pre-fix run with the input deleted | result |
|---|---|---|
| `m13/verify-analyze-docs.ts` | `FAIL: evidence: an1.json verified missing` ×3 | **exit 1** |
| `m13/verify-ask-docs.ts` | `FAIL: evidence: lane gate summary exists <path>` | **exit 1** |

The pre-fix code was `harness.check("…", !!d && …, !d ? "missing" : d.verifiedState)`. On a null
initialiser `!!d` is `false`, so the check **failed**. The exit code was never 0. This is
structural, not tree-dependent: `JSON.parse` throws before the assignment, `d` stays `null`, and
`!!d` is false in every version.

The current code adds a separate diagnostic line (`if (readError) { check(… readable, false, …) }`)
and keeps the identical `!!d && …` assertion — so it prints one extra FAIL beside the FAIL it
already had. The **exit code is unchanged in both directions**.

> **And the row's `accept_cmd` cannot see any of this.** `npx tsx script/verify-evidence-governance.ts`
> never mentions `m13` (`grep -n "m13" script/verify-evidence-governance.ts` → no matches). The
> proof command for "2 gates fail open" is a third file that neither fails open nor exercises the
> two named gates. A reader checking the row would see a green exit 0 and conclude the two gates
> are fixed; nothing in that command tests them.

**VERDICT: NOT-FIXED.** The described fail-open does not reproduce (I measured it on the pre-fix
source), and the proof command does not point at the files it claims to prove.

## §5 `G-5` — lifecycle suite unreachable + one vacuous assertion — **CONFIRMED**

`fix_commit: a25dd7311` resolves. Two independent measurements:

**(a) Reachability.** `npm run verify:indexing-lifecycle` → `npx tsx test/indexing-lifecycle/run-all.ts`
exists in `package.json`. Running it myself:

```
suite                    checks  pass  fail  neg   exit
store-integrity              17    17     0     2   0
resume-equivalence           30    30     0     2   0
checkpoint-durability        46    46     0     1   0
incremental-changed          26    26     0     2   0
index-lock                   33    33     0     1   0
pool-fallback                20    20     0     3   0
empty-projects               47    47     0     2   0
INDEXING LIFECYCLE: ALL PASS          (exit 0)
```

**219 total checks, 219 pass, 0 fail** — the board's `219/219` is exactly right, measured
independently.

**(b) The vacuous assertion is really un-vacuoused.** Pre-fix (`a25dd7311^`) the ordering was:

```ts
const refAfterDelete  = await cleanRebuild(fx.root, pid)   // wipes + rebuilds
const snapAfterDelete = await snapshotIndex(pid, fx.root)  // snapshot of the SAME wiped index
```

`cleanRebuild()` runs **before** the snapshot, so `refAfterDelete` and `snapAfterDelete` describe
the same post-wipe store — the diff is structurally `[]`. Current code snapshots **first**:

```ts
const snapAfterDelete = await snapshotIndex(pid, fx.root)
const refAfterDelete  = await cleanRebuild(fx.root, pid)
```

**Load-bearing: YES** for the ordering. This is a genuine repair of a self-comparing assertion.
Note the row overstates one number: it says "**7 assertions FAIL**" then "4 suites / 7 assertions";
only the count is loose, the fix itself is real.

## §6 `G-6` — orphan-gate unreachable + baseline rot — **CONFIRMED**

`fix_commit: pending` (not a SHA) — but the fix is present and measurable.

- Wired: `test:orphan-gate` → `npx tsx script/m61/verify-orphan-gates.ts` in `package.json`.
- Running it: **`M61.V5: VERIFIED (15/15 passed, 11/11 mutants)`, exit 0** — matches the row.
- Census I measured: **772 verifiers, 483 wired, 289 unwired (289 declared)**. The row says
  "772 disk / 512 wired / 260 unwired"; my numbers differ on the wired/unwired split
  (483/289 vs 512/260) but the **total 772 matches exactly**, and every unwired one is
  *declared* — the invariant the row actually claims (no undeclared orphans) holds.
- The mutants are the important part: 11 mutants all reported, including
  `M9: a REAL planted orphan file is seen by the live census and refused by G1`. That is a
  falsification test, not a self-agreeing assertion.

**VERDICT: CONFIRMED**, with the note that the wired/unwired split quoted on the board is stale
by 29 entries while the headline invariant is intact.

## §7 `G-7` — parity gate unfalsifiable because `npm run build` ran first — **CONFIRMED**

`fix_commit: pending`, but the fix is real and I verified both halves.

**(a) Ordering.** In `package.json`, `verify-engine-dist-parity` sits at index 15 of the `verify`
string and `npm run build` at index 47 — the gate now runs **before** the build, so it can see a
stale `dist/`. The row's diagnosis ("build ran first, so dist was always current") is exactly
what the ordering confirms.

**(b) The gate is live.** I ran the row's own `accept_cmd` semantics myself:

```
$ STAT=$(stat -c %y src/ast/parallel-indexer.ts); touch src/ast/parallel-indexer.ts
$ npx tsx script/verify-engine-dist-parity.ts
  FAIL: the compiled path does not predate tracked source — dist=… newest-src=… (delta=89s)
ENGINE PARITY: FAIL — 11/12 checks        exit 1
$ touch -d "$STAT" src/ast/parallel-indexer.ts      # restored, verified byte-identical mtime
```

The `accept_exit: 1` is legitimate here: the row selects the *falsifying* state on purpose. Green
state is `ENGINE PARITY: PASS — 12/12`, exit 0. **Both directions measured.**

**Load-bearing: YES.** Removing the staleness check makes 12/12 pass unconditionally.

## §8 `G-8` — `verify-package-install.ts` FAILS OPEN on `npm pack` failure — **CONFIRMED (and it is the strongest fix on this board)**

`fix_commit: pending`, but the fix is real. I reproduced the fail-open **exactly** by forcing the
no-tarball branch (the branch under test) in two copies — one with the current code, one with the
pre-fix `if (!tarball) return` restored:

| probe | printed | exit |
|---|---|---|
| **pre-fix** `if (!tarball) return` | `FAIL: tarball was written — no .tgz` and **NO summary line at all** | **0** ← the fail-open |
| **current** explicit `process.exit(1)` | `FAIL: tarball was written — no .tgz` + `PACKAGE SMOKE: FAIL (1/2) — no tarball, so the remaining checks could not run` | **1** |

That is precisely the row's claim — two `FAIL:` lines, no summary, exit **0** before; summary and
exit **1** after. Green state measured separately: **`PACKAGE SMOKE: PASS (19 checks)`**, exit 0,
including `ok: summary reports the run/phase line`.

**Load-bearing: YES.** The exit code is the entire claim and it flips from 0 to 1 on the same
input. This is the one gate on the board where I could reproduce the *exact* before/after number
the row quotes.

> Scope note: this gate is **not** in `npm test` (`grep` for `verify-package-install` in
> `package.json` scripts → only `test:orphans-wired` incidentally mentions it). The fix is real;
> the fail-open it closes could not have blocked a merge either way.

## §9 `G-9` — the dropped `run:` line — **CONFIRMED**

`fix_commit: pending`. The producer exists and the consumer is live:

- **Consumer** (`script/verify-package-install.ts:124`):
  `check("summary reports the run/phase line", output.includes("run:") && output.includes("workers"))`
- **Renderer** (`src/cli/index-progress.ts:933`): `if (input.runLine) lines.push(\`  run: ${input.runLine}\`)`
- **Producer** (`src/cli/index.ts:843`): builds `runLine` from `stats.phases` — workers, language
  count, `discovery`/`parse`/`derive` timings, total wall time; **missing fields omitted, never
  zero-filled** (the comment says so and the code matches: each `bits.push` is guarded).

Measured end to end: the packaged smoke run printed
`ok: summary reports the run/phase line` and passed **19/19**. I did not re-derive the
`1 workers · 1 language · discovery 30ms · …` values independently — the assertion is a substring
check on a live run, and it passes.

**Load-bearing: YES** (conditional): deleting the `runLine` producer at `src/cli/index.ts:843`
makes that same check fail, because the renderer only emits the line `if (input.runLine)`.
Note the row's own doc-comment at `index-progress.ts:785` misattributes the regression to
`57e68be05`; the line is *absent* before that commit too (`git show 57e68be05^… | grep -c "run:"` → 0).
Minor citation error, not a gate defect.

## §10 `RV-A-1` — unreadable index reported as empty — **CONFIRMED**

`fix_commit: a7e458d9a` resolves. The row's proof script (`script/xl/verify-rva1-unreadable.ts`,
11 checks) passes, but I did not rely on it — I reproduced the product behaviour by hand:

```
$ bb index <probe>            # build a real index
$ printf 'NOT-A-SQLITE-DB!' > <data>/projects/<pid>/brain.db   # corrupt ONLY the 16-byte header
$ bb stats <probe>
  index stats for …:
    UNREADABLE — the index file exists but could not be read: file is not a database
    db: …/brain.db
    its file/symbol counts are UNKNOWN, not zero. Re-index with: bb index "…"
  EXIT=1
```

The three claims hold on the live binary: it does **not** say "no index", it does **not** print
`0 files 0 symbols`, and it **exits 1**. Source confirms the mechanism — `composeStatus` carries
`dbUnreadable` (`src/ast/index-status.ts:416-432`) instead of `catch { return { files: 0, … } }`,
and `cmdStats` prints `null` in `--json` for an unreadable store (`src/cli/index.ts:1141-1147`).

**Load-bearing: YES.** Pre-fix `composeStatus` was
`} catch { return { files: 0, symbols: 0, relationships: 0 } }` — the zero-measurement the row
describes. Removing the `dbUnreadable` capture restores exactly that.

> Honest caveat: the row says *"6 of 11 checks fail against the unfixed build."* I could not A/B
> this through `bin/bb`, because `bin/bb` runs `dist/`, and `dist/` is a build artifact that is
> **not tracked in git** — there is no pre-fix dist to run. I verified the fix by direct product
> reproduction and by reading the source diff, not by the claimed 6/11 split.

## §11 `RV-A-2` / `RV-A-3` — embedding counts and coverage — **CONFIRMED (source), proof script is real**

`fix_commit: pending`. Proof `script/xl/verify-rva2-a3.ts` → **7/7 checks, exit 0**. I confirmed
the claimed mechanism in source rather than trusting the script:

- **RV-A-2**: both `bb index` and `bb stats` now count `embedding_blob IS NOT NULL` —
  `src/cli/index.ts:568` and `src/cli/index.ts:1108`. The exact predicate the row names.
- **RV-A-3**: `src/brain/brain-index-health.ts:1036` — the numerator counts
  `WHERE project_id = ? AND embedding_blob IS NOT NULL`, and `:1049` builds the **denominator**
  `targetKinds` from the same `IS NOT NULL` filter. That is precisely the fix the row describes:
  before, both numerator and denominator absorbed the unreadable rows, so the score *rose* as the
  store got less readable.

The proof's positive control is genuine and worth noting: it asserts a readable vector is still
counted *and* leaves the zero-vector branch, so the arm is not "always error".

**Load-bearing: YES (structural).** Reverting either `IS NOT NULL` to a bare table count restores
the coupled-error behaviour the row measures.

## §12 `SC-16` — fabricated `visibility` — **NOT-FIXED (the product still fabricates; the gate cannot see it)**

`fix_commit: pending`. This is the most serious finding in my pass.

**The row's `accept_cmd` is a scoped grep that passes by construction:**

```
! grep -q 'visibility: "public"'  <5 files: real-markdown, real-json, real-graphql, real-yaml, real-toml>
```

It checks **5 files** and stops. The row's *claim* is much wider: *"`visibility` was a fabricated
fact: `symbol.visibility OR "public"` at the writer AND `visibility: "public"` hardcoded in 5
non-code analyzers (25 sites)"* — **two halves**, and the gate only guards the analyzers half.

**(a) The analyzers half is real.** Pre-fix counts in those 5 files: markdown 6, json 5, graphql 11,
yaml 1, toml 3 = **26 sites → 0 today**. Confirmed.

**(b) The writer half is NOT fixed, and the product still fabricates today.** I built a fresh index
on a two-line JSON file:

```
$ bb index <probe with data.json = {"alpha":1,"beta":{"gamma":2}}>
$ sqlite3 "…?mode=ro" "SELECT name, quote(visibility) FROM brain_symbol;"
alpha|'public'   beta|'public'   data|'public'   gamma|'public'
```

Every non-code symbol is still stamped `visibility='public'` with no analyzer behind it — the
exact fabrication the row says it removed. Same on `bin/bb` (dist) and via `tsx` (src).

**I isolated the real fabricator.** The SC-16 fix edited
`src/ast/parallel-indexer.ts:5685` (`symbol.visibility || "public"` → `symbol.visibility || null`),
but `symbol.visibility` is **already `"public"` before it reaches that line**. The upstream setter
is `src/ast/pool-worker.ts:1926`:

```ts
visibility: s.visibility || "public",
```

`pool-worker.parseFile` is documented in its own header as *"the ONE place both production entry
paths converge"*. **A/B, measured:**

| `pool-worker.ts:1926` | fresh-index non-code `visibility` |
|---|---|
| `s.visibility \|\| "public"` (shipped) | `alpha=public, beta=public, data=public, gamma=public` |
| `s.visibility` (fabricator removed) | `alpha=NULL, beta=NULL, data=NULL, gamma=NULL` |

So the fix at the INSERT site is **inert** — it guards a value that is never null by the time it
arrives. The identical `|| "public"` default also remains at 17 more sites in `dist/`
(`grep -oh 'visibility *|| *"public"' dist/chunk-*.js` → 17) and across the analyzers
(`real-cpp-analyzer.ts` alone: 8).

**(c) The gate is blind to the half it does not check.** I restored the writer fabrication
(`symbol.visibility || "public"` at the INSERT) and re-ran the row's `accept_cmd` verbatim:

```
$ ! grep -q 'visibility: "public"' <the 5 files>
$ echo $?
0            ← GATE STILL GREEN WITH THE WRITER FABRICATION RESTORED
```

**Load-bearing: NO.** The proof cannot fail for the defect's primary half, and the product still
produces the fabricated fact on a fresh index.

The live store corroborates the scale: on `.bb-data`, **81,997 json + 22,049 markdown + 718 yaml +
38 toml = 104,802 non-code symbols**, of which **100%** carry `visibility='public'` and **0** are
NULL. That is the row's own "80,781 non-code symbols" claim — still true today.

**VERDICT: NOT-FIXED.** Real work on 5 analyzers; the writer is untouched and the gate was scoped
to the half that was fixed.

---

## §12b CORRECTION AND ESCALATION — the board was rewritten mid-audit; SC-16 survives re-measurement

**Event.** At 22:07 local, `docs/index-integrity/BOARD.md` was modified under me by a concurrent
agent (it is still uncommitted, `git status` → `M`). All **27** `next`/`pending` placeholders were
backfilled with real SHAs, and HEAD advanced `b06a480e9` → `98165dbe8` → **`9e9d0de06`**.

**The placeholder census in §0 is therefore no longer true of the working tree.** I am keeping it in
the report because it was true when I started and because the board's own gate failed to catch it for
an entire wave — that is the finding. Current state: `grep -c` placeholders → **0**.

I re-verified the newly supplied SHAs for the rows in my scope. All resolve, and their subjects
match the rows:

| SHA | subject |
|---|---|
| `9f0e6fb0e` | gates: six tautologies asserted nothing, and one of them was hiding a real bug (G-3, G-4) |
| `3cfc0e21d` | build: unblock the tree, and close the fail-open gate that was hiding it (SEM-3/G-8/G-9) |
| `851cf3642` | symbol: stop fabricating visibility for data symbols (SC-16) |
| `f3de0c05c` | enrich: stop narrating external targets as "unresolved" (EN-2) |
| `61efbfd0e` | xl: one admission policy — the gate judges evidence, not a language |
| `02e1c1e16` | xl: give include-chain a fixture, and stop discarding the depth ceiling |
| `91e05dfce` | xl: separate the label-boundary count from the hand-off count (XL-7) |
| `0ed84a524` | index: a word inside a literal initialiser is now reachable (SC-1) |
| `35a5e9547` | resolver: containment is structure, so the non-code guard cannot apply |
| `7a63eaded` | stats, health: count only vectors a query can read (RV-A-2, RV-A-3) |

**Nothing in my scope earned a CONFIRMED on the strength of the backfill.** A SHA that resolves is
not a fix that works — that distinction is the whole point of this audit.

### SC-16 re-measured at the new HEAD — **still NOT-FIXED**

I re-ran the exact experiment at `9e9d0de06` (with `851cf3642` confirmed as an ancestor of HEAD):

```
$ bb index <probe: data.json {"alpha":1,"beta":{"gamma":2}}, README.md, conf.yaml>
$ sqlite3 "…?mode=ro" "SELECT f.language, COUNT(*), SUM(visibility='public'), SUM(visibility IS NULL) …"
json|4|4|0        markdown|2|2|0        yaml|3|3|0
```

**Every non-code symbol is still `visibility='public'`, zero are NULL.** The genuine fix commit
`851cf3642` changed `src/ast/parallel-indexer.ts` (`|| "public"` → `|| null`) — and that change *is*
present at HEAD (`:5684`). But it is **inert**, because `src/ast/pool-worker.ts:1926` stamps
`"public"` onto the value before it ever reaches that line.

**A/B at HEAD, one line changed:**

| `pool-worker.ts:1926` | json | markdown | yaml |
|---|---|---|---|
| `s.visibility \|\| "public"` (shipped) | 4 public / **0 null** | 2 public / **0 null** | 3 public / **0 null** |
| `s.visibility` (fabricator removed) | 0 public / **4 null** | 0 public / **2 null** | 0 public / **3 null** |

`git show 851cf3642 --name-only` does **not** include `pool-worker.ts`. The commit message says the
defect "took two attempts to diagnose honestly" and that "the fallback was only 1 of 3 measured
sources of the same lie" — correct as far as it goes, but there is a **fourth** source, one line
away from the fix, on the path the commit's own comment calls *"the ONE place both production entry
paths converge"*.

**VERDICT: NOT-FIXED.** The gate remains blind (it greps 5 analyzer files and cannot see the writer),
and the product still fabricates the fact on a fresh index. This is the one substantive product
defect my audit found that survived a board rewrite specifically aimed at closing it.

---

## §13 Documentation rows `DT-1` / `DT-2` — the *claims* hold, both gates are direction-blind — **NOT-FIXED (as gates)**

These are not in my named focus, but they are the clearest remaining example of the defect class, and
the campaign asked for more of them. Both are marked `FIXED` on a `grep` that cannot express the
claim.

### `DT-1` — `accept_cmd: grep -c "local fallback" docs/indexing/embeddings.md`, `accept_exit: 0`

The row says the doc no longer **promises** the deleted local fallback. The gate passes if the
**string** "local fallback" appears. It appears — in a sentence that **denies** it:

```
pre-fix  :5   > the local fallback in `src/brain/semantic/local-embed.ts`, the wizard and
current  :7   > **There is no local fallback.** The `local-word-vectors-v3` space and the code that
```

`grep -c` returns **1 on the pre-fix file too**. I ran it on `b06a480e9^`:

```
$ git show b06a480e9^:docs/indexing/embeddings.md | grep -c "local fallback"
1          ← the "before" state passes the "after" gate
```

So the gate cannot distinguish the promise from the denial. It is not testing the fix; it is testing
that the two words still exist somewhere. (A gate for this claim must be `! grep -q …` or, better,
assert on the sentence's polarity, which a substring never can.)

### `DT-2` — `accept_cmd: grep -q "local vector fallback" docs/BB_ASK.md`, `accept_exit: 0`

The row says the doc no longer promises it — but the gate **fails when the promise is removed**:

| tree | `grep -q "local vector fallback"` |
|---|---|
| pre-fix (`b06a480e9^`, the PROMISE at `:248`) | **exit 1** (not found) |
| current (the RETRACTION at `:250`) | **exit 0** (found) |

The gate is inverted relative to the claim: it goes green exactly when the phrase is back. The text
change itself is genuine and correct (`>> …declares the local fallback` → `local vector fallback — it
was removed in wave 2`). **The documentation fix is real; the gate proves nothing.**

## §14 `DW-1`..`DW-4` — commit resolution and gate scope

All four now carry real commits at HEAD (`358969b59`, `23c254a52`, `dd2e67ed2`, `a25dd7311`) and all
resolve. Verdicts on the gates:

| row | state | my measurement |
|---|---|---|
| `DW-3` | FIXED | `git ls-files \| grep -c ".scratch-"` → **0**. `.scratch-*` is in `.gitignore`. The 160 MB removal is real. **CONFIRMED** — this is a clean, falsifiable gate. |
| `DW-4` | FIXED | Same accept_cmd as G-5, which I ran: **219/219 ALL PASS**. **CONFIRMED** (and it is the same fix as `G-5`, so one measurement covers both — the board carries one defect as two rows). |
| `DW-1` | PARTIAL | accept_cmd is the orphan gate (G-6), which passes. The row honestly states the 2,048 unreferenced exports are **not** removed. The gate proves the *inventory* exists, not the removal — and the row says so. **CONFIRMED as PARTIAL** (honest limitation). |
| `DW-2` | PARTIAL | accept_cmd is `test ! -e script/m14/tmp-anchor.ts && test -e script/tmp-clj-shapes.ts` — **two spot checks**, not the "44 removed" the row claims. I verified the removal commit `23c254a52` separately (`48 files changed, 3,521 deletions`), so the *fix* is real, but the gate would pass even if 43 of the 44 came back. **UNPROVEN as a gate**; fix real. |

## §15 `SC-25` / `SC-27` — CONFIRMED

- **`SC-25`** (`fix_commit` now `…`; proof `verify-sc25.mts` → **9/9, exit 0**): the mechanism is real
  and I read it — `src/ast/parallel-indexer.ts:10047-10070` collects `failedPhases.map(p => p.name)`
  and writes each into `indexing_errors` with a `phase` field, so a partial status **names** the pass
  that died instead of saying "partial". Before, only `failedPhases.length` was used. The proof drives
  the real failure path for 8 distinct phases (relationships, crossLanguage, enrichment, gravity,
  taint, health, contentFts) and checks idempotency. **CONFIRMED.**
- **`SC-27`** (proof `verify-sc27.mts` → **5/5, exit 0**): `src/brain/schema-ddl.ts:970-993` drops
  `brain_query_cache` from pre-existing stores (`DROP TABLE IF EXISTS`), guarded by a `sqlite_master`
  probe, and the proof asserts idempotency + that unrelated tables survive + read-only handle safety.
  **CONFIRMED.**

## §16 A note on my own perturbation (honesty)

While A/B-testing SC-16 I rewrote `src/ast/pool-worker.ts` and `src/ast/parallel-indexer.ts` and
restored them. Both are **content-clean** (`git status` empty), but the restore moved their mtimes,
which made `dist/` (built 21:58) older than tracked source. `verify-engine-dist-parity` therefore
now reports `FAIL — 11/12, delta=671s`.

**That failure is mine, not the product's** — and it is a third, unplanned confirmation of `G-7`:
a single `touch` on a tracked source file is enough to turn that gate red, which is exactly what the
row claims it should do. I did not rebuild `dist/`, because `npx tsup` must not race a `bb index`.

---

## Summary table

Focus rows. "commit" = does `fix_commit` resolve to a real commit; "proof" = is the `accept_cmd` a
real assertion that can fail; "claim holds" = my independent measurement of the stated number.

| id | commit | proof | claim holds (my number) | load-bearing | VERDICT |
|---|---|---|---|---|---|
| `G-1` | ✅ `b06a480e9` | ✅ real | 1 FAILURE → PASS (A/B on current tree) | ✅ yes | **CONFIRMED** |
| `G-2` | ✅ `b06a480e9` | ✅ real | 1 FAILURE → PASS (A/B) | ✅ yes | **CONFIRMED** |
| `G-3` | ⚠️ was `next`, now `9f0e6fb0e` | ❌ runs 1 of N files | 2 of 6 fixed; ≥3 `length >= 0` still in `npm run verify` | ❌ no | **NOT-FIXED** |
| `G-4` | ⚠️ was `pending`, now `9f0e6fb0e` | ❌ never touches the 2 named gates | pre-fix already exits **1**; claimed fail-open does not reproduce | ❌ n/a | **NOT-FIXED** |
| `G-5` | ✅ `a25dd7311` | ✅ real | **219/219**, 0 fail, exit 0 | ✅ ordering fix is real | **CONFIRMED** |
| `G-6` | ⚠️ was `next` | ✅ real, 11 mutants | **15/15, 11/11 mutants**, 772 verifiers | ✅ falsifiable | **CONFIRMED** |
| `G-7` | ⚠️ was `next` | ✅ real | FAIL 11/12 exit 1 on touch; PASS 12/12 exit 0 | ✅ yes | **CONFIRMED** |
| `G-8` | ⚠️ was `next` | ✅ real | pre-fix exit **0** → fixed exit **1** (forced no-tarball) | ✅ yes | **CONFIRMED** |
| `G-9` | ⚠️ was `next` | ✅ real | `PASS (19 checks)`; run: line present at 3 layers | ✅ conditional | **CONFIRMED** |
| `RV-A-1` | ✅ `a7e458d9a` | ✅ real | UNREADABLE + UNKNOWN-not-zero + exit **1**, reproduced by hand | ✅ yes | **CONFIRMED** |
| `RV-A-2` | ⚠️ was `next` | ✅ real | `IS NOT NULL` at both sites (`index.ts:568`, `:1108`) | ✅ structural | **CONFIRMED** |
| `RV-A-3` | ⚠️ was `next` | ✅ real + positive control | numerator **and** denominator filtered; 7/7 | ✅ structural | **CONFIRMED** |
| `SC-16` | ✅ `851cf3642` | ❌ scope-limited grep | **still 100% public, 0 NULL** on a fresh index | ❌ no | **NOT-FIXED** |
| `SC-25` | ✅ | ✅ real, 8 phases | 9/9, names each failed phase | ✅ yes | **CONFIRMED** |
| `SC-27` | ✅ | ✅ real, idempotent | 5/5 | ✅ yes | **CONFIRMED** |
| `DW-1` | ✅ `358969b59` | ⚠️ proves inventory, not removal | limitation honestly stated | — | **CONFIRMED as PARTIAL** |
| `DW-2` | ✅ `23c254a52` | ❌ 2-file spot check for 44 removals | fix real (3,521 deletions) | ❌ gate | **UNPROVEN as gate** |
| `DW-3` | ✅ `dd2e67ed2` | ✅ real | tracked `.scratch-` = **0**, gitignored | ✅ yes | **CONFIRMED** |
| `DW-4` | ✅ `a25dd7311` | ✅ same as G-5 | **219/219** | ✅ yes | **CONFIRMED** |

### Verdict totals

**CONFIRMED (13):** `G-1, G-2, G-5, G-6, G-7, G-8, G-9, RV-A-1, RV-A-2, RV-A-3, SC-25, SC-27, DW-3`
**CONFIRMED as PARTIAL (2):** `DW-1` (honestly PARTIAL — limitation stated), `DW-4` (fixed; one
  measurement covers it and `G-5`)
**NOT-FIXED (4):** `G-3, G-4, SC-16`, and `DT-1`/`DT-2` counted as one row-pair *(both doc claims are
  real, both gates are direction-blind)*
**UNPROVEN (1):** `DW-2` (fix real — 3,521 deletions in `23c254a52`; the gate is a 2-file spot check)

### The three findings that matter

1. **`SC-16` is still live in the product.** Every non-code symbol on a fresh index still carries
   `visibility='public'` (4 json / 2 markdown / 3 yaml, **0 NULL**) at HEAD `9e9d0de06`, with the
   supposed fix commit `851cf3642` in history. One line — `src/ast/pool-worker.ts:1926`
   `visibility: s.visibility || "public"` — nullifies it, and removing that line flips all 9 symbols
   to `NULL`. The commit never touched that file. The gate greps 5 analyzers and cannot see it.
2. **`G-4` documents a defect that does not exist.** The pre-fix code already exited 1 on missing
   evidence (`!!d` is false on a null initialiser). I proved this by running the pre-fix file with the
   input deleted. Its `accept_cmd` never runs either named gate, so nothing could have caught that.
3. **`G-3` closed one file and called the chain clean.** Three `length >= 0` tautologies remain inside
   `npm run verify` today (`verify-doc.ts:60` is triple fail-open, `verify-test-quality.ts:441`,
   `verify-m11-differential-harness.ts:74`). A row whose proof runs 1 file cannot claim N.

### Board-integrity observations

- **27 of 48 rows were placeholders when I started** and `script/verify-board.ts` passed. The gate
  *does* contain a placeholder check (`:119-138`) — it was added in the same concurrent edit that
  filled the SHAs, so the protection and the offense arrived in the same commit. A reader who trusted
  the pre-edit board had 27 unverifiable claims.
- The board carries **one defect as two rows** (`G-5`/`DW-4`, same commit `a25dd7311`, same
  `accept_cmd`), which inflates the "45 FIXED".
- `verify-board.ts` reports **59 rows** while the heading says **48 accepted rows**; 6 state words
  (`OPEN 3 · FIXED 45 · WITHDRAWN 6 · MERGED 1 · DEFERRED 1 · PARTIAL 3`) sum to 59. The "48" in the
  mission brief and the board's own tally do not agree — the board's tally is the self-consistent one.

---

# LEDGER — what this verification actually changed

Written by the lead agent after acting on `verify-a`'s findings. The point of this section is
that a review which produces no change is indistinguishable from a review that found nothing.

## Rows withdrawn or corrected as a result

| id | verifier said | lead measured | action |
|---|---|---|---|
| `SC-16` | NOT-FIXED — fabricator is in `pool-worker.ts`, not the analyzers | reproduced: **11/11** non-code symbols fabricated; 0 after the fix | **re-fixed** `c4a40b578`, gate now observes the STORE |
| `G-4` | NOT-FIXED — the defect does not exist | pre-fix file with evidence deleted exits **1**, not 0; the row's `accept_cmd` never mentions `m13` | **WITHDRAWN** `55a0d8822` |
| `G-3` | NOT-FIXED — tautologies remain in the chain | `verify-doc.ts:60` was a **triple** fail-open; `verify-language-tool-matrix.ts:543` always true | **fixed** `728e974d7` |
| `G-5` / `DW-4` | one defect carried as two rows | same `fix_commit`, same `accept_cmd` | **merged** `dc833171e` |
| 27 rows | `fix_commit` is the placeholder `next`/`pending` | confirmed; gate only checked a backtick was present | **all replaced with real SHAs**; gate now rejects placeholders and unresolvable SHAs |
| `SEM-2` | NOT-FIXED — `bb doctor` still reports the full table | reproduced `3 vector(s)` where 1 was usable | **re-fixed** `8878f336e`; the doctor site was the THIRD |
| `XL-4` | NOT-FIXED — 2 of 3 sites | reproduced; **and the bounded arm ran gates before evidence**, inverting the full pass | **re-fixed** `3f9472f56` |
| `XL-7` | NOT-FIXED — second site still carries the frozen literal | reproduced; the identical figure in `parallel-indexer.ts:54` | **re-fixed** `fb4fe78a4` |

## What I found that the reviewer did not

`SEM-2` was a **six**-site defect, not two. Grepping for every `COUNT` over the embedding table
found additional sites in `health-provider.ts` (×3, incl. the `Models:` clause a user reads),
`semantic-search.ts` (×2) and `brain-index-health.ts`. Measured consequence on a store with 2
symbols and 6 unreadable rows and **no readable vector**:

    embeddings: 6 rows / 6 entities / 300% of symbols

A store that can answer nothing reported three times the symbol count in coverage. After the
fix: `0 rows / 0 entities / 0%`.

## The one pattern worth carrying forward

Eight of the defects in this wave were the same shape: **a fix that landed at one of N sites,
with a proof that exercised only the fixed site.** `SC-16`, `SEM-2`, `XL-4`, `XL-7`, `G-3`, and
`RV-A-2` before them. The lesson is not "check for a second site" — it is that **a proof which
greps for the fix cannot see the sites the fix missed**. `verify-sem2-all-sites.ts` scans every
matching statement in the tree rather than the one the fix touched, and that is the only reason
the third doctor site was ever going to be caught.
