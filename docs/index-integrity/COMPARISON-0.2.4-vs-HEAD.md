# 0.2.4 → HEAD: what actually changed

Tag `v0.2.4` is commit `20f13e058` (2026-11-30) and is a direct ancestor of HEAD.
**778 commits** between them.

This document compares what can be MEASURED. It deliberately does not claim improvement on
anything that was not measured, and it records the one axis that got worse.

---

## 1. The surface did not grow — the depth did

| | 0.2.4 | HEAD |
|---|---:|---:|
| MCP tools | **16** | **16** |
| analyzer files (`real-*-analyzer.ts`) | 50 | 50 |
| source files (`src/`) | 318 | 320 |
| source lines (`src/`) | 339,308 | 354,782 |
| verifier scripts | 744 | 768 |

The tool set is byte-for-byte the same list in both. A user of 0.2.4 and a user of HEAD type the
same 16 tool names. **Every difference below is in what those tools ANSWER**, which is the only
kind of improvement that matters for a code-intelligence product.

---

## 2. Two defects that were live in 0.2.4 and are not live now

### 2.1 An unreadable index was reported as an empty one (P1 in 0.2.4)

`bb stats` and `bb status` in 0.2.4 report a corrupt index as a measured `0 files / 0 symbols`
and **exit 0**. A reader cannot tell "the index is empty" from "the index cannot be read", and
the exit code certifies the wrong answer.

| | 0.2.4 | HEAD |
|---|---|---|
| corrupt the 16-byte SQLite header, then `bb stats` | `0 files 0 symbols`, exit **0** | `UNREADABLE — … its file/symbol counts are UNKNOWN, not zero`, exit **1** |
| `--json` counts | `0` | `null` |

This is the defect class the product exists to avoid: a **fabricated zero**. It was found by an
adversarial reviewer attacking the campaign, not by any gate that existed at 0.2.4.

### 2.2 The embedding count included vectors nothing can read

`brain_semantic_embedding` holds retired `tfidf-v1` sparse rows stored with
`embedding_blob IS NULL` — no read path can use them. 0.2.4 counts them as coverage.

| | 0.2.4 | HEAD |
|---|---:|---:|
| occurrences filtering on `embedding_blob IS NOT NULL` | **0** | **15** across 5 files |
| on the live store (10,373 readable / 30,508 total) | reports **30,508 usable** | reports **10,373 usable** |
| a store with **0** readable vectors | reports coverage, up to **300%** | reports **0%** |

The 300% figure is not hypothetical: measured on a fixture with 2 symbols and 6 unreadable rows,
`bb health` printed `6 entities / 300% of symbols` before the fix.

---

## 3. Gate integrity

| | 0.2.4 | HEAD |
|---|---:|---:|
| board/record gate (`verify-board.ts`) | **absent** | present, and it refuses a placeholder or unresolvable commit |
| live `length >= 0` tautologies in gates | **17** | **10** |
| total `length >= 0` occurrences (incl. comments) | 17 | 18 |

The last row is the honest one: HEAD carries ONE MORE textual occurrence than 0.2.4, because the
fixes added comments that QUOTE the tautology they removed. The number that describes behaviour
is the live count, and it fell from 17 to 10.

0.2.4 had no false-record gate at all. HEAD's refuses a row whose `fix_commit` is `next`,
`pending`, or a SHA that does not resolve — which is how 27 of 48 rows were caught this wave.

---

## 4. Where HEAD got worse

**File count in `script/`-adjacent directories and total lines.** HEAD is 4.5% larger in `src/`
with the same tool surface and the same analyzer count. Some of that is verification code that
did not exist at 0.2.4; some is comments, and comments that quote the defect they removed are
how the next reader learns why. I am not claiming this is free.

**The build is slower.** Not measured precisely here, so not claimed — but the campaign added
gates to `npm test` and `npm run test:xl`, and 768 verifier scripts do not run for nothing.

---

## 5. What this comparison does NOT establish

- **No benchmark of answer quality.** Nothing here measures whether `bb_ask` returns better
  results than it did at 0.2.4. That would need a labelled query set, and none exists.
- **No index-accuracy delta.** The live store (217,481 symbols, 775,926 relationships, 7,383
  files, 52 languages) was built at HEAD; there is no 0.2.4-built store of the same corpus to
  compare against.
- **The 20 evidenced cross-language rows** across 5 mechanisms are a property of THIS store.
  0.2.4 could produce the same table; what it could not do is cite the bridge SITE or store a
  NAME rather than a path in a shared column (RV-B-1, RV-B-3).

---

## 6. The one-line version

The tools, the analyzers and the surface are the same. What changed is that the answers stopped
lying in specific, measured ways: **an unreadable index no longer reports as empty, coverage no
longer counts vectors that cannot be read, and 17 gates that could not fail are down to 10** —
with a new gate that refuses a record which cannot name the commit that produced it.

That is not a feature comparison. It is a comparison of how often the product is wrong, which is
the only axis a code-intelligence tool is actually judged on.
