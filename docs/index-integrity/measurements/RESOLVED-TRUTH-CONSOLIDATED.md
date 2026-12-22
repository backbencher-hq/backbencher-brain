# IS "resolved" TRUE? — the consolidated answer

The question this campaign never asked until now: for every row the store calls RESOLVED, does
the source line at the row's position actually refer to the bound target?

"Resolved" has meant only `target_symbol_id IS NOT NULL`. A row could be confidently wrong and
every report counted it as a win. It was.

## The numbers, per lane, on external corpora

| lane | corpus | resolved | **WRONG** | wrong rate | unverifiable |
|---|---|---:|---:|---:|---:|
| markdown / data | chartjs, socket.io, consul | 21,902 | **4** | 0.02% | 6 |
| bash | consul + nomad | 4,304 | **11** | 0.26% | 984 |
| C | redis | 93,358 | **290** | 0.31% | 93,068 |
| C# | newtonsoft | 88,746 | **683** | 0.77% | 88,063 |
| go | consul (219 files) | 15,798 | **275** | 1.74% | 2,502 |
| rust | ripgrep | 22,345 | **303** | 1.36% | 6,344 |
| scala | scalatra | 14,051 | **120** | 0.85% | 8,041 |
| R | ggplot2 | 19,502 | **572** | 2.93% | 15,233 |
| lua | kong | 92,069 | **3,306** | 3.59% | 39,339 |
| python | pygments+rich | 28,317 | **1,204** | 4.25% | 19,983 |
| java | guava | 413,304 | **37,205** | 9.00% | — |
| **javascript** | moment | 22,345 | **15,881** | **71.1%** | 423 |
| javascript | react | 79,222 | 25,741 | 32.5% | 5,590 |

## The one number that does not fit

**JavaScript is 71% wrong on moment and every other lane is under 10%.** That gap is two orders of
magnitude and it is not noise — the JS lane falsified its checker in BOTH directions (RED on seeded
wrong rows, and GREEN on 2,766 + 3,377 justified OK rows, which is the check that a
call-everything-wrong verifier cannot pass).

The JS lane's attribution: **15,622 of 15,622 wrong `calls` rows on moment carry
`bindingBasis: r1-qualified-name`.** One strategy, one failure mode. Its class A — same-file
declaration existed and another file was chosen — is 184 on moment, 227 on express, 29 on lodash.

Java's 9% is inflated for Guava specifically by its duplicated `guava/src` + `android/guava/src`
build tree; its `javac`-decided sample was 200 wrong of 362 (55%). The generalisable java finding
is that sample shape, not the population rate.

## What the pass found in the resolver — the r1 scoping defect

Strategy 1 (`r1-qualified-name`) JOINs `target_external = _res_qname.qualified_name` against a
PROJECT-WIDE table. For any symbol whose qualified name is its own name, that matches a **bare
leaf with no file scoping**. Measured, then fixed in `4faf9fce2` and `b60262e3f`:

| store | r1 bare+cross | withdrawn |
|---|---:|---:|
| react | 39,416 | 29,180 |
| python | 11,392 | 3,340 |

Zero of the withdrawn rows had a same-file candidate the resolver should have preferred, so
withdrawal — not rebinding — was right.

## The WRONG shapes worth acting on

- **Lua 751 rows**: other modules' calls bound to a file-local alias (`local assert = assert` in
  `json_rpc_v2.lua`, never exported). The analyzer-side guard works; the RESOLVER still does it.
- **Java**: a statically-imported member bound to a same-named declaration in another class
  (`Verify.java:125` `lenientFormat` bound to `Platform` when line 17 imports it from `Strings`).
- **C**: a `static` function in one TU bound from another (`src/expire.c:421` `mstime()` ->
  `redis-benchmark.c:199`'s static copy, when `server.h:3459` declares it publicly).
- **Rust**: trait-method trap — `config_path.is_empty()` bound to `Captures.is_empty` in a file
  that never names `Captures`.
- **bash**: POSIX binaries bound to shell variables (`hostname=$(hostname)`, `$(id -u)`).
- **Python**: `m.start()` bound to `_PseudoMatch.start` in a file `scanner.py` never imports.
- **Go**: a qualified stdlib reference bound to a project same-named symbol (Shape A, 39 rows).

## Instruments that failed, and how they were caught

1. **Lead's first python verifier**: checked "is the target name on the source line" → passed
   28,317 of 28,317 and was worthless, because a wrong-FILE binding satisfies that by definition.
2. **Lead's r1 fix**: joined `source_symbol_id`, NULL for 33,078 of the 39,416 rows it existed to
   examine → scanned 6,338, withdrew 0, reported the defect closed. Caught only because
   lane-javascript's count disagreed by two orders of magnitude.
3. **Java's first checker**: name-vs-source-text → 413,304 verified / 0 wrong. Walked away from it.
4. **C-family**: 5 false-positive classes removed before reporting; R2 fell 560 → 2.
5. **Go**: 3 false-positive classes in its own checker; 2,494 phantom `contains` bugs avoided.
6. **Small-langs**: 23 scala false positives from `test/src/main` being production code.
7. **bash**: 17 of 20 first-run `uses` WRONG were false positives inside `(( ))`/`[[ ]]`.
8. **markdown**: first run said 2,054 wrong; every one was the verifier's fault.

**Every lane found and removed its own false positives before reporting.** That is the only reason
these rates mean anything.

## Rules this pass establishes

- **UNVERIFIABLE is never OK.** Rates are 47-99% unverifiable on refutation-only rules; those are
  coverage limits, named, not passes.
- **A verification pass must be expected to RAISE the unresolved count**, not lower it. Any report
  showing it drop should be suspected of converting UNVERIFIABLE into OK.
- **A pass examining unresolved rows cannot join through `source_symbol_id`** — that is exactly
  the population where it is NULL. Read the source from the row id.
- **Falsify in BOTH directions.** RED on seeded wrong rows proves it can fire; GREEN on known-good
  rows proves it is not just calling everything wrong.
