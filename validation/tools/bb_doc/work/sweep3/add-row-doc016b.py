p = "docs/TOOLS-LEDGER.md"
s = open(p, encoding="utf-8").read()

issue = (
"**EVERY GENERATED DOCUMENT MISSTATED ITS OWN COUNTS - the summary sentence described what the generator COLLECTED, not what the caller RECEIVES.** "
"`summarize()` ran ONCE, before any bound, and the sentence was never recomputed; the document is then trimmed twice (the per-section evidence cap, then the budget pass), so the delivered summary described a document that was never sent. "
"MEASURED on bettercap: `project` mode said **\"94 cited claim(s) across 5 section(s) from 1144 source(s)\"** for a payload carrying **19 facts and 18 citations**; every one of **14/14 mode x target cases** misstated BOTH the claim count and the source count "
"(`module:modules` 1056 to 19, `api:http` 717 to 19, `feature:session` 494 to 17, `symbol:Run` 72 to 11). "
"**This is the bb_health defect class in the one tool that emits prose**: a wrong number in a column is a wrong number, a wrong number in a SENTENCE is a wrong claim that reads as measured"
)

evidence = (
"`npx tsx validation/tools/bb_doc/work/sweep3/verify-prose-vs-facts.ts` on the pre-fix tree -> exit **1**, `PROSE VS FACTS: 76/104`, 14 summary source-count mismatches and 14 claim-count mismatches; "
"diagnosis `work/sweep3/probe-summary-truth.ts` prints stated-vs-actual per mode"
)

fix = (
"**FIXED - the summary is rebuilt from the finished payload, in the same place the quality block is measured.** "
"`composeSummary(result)` runs inside `writeQuality`, after `result.citations = keptCitations` and the section trimming, and preserves the `Subject: ...` prefix and the scope counts verbatim while re-deriving the claim, source and section counts from the arrays the caller receives. One derivation, read by the sentence and the body alike"
)

verified = (
"**VERIFIED - RED on a planted mutant, GREEN with the fix restored (0.3).** "
"**RED (`work/sweep3/apply-mutant-doc016.py apply` stops recomputing the summary):** gate -> exit **1**, `PROSE VS FACTS: 138/166 checks passed`, `FAIL (28)` (`evidence/DOC-016-prose-vs-facts-RED-planted.log`). "
"**GREEN (mutant reverted):** same gate -> exit **0**, `PROSE VS FACTS: 166/166` (`evidence/DOC-016-prose-vs-facts-GREEN.log`). "
"**A VACUITY TRAP IN THIS GATE WAS CAUGHT BY ITS OWN SELF-TEST AND FIXED - the campaign's 14th, and it was mine.** "
"The per-section assertion parsed `source(s)` against prose that literally reads `resting on N sources` or `1 source`, so it returned `null` and the guard skipped the check entirely: **the gate could not fail on section source counts** (`selftest-gate.ts` proved it, 8/9). "
"Corrected to read both wordings and to ASSERT rather than skip, which immediately exposed how much the vacuous version had been hiding: the live corpus went from 104 checks to **166**, and the mutant RED went from 76/104 to 138/166. "
"`selftest-gate.ts` now **11/11**, incl. `a SINGULAR '1 source' section passes when it uses 1 citation` and `a singular section overstating its sources is REJECTED`"
)

also = (
"**Also measured this pass (each a claim the census could not reach, none a defect):** "
"**budget and required sections** - forced `maxTokens` 1/200/1500/8000 on symbol+project+file: **no required section ever dropped** (5/5 and 4/4 present at every budget), the shortfall is NAMED (`the required sections cannot fit inside 200 tokens: the smallest honest rendering is 1799 tokens`), and `estimatedTokens*4 >= bytes` held at all 12 points (`work/sweep3/probe-budget-sections.ts`). "
"**unknowns honesty** - `includeExamples` and `includeDiagrams` across 3 modes x 2 options recorded a `not-observed` unknown every time, emitted **zero** example facts and **zero** diagrams, and no uncited example exists (`probe-unknowns-honesty.ts`). "
"**refusal BOTH directions** - 3 absent targets refused by name at exit **1**, while 4 valid targets (`network/arp.go`, `main.go`, `network`, `ArpUpdate`) answered at exit **0** with 19 facts each, so the gate is not passing by refusing everything. "
"**`refresh:false`** - the answer still carries `freshness {fresh:7, stale:2, passed:false}` and declares `auto-refresh disabled`, so opting out never hides staleness (`work/sweep3/r-false.json`). "
"**No regression:** citation-invariants PASS, parameter-matrix 37/37, sweep 43/43 CLEAN, freshness-truth 24/24, `tsc --noEmit` exit **0**"
)

cells = ["DOC-016", "**high**", issue, evidence, fix, verified + ". " + also]
row = "| " + " | ".join(cells) + " |\n"

anchor = "\n### 2.10 \u00b7 `bb_edit`"
idx = s.index(anchor)
s = s[:idx] + row + s[idx:]
open(p, "w", encoding="utf-8").write(s)
print("row written with 6 cells")
