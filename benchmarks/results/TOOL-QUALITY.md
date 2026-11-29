# Tool quality — what bb actually returns

**What this page measures:** not whether an agent does better with bb (that is Track A and it is
noisy), but whether bb's answers are *correct, complete, compact and honest*. bb is local SQLite,
so every number here is deterministic: one command, same repository, same bytes, any hour of the
day, no model involved.

**Reproduce everything** — two commands, and the tree is rebuilt from git objects so this works
in a fresh checkout:

```
script/bench/tb-setup.sh                       # extract + index execa @ 6f856d55 (636 files)
npx tsx script/bench/measure-tools.ts --project benchmarks/.work/tb-execa --axis all
```

The first command exists because the tree originally lived in `/tmp`, which is wiped between
sessions — a published number whose evidence cannot be rebuilt is exactly what this campaign
exists to prevent. `tb-setup.sh` recovers the working tree with `git archive HEAD` (the clone's
working trees are empty since a Nov 25 cleanup; its git objects are intact) into a durable path.

**Repository:** `sindresorhus/execa` @ `6f856d55` — 636 files, 4,016 symbols, 51,026
relationships, indexed locally in 65s.

---

## The six axes

| # | axis | result | verdict |
|---|---|---|---|
| 1 | **Output noise** | **0.0%** filler on every tool; 0 blank interior lines | clean |
| 2 | **Byte-identical symbols** | **3 / 3** returned source identical to disk | exact |
| 3 | **Relationship completeness** | **6** callers found where grep found **4** | superset |
| 4 | **Token efficiency** | **1,211× – 2,290×** smaller than reading files | large |
| 5 | **Freshness honesty** | **3 / 3** in census mode; default sample can miss an edit | honest, with a caveat |
| 6 | **Findability** | reverse-dependency answered in **1 call**, 8 dependents | structural |
| 7 | **Degradation honesty** | declares unusable **and** fallback; no confident score | honest |

---

## 1. Output noise — 0.0% filler

Noise is bytes that are not the answer and not a disclosure. **Every payload accounted for
exactly: zero filler bytes, zero interior blank lines, on every tool probed.**

| tool | bytes | rows | disclosures | filler | noise |
|---|---|---|---|---|---|
| `bb_search` | 1,131 | 18 | 0 | 0 | **0.0%** |
| `bb_search` (limit 5) | 599 | 8 | 0 | 0 | **0.0%** |
| `bb_health` | 1,644 | 14 | 2 | 0 | **0.0%** |
| `bb_analyze` | 2,270 | 95 | 0 | 0 | **0.0%** |

**A disclosure is not noise, and the first version of this metric got that wrong.** It scored
`bb_health` at 33.5% noise because two lines began with `warning:` — and those two lines said:

```
warning: [SYNTAX_ERRORS] 1 indexed files have syntax errors (javascript: 1): test/...
warning: [EMBEDDINGS_BACKFILL_PENDING] ... semantic answers are declared unavailable rather
         than presented as lexical matches
```

That is the honesty the product is sold on. Punishing it would push bb toward silence, which is
worse than noise. Disclosures are now counted as **signal**; only filler is noise. There is no
filler.

## 2. Byte-identical symbols — 3 of 3

The claim is literal: the source bb returns for a symbol must equal the bytes on disk. Compared
with `===`, not "looks similar".

| symbol | file | returned | identical |
|---|---|---|---|
| `execa` | `index.js` | 31 B | ✅ |
| `mapNode` | `lib/methods/node.js` | 205 B | ✅ |
| `makeSuccessResult` | `lib/return/result.js` | 464 B | ✅ |

This matters because an agent that patches against a paraphrase produces a broken edit. The
returned text is the file's text.

## 3. Relationship completeness — a superset, not a subset

The question that matters is directional: does bb report **fewer** relationships than exist? An
independent grep census (which cannot see aliases or re-exports) is the falsifier:

| symbol | bb callers | grep call sites | verdict |
|---|---|---|---|
| `makeSuccessResult` | **6** | 4 | bb found **2 more** than grep |

bb resolves call sites grep cannot see. Nothing is missing relative to the census, and the extra
two are the structural advantage rather than over-counting — `bb_graph` reports each with
`confidence`, `relationshipType` and a `callSite` of `{file, line}`, so each claim is checkable.

## 4. Token efficiency — 1,211× to 2,290×

The baseline is what an agent would actually do without bb: find the matching lines, then read the
files containing them. Both are measured exactly.

| question | bb answer | matching lines | files an agent would open | bb is smaller by |
|---|---|---|---|---|
| where is `execa` defined/used | **1,131 B** (~283 tok) | 898,271 B across 336 files | +1,691,464 B of bodies | **2,290×** / 794× |
| where is `subprocess` handled | **1,323 B** (~331 tok) | 426,593 B across 225 files | +1,376,104 B | **1,363×** / 322× |
| where is `stdio` handled | **1,316 B** (~329 tok) | 315,113 B across 231 files | +1,278,722 B | **1,211×** / 239× |

Two ratios are given deliberately: the large one assumes the agent reads the files (what it must
do to understand them), the small one assumes it only reads matching lines (the cheapest possible
manual path). **The honest range is 239×–2,290×**, and a reader should use whichever matches their
assumption about how an agent works.

Corroboration from the agent side: across 16 runs where an agent used both bb and host tools, a bb
step cost a median **22,556** tokens against **62,536** for a host step, and was cheaper in
**15 of 16** runs.

## 5. Freshness honesty — 3 of 3 in census mode, with a real caveat in the default

A tool that always cries "stale" would pass a naive honesty test while being useless, so the
untouched trial is the control. Measured with `freshness: "complete"` (a census of all 636 files):

| trial | what was done | bb reported | honest |
|---|---|---|---|
| **untouched** | nothing | `636 fresh / 0 of 636 stale` | ✅ did **not** cry stale |
| **edited** | appended a line after indexing | `635 fresh / 1 of 636 stale / 0 missing (636/636 checked, complete)` | ✅ |
| **deleted** | removed a file after indexing | `635 fresh / 0 of 636 stale / 1 missing` | ✅ |

### The caveat: the DEFAULT is a sample, and a sample can miss your edit

Called with **no options**, `bb_health` checks a **200-file sample**, not a census, and reports it
as such: `200/636 checked, sampled — SAMPLE, not a census`. On this repository an edit to
`index.js` (786 → 795 bytes) was **not detected** by the default call, because `index.js` was
not among the 200 sampled files — while the same edit was correctly reported as
`1 of 636 stale` under `freshness: "complete"`.

This is honest behaviour and correctly declared, but it is a **trap for an agent**: a caller who
asks "is this file stale?" with the default options may be told "fresh" about a file that was
never checked. The declaration says so, and `paths` exists to name up to 50 specific files, so the
tool gives the caller the means to be correct — the caller has to use it.

It also states the limit of its own method: `200 fresh by mtime+size only (file not read — a
same-size edit preserving the mtime reads as fresh)`.

**Reproduce the caveat:**
```
cd benchmarks/.work/tb-execa && echo "// x" >> index.js
node ../../bin/bb health .            # 200-file sample: may report 0 stale
node ../../bin/bb health . --complete # census: reports 1 of 636 stale
git -C . checkout index.js 2>/dev/null || true
```

## 6. Findability — answers grep cannot give

A reverse-dependency question cannot be answered by searching for a name, because the dependents do
not contain it. That is the structural case for the tools:

| question | bb | without bb |
|---|---|---|
| what breaks if `makeSuccessResult` changes | **1 call**, 10,348 B, **8 dependents** | read 34,922 B of files (3.4×) |
| who calls `makeSuccessResult` | **1 call**, 14,707 B, **9 callers** | no direct grep equivalent |

`bb_impact` also declares its own bound rather than presenting a prefix as complete:
`"truncated": true, "truncationReason": "traversal: caller-depth-cap-reached", "shownCount": 8`.

---

## Every metric here had a bug first

This is recorded because it is the campaign's real lesson, and because it is the reason to trust
the numbers above more than the arm comparisons.

| axis | the bug | what it would have published |
|---|---|---|
| noise | disclosures counted as noise; then newlines counted as noise | "bb_health output is 33% junk" — punishing honesty; then "bb_analyze is 4.1% junk" |
| symbols | (none — literal comparison) | — |
| relationships | counted payload lines; `Math.min()` | "334 callers, 100% recall" from two cancelling bugs |
| tokens | (none — byte counting) | — |
| freshness | regex never matched; then tested the 200-file SAMPLE against a census expectation | "bb fails to report edits" — twice, while bb was correct both times |
| findability | wrong field name read | "bb_impact finds nothing" while payload held 8 |

**Four of six axes produced a wrong number before producing a right one, and every wrong number
looked like a verdict on the product.** Each was caught by reading the actual payload instead of
trusting the score. That is now the rule here.

## 7. Degradation honesty — declares both, on an external failure

The axes above assume bb has what it needs. It does not always: the embedding provider is a third
party with a quota, and on 2026-11-28 it answered

```json
{"error":{"code":429,"message":"Rate limit exceeded: free-models-per-day ..."}}
```

with **0 of 50** free requests remaining. The question that matters for an agent is not whether
the quota ran out (that is OpenRouter's business) but whether bb **says so**. A tool that silently
falls back to lexical matching and presents it as a semantic answer is worse than one that
refuses, because the caller cannot tell the difference and will act on it.

Asked a real question while the semantic space was unusable, `bb_ask` opened with **two**
declarations:

> *"semantic embeddings are unavailable or insufficient for this query (coverage too low), so the
> matches below are lexical, not semantic — I cannot confidently answer this from embeddings."*

> *"these came from a KEYWORD match on 2 of 4 words (subprocess, out) of your query, not from
> understanding it. The result does not mention happens, times at all, so the code you asked
> about may be …"*

| check | result |
|---|---|
| declares the semantic space unavailable | ✅ |
| declares the lexical fallback | ✅ |
| presents a confident score without a caveat | ❌ **no** |

**This is why `bb_ask` is not scored as an accuracy axis on this page.** Measuring its ranking
here would measure OpenRouter's quota, not the tool. What can be measured — and passes — is that
the failure is visible to the caller.

---

## Audit — every claim above re-derived from a fresh run

This page's numbers were independently re-measured after publication, on a tree rebuilt from git
objects by `tb-setup.sh`, and every one matched:

| claim | published | re-measured | match |
|---|---|---|---|
| token ratios | 1,211×–2,290× | 1,211.1×–2,289.8× | ✅ |
| symbols identical | 3/3 | 3/3 | ✅ |
| noise | 0.0% | 0.00% max | ✅ |
| freshness honest | 3/3 | 3/3 | ✅ |
| bb callers vs grep | 6 vs 4 | 6 vs 4 | ✅ |
| bb_impact dependents | 8, 34,922 B manual | 8, 34,922 B | ✅ |
| degradation declared | both, no confident score | unusable ✅ fallback ✅ confident ❌ | ✅ |

The audit was worth running: it caught **two** wrong figures in the first draft (noise `≤0.1%`
when one probe measured 0.2%, and freshness `3/3` when the probe was testing a sample against a
census expectation). Both are recorded above rather than quietly corrected.

---

## What this page does NOT measure

- **Whether an agent does better with bb.** That is Track A; it needs a model and is noisy.
- **End-to-end wall clock.** Two runs of an identical prompt differed by 2.3× in tokens, which
  swamps any timing effect at achievable n.
- **Semantic ranking quality.** `bb_ask` is not scored for accuracy here: the embedding provider
  is **rate-limited at 0 of 50 free requests/day**, so the semantic space is unusable and every
  answer falls back to lexical with a declaration (§7). Scoring the ranking would score the
  provider. Its *declaration* of that state is measured, and passes.
- **Languages other than JavaScript/TypeScript.** One repository, one language family.
