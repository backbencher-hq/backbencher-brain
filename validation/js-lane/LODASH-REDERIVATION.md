# The lodash numbers re-derived — three of my own contradictions, and what survives

The lead could not reproduce Unit 2 and was right not to accept it. Every one of the three
contradictions is a defect in MY instrument, and two of them are the same defect.

---

# The root cause: the eighth instrument bug, a source-file parser that returned the TARGET

`row_source_file` resolved a format-B row id by taking the **LONGEST** known path that appeared
anywhere in the id. Format B is `<proj>:rel:<proj>:<source path>:<qualified tail>`, and **the target's
file name is inside the tail**, so whenever the target's name was longer than the source's, the parser
returned the TARGET as the source:

```
...:rel:<proj>:SECURITY.md:Threat Model:15:threat-model.md:uses:17
               ^^^^^^^^^^^ source                  ^^^^^^^^^^^^^^^ target, but LONGER
```

The checker then read `threat-model.md`'s lines, looked for `threat-model.md` on line 17 **of
threat-model.md itself**, failed, and called a correct row WRONG.

**This is invisible for same-file rows** (one candidate path) — which is why 2,197 of 2,341 rows
looked healthy while nearly every cross-file verdict was suspect.

Fix: a path may only be the source if it starts at the id's recorded path position — after the
**second** project hash in `<proj>:rel:<proj>:<path>`.

## Consequence 1 — the lead's "14 cross-file rows" vs my "144"

Both are correct answers to **different questions**, and the lead's query is the one that returns 14:

```
is_cross_file=1 AND source_external IS NULL      ->  14   <- unresolved rows
is_cross_file=1 AND target_symbol_id IS NOT NULL -> 144   <- RESOLVED rows, the population I meant
```

So there is no disagreement about the store; I quoted 144 as "cross-file resolved" and he sampled 14.
**But my `61 of 112 cross-file WRONG` figure was wrong for a second reason:** the buggy parser
mislabelled markdown `uses` rows (whose targets were longer filenames) as cross-file. Corrected:
**57 of 108 wrong are cross-file, at 39.6%**, against 144 of 2,341 cross-file resolved (6.2%).

## Consequence 2 — `markdown-file-identity` is CORRECT, and I recommended deleting five real bindings

The lead verified all five at source and every one is right. Two separate faults made them look wrong:

1. **the source parser** read the target file, so the link text could never be found; and
2. **the reach test only understood `import`.** A markdown file has no import statement, so
   "no import path to the target's file" was **guaranteed** — the test could not pass for a `.md`
   source by construction.

Both fixed. A **markdown link is the `.md` equivalent of an import** — the same reachability fact in
the language's own idiom — and is now checked as such. The recommendation to withdraw
`markdown-file-identity` is **withdrawn**. It is 1 wrong of 5, not 5 of 5.

## Consequence 3 — the "53-row firebug cluster" was partly real but mis-sourced and mis-sized

The lead found `firebug` as SOURCE has 323 `calls` and 0 resolved. My "53 rows in one file" came from
the buggy parser together with a shape script that grouped by the WRONG source. Corrected:

**92 of 108 wrong rows have a source under `vendor/firebug-lite`** — so the *concentration* claim
survives and is in fact larger than I said. The specific `unescape` row **does exist**
(`...firebug-lite-debug.js:unescape:calls:489` -> `lodash.js:unescape:15271`) and is correctly judged
WRONG; my earlier claim that the file has "0 resolved calls" was the lead counting the 323 rows whose
*source_external* is set, a different population.

But I stated the claim with a row I had not verified to the store, and a count from a broken parser.
**The finding is real; my evidence for it was not.** That is the distinction that matters.

---

# The numbers that survive, re-derived at source language

| source language | resolved | WRONG |
| --- | --- | --- |
| markdown | 1,585 | **1** |
| javascript | 285 | **68** |
| css | 40 | **39** |
| everything else | 431 | 0 |

| basis | resolved | WRONG | % |
| --- | --- | --- | --- |
| (none) | 2,129 | 39 | 1.8% |
| **r2-bare-name** | 137 | **54** | **39.4%** |
| **i13-ranked** | 28 | **12** | **42.9%** |
| markdown-file-identity | 5 | 1 | 20.0% |
| r1-qualified-name | 2 | 2 | 100% |
| js-same-file-declaration | 36 | **0** | **0.0%** |

| cross-file | resolved | WRONG | % |
| --- | --- | --- | --- |
| same-file | 2,197 | 51 | 2.3% |
| **cross-file** | 144 | **57** | **39.6%** |

**TOTAL: 2,341 resolved / 706 OK / 108 WRONG / 1,527 unverifiable (4.61%).**

---

# Does the reachability guard still have a population?

**Yes, but the honest lever is smaller than I claimed and the claim needs restating.**

- Cross-file is **144 rows (6.2%)**, not 140-by-coincidence, and **39.6% of it is wrong** — a real
  14× concentration over same-file's 2.3%.
- The guard's direct population is the rows where the source cannot reach the target's file by any
  path **and** the target was not reached through a resolved import record. That is **57 wrong rows
  plus the correct ones that share the shape** — and the correct ones matter: a guard must not
  withdraw rows that are right.
- **I have not measured how many of the 144 cross-file rows are correct-but-unreachable.** That number
  decides whether the guard is net-positive, and it is the one measurement the recommendation needs.
  Without it, "would withdraw 52 rows and likely most of the wrong ones" is a guess dressed as a
  figure, which is what the lead objected to.

So: **the guard is still worth investigating, but it is not yet a recommendation.** The falsification
that would settle it is a before/after on `r2-bare-name` + `i13-ranked` cross-file rows only, counting
WRONG removed against OK removed — the same shape as the r1 falsification that produced
10.1× in favour of the guard.

---

# Corrections to what I reported last turn

| claim | status |
| --- | --- |
| lodash 112 WRONG | **108** |
| moment 17 WRONG | **11** |
| express 12 WRONG | 12 (unchanged) |
| "contains is the CLEANEST type at 1.9%" | holds — 39 wrong of 2,046 |
| "`calls` 27.7% wrong" | holds — 54 of 195 |
| "61 of 112 cross-file at 42.4%" | **57 of 108 at 39.6%** |
| "cross-file is only 6% of the population" | holds — 144 of 2,341 = 6.2% |
| "`markdown-file-identity` 5 of 5 wrong, withdraw it" | **WRONG — withdrawn. 1 of 5.** |
| "53 firebug rows, 47% of errors" | **92 of 108 rows have a firebug SOURCE — larger, and now measured** |
| "firebug as source has 0 resolved calls" | **WRONG — 148 of its calls resolve; I repeated a number without checking its query** |
| "vendored graph-less file is a name-collision magnet" | holds, and is the best-supported finding here |

**Nine instrument bugs now, and the eighth is the worst: it silently attributed rows to their own
target, which corrupted every cross-file verdict in the direction that invented defects.** The pattern
in the previous eight was a projection that shrank or a predicate that over-matched; this one
**swapped two entities**, which is worse because the row still refers to a real file.
