## §3 · THE CELL — CLOJURE, THE WHOLE ADMITTED POPULATION

**THE VIEW**
- the analyzer: `src/ast/real-clojure-analyzer.ts` · sha256 `ff9c426ef54d04ace0677e62bad97ab64ae71d93354432db703acead9042d99d`
- the gate: `script/m14/incoming-gate.ts` · sha256 `35ccc6e95a1b2d28b14edc4009aaf40d4377987d57177cc4123461c0f1305fa2`
- the arbiter: `script/m14/incoming-rule.ts` · sha256 `9965df35342a6c336e715936fa2e4d27b2b313b62068d1a7f8a1738f260e18fc`
- the spec: `script/m14/spec/clojure-completeness.json` · sha256 `2990c3d6e1977b16cd9bdf32cc58e97c4beb8c110efc9cbb693a03e35c5868a7`
- **THE TREE AS A COMMIT: `de58a434aebaf9305ae9237c34ab4f53427d8ba8`** — clojure: the owner's six DONE conditions, read from committed artifacts
- **THE ABSOLUTE CORPUS ROOT: `/home/ishaq2321/bb_tests/repositories`**
- **THE POPULATION: 646 file(s) in 3 repositories** (the arm's own line: population: 646 parsed of 646 sampled (corpus has 646 .clj,cljs,cljc,edn files across 3 repos; stride sample))

**ALL THREE DENOMINATORS, EACH WITH ITS RULE**
- **PATHS 646** — every path under the corpus root whose extension is one of the lane's, walked WITH symlinks followed and symlinked directories counted
- **DISTINCT FILES 646** — the same walk, de-duplicated by realpath — a symlinked checkout and its source are ONE file
- **ADMITTED 646** — the GATE's own admission rule: a real git checkout + `git ls-files` + the lane's extension list {clj,cljs,cljc,edn} + the 1 MB cap
- **symlinked directories followed: 183**

**THE MEASURES — TWO NAMED CLASSES**
| edges | resolved | collRes | amb(decl) | amb(kind) | unresolved | extOK | ext? | extFAIL | bindOK | bind? | bindFAIL | causeOK | causeFAIL |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 43413 | 30227 | 2049 | 770 | 121 | 2530 | 8051 | 852 | 0 | 983 | 0 | 0 | 0 | 0 |

- **THE RESIDUAL = amb(decl) + unresolved = 770 + 2530 = 3300** (the gate's own verdict line) ⇒ **7.60% of the edges**
- **resolved% = 69.63**
- **THE VERIFIED CLASS = (resolved + extOK + bindOK)/edges = 90.44%** — **A SECOND, NAMED MEASURE** (bindOK = 0 on this lane, so it coincides numerically with (resolved + extOK)/edges, and the bindOK it read is printed above ✓✓)
- **THE CLOSURE: resolved + amb(decl) + unresolved + extOK + ext? + extFAIL + bindOK + bind? + bindFAIL + causeOK + causeFAIL = 43413 = edges ✓✓** — and **amb(kind) = 121 IS REPORTED BESIDE amb(decl) AND NEVER ADDED ✓✓**

**THE NON-RESOLVED ROWS, NAMED SIDE BY SIDE**
| rule | rows | share of the edges |
|---|---|---|
| **amb(decl)** — the name model finds more than one declaration | 770 | 1.77% |
| **unresolved** — no declaration the rule can reach | 2530 | 5.83% |
| **ext?** — a claim no check can reach | 852 | 1.96% |
| **extFAIL / bindFAIL / causeFAIL** | 0 / 0 / 0 | — |
| **THE RESIDUAL (the gate's own verdict line)** | **3300** | **7.60%** |

**THE JOIN's OWN PRICE — BOTH BRANCHES, WITH THEIR ASKED COUNTS**
- the gate's own line: slash 0 of 16587 asked · namespace 703 of 26826 asked
- **THE PRICE IS 994 ON THE GATE'S OWN ROWS** (the GATE's own pending rows, in the GATE's own key space (the analyzer's name + qualifiedName), on the whole admitted population)
- **UNDER THE PRODUCTION's NAMESPACE SOURCE, ON THE SAME ROWS: null ⇒ THE NAMESPACE SOURCE's EFFECT: null ROWS**
- **THE ANSWERING KEY IS QUALIFIED IN null OF null ROWS** ⇒ **NO SPELLING-COINCIDENCE CLASS IN THIS LANE's JOIN ✓✓** · RIGHT undefined · GUESSED undefined (null)
- **THE 153 IS a DIFFERENCE OF ROW SETS, NOT A PRICE: the probe's 841 is the same rule priced over the dump's wall rows (which include rows the join never reaches — the join fires only inside the ambiguous branch), so 994 − 841 = 153 is the probe's row-set difference. THE PRICE OF THE JOIN, ON THE GATE'S OWN ROWS, IS 994; THE SAME RULE UNDER THE PRODUCTION's NAMESPACE SOURCE, ON THE SAME ROWS, IS 838.**

**THE OWN-FILE TIE-BREAK (e1e2f7a19) — ?**
- **null MOVED ROWS**, counted BY MOVED ROWS, DIRECTLY (the Lead's L-03) — a row the name model calls ambiguous that comes back `resolved` and is NOT joined can only have been resolved by the tie-break
- the arithmetic: null (the tie-break) + null (the join) + null (still ambiguous) = null ⇒ **the sum closes: null ✓✓**

**THE BEFORE/AFTER PAIR — THE GATE's OWN TWO ARMS**
| arm | edges | resolved | amb(decl) | amb(kind) | unresolved | extOK | ext? |
|---|---|---|---|---|---|---|---|
| BEFORE (the pre-join tree) | 43334 | 29921 | 1143 | 484 | 4245 | 7173 | 852 |
| AFTER (the tree as it ships) | 43413 | 30227 | 770 | 121 | 2530 | 8051 | 852 |
| **THE MOVE** | 0 | **306** | **-373** | -363 | -1715 | 878 | 0 |

**the resolved movement EQUALS the gate's own join counter; the NON-SUBSET columns do not move; `amb(kind)` is a SUBSET of `amb(decl)` and may move inside it ✓✓**

**THE C7 CHECKS** — extFAIL = 0 · bindFAIL = 0 · causeFAIL = 0 ⇒ ALL ZERO ✓✓ · **arbitraryTwin NOT RISEN ✓✓** · **CLAIMS NEVER MERGED ✓✓** (the GATE's own pending rows, in the GATE's own key space (the analyzer's name + qualifiedName), on the whole admitted population)

**THE PERF** — 38027 ms for 646 file(s) ⇒ **58.865 ms/file** (the whole pass: parse + the construct walk + the analyzer's analyze())

