# objective-c — seven-criterion DONE audit (re-derived against the live store, 2026-12-15)

Store: `.tmp-objc/projects/51ea7a33867badeee4cc700e5215fec9c08a4bfa/brain.db`
Corpus: `<corpus-root>/bb_tests/repositories/afnetworking` (`d9f589c`)

**Verdict: 6 MET · 1 PARTIAL · 0 NOT MET.**
Criteria 1, 2, 3, 5, 6 and 7 are **MET**. Criterion 4 is **PARTIAL under LEDGER D12**: the clang
header oracle is a real independent oracle and its 867-decided / 0-unresolved measurement stands, but
it adjudicates **header-dependency resolution only** and runs measurement strata, not the PLAN's
registry falsification triad (plant-target / plant-text / control-open). No objective-c oracle has
been falsified, so "criterion 4 MET on the three-arm clause" is withdrawn (see §Criterion 4 below).

Every number below was re-run against the live store for this audit (2026-12-15). Nothing is copied
from the lane brief. The store's own row counts were queried directly rather than inferred:

```
brain_file 120 · brain_symbol 2,113 · brain_relationship 9,211
language mix: objective-c 75 · json 25 · markdown 6 · c 5 · swift 4 · yaml 4 · ruby 1
```

(Previous audits' self-contradiction — a header saying "7 of 7 MET" while the prose said "Criterion 2
is PARTIAL", and a criterion row saying "MET (was PARTIAL)" — is removed. Criterion 2 **was** PARTIAL
before OC-SYS-1 and is **MET** now; criterion 4 is **PARTIAL** now, for a different reason.)

## The denominator, re-derived

```
$ npx tsx validation/second-lanes/instrument/denominator.ts <db> objective-c
== objective-c
  edges 8103 = resolved 2660 + external 186 + by_design 2644 + residual-policy 0 + gap 2613
  coverage 32.8%  (RAW denominator 8103 = every emitted edge)
          33.6% net of external (denominator 7917, 186 external set aside)
  contract: closes   cross-check: agrees
  verdict: POPULATION-NOT-QUOTABLE  (2613 rows carry no bindingPolicy, no isExternalTarget
                                     and no externalReason (GAP))

file-level rows that could not be parsed: 0 of 826
unattributed (no source symbol, no language claims them): 0
CONTRACT CLOSES — buckets sum, both arms agree
```

Witness: `validation/second-lanes/objective-c/DENOMINATOR-LIVE.txt` (exit 0). The `POPULATION-NOT-QUOTABLE`
verdict is the instrument's GAP>0 gate — it names the 2,613 GAP rows (criterion 3's population), not
an unreasoned exclusion. The excluded arms are fully reasoned: 186 external rows, every one with
`externalReason: "objc-system-framework"`; 2,644 by_design rows, every one with a `bindingPolicy`.

> **Superseded numbers, kept visible.** Before the 2026-12-15 forced re-index under `bd22a83ad`
> (dotted pass: `resolved` 2,366→2,660, `by_design` 2,938→2,644) the store read
> `8,103 = resolved 2,366 + external 186 + by_design 2,938 + residual-policy 0 + gap 2,613`,
> **29.2% RAW / 29.9% net**; before OC-SYS-1 it read `8,103 = 2,366 + 0 + 2,916 + 0 + 2,821`,
> **29.2% / 29.2%** (external 0, GAP 2,821). Both are superseded by the live block above.

## Criteria

| # | criterion | verdict | evidence |
|---|---|---|---|
| 1 | contract closes on an independent re-run | **MET** | `denominator.ts` exit 0; `8,103 = 2,660 + 186 + 2,644 + 0 + 2,613` exactly; both attribution arms agree; `unattributed: 0`; 0 of 826 file-level rows unparsed; `DENOMINATOR-LIVE.txt` |
| 2 | coverage printed, every excluded row reasoned | **MET** | Both ratios print on one line and differ: **32.8% RAW (÷8,103) · 33.6% net of external (÷7,917, 186 set aside)**. Every **186** external row carries `externalReason: "objc-system-framework"` (62 `imports` + 62 `part_of` + 62 `references`); every **2,644** `by_design` row carries a `bindingPolicy` (`terminal-local-binding` 1,561 · `refused-r1-bare-leaf-unscoped` 1,053 · `refused-cross-language-leaf` 20 · `refused-non-code-target-language` 10). `C2-REASON-CHECK-LIVE.txt`: `external 186 / extWithReason 186`, `byDesign 2644 / bdWithPolicy 2644`. The 2,613 GAP rows are criterion 3's population (named and closed), not an unreasoned exclusion |
| 3 | UNEXPLAINED = 0, or every GAP row named | **MET** | `p1-census.ts <db> objective-c` exit 0 → `P1-CENSUS-LIVE.txt`: GAP population **2,613 = 2,270 symbol-scoped + 343 file-level -> CLOSES**; **causes sum to 2,613 -> CLOSES**; **0 rows unexplained**. Live causes: message-send-dynamic-dispatch 1,247 (47.7%) · c-callee-not-in-unit 667 (25.5%) · value-read-scope-inference 187 (7.2%) · include-target-not-in-project 146 (5.6%) · quoted-include-unbound 121 (4.6%) · system-include-not-flagged-external 76 (2.9%) · superclass-or-protocol-outside-project 60 (2.3%) · allocator-receiver-unchecked 57 (2.2%) · override-first-parent-guess 38 (1.5%) · field-invocation-kind-unknown 14 (0.5%) |
| 4 | wrong-rate ≥500 decided, 3 control arms | **PARTIAL (D12 arm clause)** — measurement recorded | **MEASUREMENT (D11):** clang **18.1.3** header oracle, `script/second-lanes/objc-oracle.sh` — afnetworking limit 400: **214 decided = 108 resolved + 106 external + 0 unresolved + 0 unverifiable**; sdwebimage limit 250: **653 decided = 517 + 136 + 0 + 15 unverifiable**. Combined **867 DECIDED, 0 unresolved → wrong-rate 0.00%** on the **header-dependency class**; both contracts close (`ORACLE-LIVE-afnetworking.txt`, `ORACLE-LIVE-sdwebimage.txt`). **PARTIAL:** the oracle adjudicates header-dependency resolution only (clang `-fsyntax-only` has no call graph) and runs measurement strata, **not** the PLAN's registry falsification triad (plant-target / plant-text / control-open; `plant-text` blanks the cited evidence line and must stop the row reading OK). No `plant-text` occurs under `validation/second-lanes/` or `script/second-lanes/`, no `FALSIFICATION` artifact exists for the ten lanes, and no objective-c oracle has been falsified (LEDGER D12). The 867/0 number is a real measurement and stands; the "three control arms" certification does not |
| 5 | no regex added | **MET** | `git log --oneline -25 -- src/ast/real-objective-c-analyzer.ts`: 25 commits, **2,532 lines added / 305 deleted** (re-measured at HEAD). Added lines matching regex constructs: **0** in code (excluding `//`, `*`, `/*` prefixes) — every hit is a comment/docstring. The current file holds no `new RegExp` and no `.test()` |
| 6 | mutant fails when the fix is reverted | **MET** | `validation/second-lanes/objective-c/calls-gap-falsifier.ts` exit **0**, **8/8 checks pass** (re-run). It is the lane's **only** falsifier file — no other `*falsif*.ts` exists for this lane. Observed RED: measured revert **5/8 (3 falsifiers RED)** with the fix removed, **8/8** restored, recorded in [`FINDING-calls-gap.md`](FINDING-calls-gap.md) §*Falsifiers and controls* |
| 7 | docs match the code and the store | **MET (after the 2026-12-15 refresh)** | `docs/analyzers/objective-c.md` was stale against the post-re-index store (resolved 2,366, by_design 2,916, GAP 2,821, 29.2%/29.2%). It now carries the live `8,103 = 2,660 + 186 + 2,644 + 0 + 2,613`, `32.8% RAW / 33.6% net (186 set aside)`, the live GAP cause table summing to 2,613, external all 186 reasoned, and an oracle section stating what clang adjudicates (header-dependency resolution only, not the registry triad). `verify-system-framework.ts` re-run: 80 files, 124/124 claimed, controls OK, GREEN; store holds 186 `objc-system-framework` rows. Criterion 4 on the page reads PARTIAL under D12 with the 867/0 measurement beside it |
| | | **6 MET · 1 PARTIAL · 0 NOT MET** | |

## Criterion 2 — what changed from PARTIAL to MET

Before OC-SYS-1 the lane's `external` arm was **0**: `net of external` and RAW were the same number
and there was no excluded population to reason about. That was verified at the row level, not
inferred: the store held 368 rows stamped `isExternalTarget=1`, and they lived in `Example/`
markdown (321), Swift (28) and YAML (6), **0 in objective-c**; **0 of the objective-c GAP rows**
carried any external claim.

**OC-SYS-1** now claims the system-framework rows (`OBJC_SYSTEM_FRAMEWORK_PREFIXES`, guarded on the
project root so `<AFNetworking/…>` stays internal). After the 2026-12-15 forced re-index the store
holds **186** `objc-system-framework` rows (62 `imports` + 62 `part_of` + 62 `references` twins),
each with `externalReason: "objc-system-framework"` and `target_symbol_id` NULL. So:

- the external arm is real (186) and every row reasoned;
- `net of external` (33.6%, ÷7,917) and RAW (32.8%, ÷8,103) genuinely differ;
- the remaining 76 `isSystem=true` GAP rows are the ones the closed prefix vocabulary does not
  claim (e.g. `TargetConditionals.h` 16, `objc` module 9, `netinet` 3), and the census names them
  under `system-include-not-flagged-external`.

Criterion 3 is **not** criterion 2: criterion 3 asks "is every GAP row named?" — yes, 2,613/2,613,
0 unexplained; criterion 2 asks "is every EXCLUDED row reasoned?" — yes, 186 external + 2,644
by_design, each carrying its reason/policy. The audit does not upgrade either on the strength of
the other.

## The dominant cause is a design refusal, not a resolver miss

1,247 + 667 = **1,914 of 2,613 (73.2%)** of the GAP is two classes a resolver cannot bind in
principle: a message send whose implementing class is decided at **runtime**, and a C callee/macro
defined **outside the translation unit**. Reading 32.8% as "the objective-c analyzer binds 7 in 10
references wrongly" would invert what the metadata says. The part that is a genuine resolvable
shortfall is `quoted-include-unbound` (**121 rows, 4.6%**) — a quoted include the analyzer itself
resolved as project-local but did not bind.

## Criterion 4 — what the clang oracle is, and is not

`script/second-lanes/objc-oracle.sh <corpusDir> [limit]` extracts the analyzer's published
`#import`/`#include` header claims and adjudicates each: a quoted include resolves if the file
exists beside the importer, under the corpus root, or anywhere in the corpus; a system include is
external by construction; a quoted include naming no file anywhere is unresolved; a quoted include
missing from the corpus when no Objective-C SDK is installed is unverifiable.

Re-run 2026-12-15:
- afnetworking, limit 400 → **214 decided / 0 unresolved** (108 resolved + 106 external + 0 + 0)
- sdwebimage, limit 250 → **653 decided / 0 unresolved** (668 claims = 517 + 136 + 0 + 15 unverifiable)
- **214 + 653 = 867 decided / 0 unresolved** on the header-dependency class.

**Why criterion 4 is PARTIAL and not MET (LEDGER D12):**

1. **One edge class.** clang `-fsyntax-only` proves a translation unit parses and its headers
   resolve; it hands back no call graph. It cannot referee `calls`, `uses`, `contains`, `overrides`,
   `instantiates` or any other edge class.
2. **Not the registry triad.** The PLAN's criterion 4 names a *plant-target*, a *plant-text* and a
   *control-open* arm — the falsification triad in which `plant-text` blanks the row's cited
   evidence line and must stop it reading OK. The header oracle runs measurement strata instead
   (resolved / external / unresolved / unverifiable) and no objective-c oracle has been falsified.
   Criterion 4 is therefore PARTIAL on the arm clause; the 0.00% wrong-rate stands as a **measurement**
   of header-dependency resolution (LEDGER D11: criterion 4 is a measurement, not a zero-wrong bar).

**What would lift it:** a falsification run over the objective-c oracle (repoint a resolved header
claim; blank its evidence; re-read the baseline), or a broader oracle that adjudicates more than
the header-dependency class.

## Gate state

* `npx tsc --noEmit` → **exit 0** (audit is docs-only)
* `denominator.ts` → exit 0, `CONTRACT CLOSES`
* `p1-census.ts` → exit 0, both sums close to 2,613
* `calls-gap-falsifier.ts` → exit 0, 8/8
* `verify-system-framework.ts` → exit 0, GREEN (124/124 claimed, controls OK)
* `objc-oracle.sh` → exit 0 on both corpora, both contracts close (867 decided / 0 unresolved)

No `bb index` run was performed and nothing under `src/` was modified by this audit.

## Raw evidence (live re-runs, 2026-12-15)

- `DENOMINATOR-LIVE.txt` — denominator on the live store
- `C2-REASON-CHECK-LIVE.txt` — canonical reason coverage (`external 186/186`, `byDesign 2644/2644`)
- `P1-CENSUS-LIVE.txt` — GAP census: 2,613 CLOSES, causes sum 2,613
- `ORACLE-LIVE-afnetworking.txt`, `ORACLE-LIVE-sdwebimage.txt` — clang header oracle (867 / 0)
- `dotted-proof/` — before/after re-index proof (2,366→2,660 resolved, 2,938→2,644 by_design,
  GAP flat 2,613)
- `FINDING-calls-gap.md` — the calls-gap finding, 8/8 falsifier, revert 5/8
