# HEAD `03f74fe7a` — express and lodash re-verified, and the absence question answered

Both units completed on stores built from current HEAD. Every number below comes from a store that
passed the gate (`brain_index_status.status = complete`, `quick_check = ok`, both binding markers
non-zero, WAL-consistent backup copy).

---

# UNIT 1 — the two corpora, and a SEVENTH checker bug that inflated both

## Final tables at HEAD

| corpus | resolved | OK | WRONG | unverifiable |
| --- | --- | --- | --- | --- |
| **moment** | 6,323 | 6,108 | **17** | 198 |
| **express** | 1,004 | 925 | **12** | 67 |
| **lodash** | 2,341 | 702 | **112** | 1,527 |

moment is **0.27% wrong**. Express **1.2%**. Lodash **4.8%**.

**Both of the numbers the lead quoted were inflated by an error in MY checker, not by the store** —
express 62 → **12**, lodash 152 → **112**.

## The seventh instrument bug: a spelling test applied to languages that do not spell

My `contains` check demanded the symbol's name appear on its declaration line, and on failure called
the row WRONG. The reasoning — "an identifier must appear on its declaration line" — is sound for JS
and **false for structural symbols, whose name is a POSITION rather than text**:

```
.github/workflows/scorecard.yml:13   - cron: '16 21 * * 1'      symbol name: `item_0`  (type: class)
vendor/.../debugger.css:78           .sourceBox > .sourceRow    symbol name: `.sourceRow`
```

Those names can **never** appear on their line, so the test was *guaranteed* to fail. It was not
measuring the store; it was measuring my assumption that every symbol is a JS identifier.

The guard now requires the file's language to name symbols textually before a spelling failure may be
called WRONG; otherwise the row gets the declaration-line verdict only, which is the real content of
a `contains` edge.

| corpus | WRONG before | WRONG after | of which was the artifact |
| --- | --- | --- | --- |
| express | 62 | **12** | 50 (all YAML) |
| lodash | 152 | **112** | 40 (38 YAML, 1 markdown, 1 XML) |

**Fifth time an instrument accused a pass and the instrument was at fault.** Same lesson as the
other four: caught by reading the rows, and by noticing that `item_0` cannot be a text lookup.

## Does lodash's remaining 112 have ONE shape, or 112 reasons?

**Neither. It has two shapes, and both are real.** Broken down by the SOURCE file's language:

| corpus | source language | resolved | WRONG | wrong% |
| --- | --- | --- | --- | --- |
| express | javascript | 470 | **12** | 2.6% |
| express | yaml / json / md / html | 534 | **0** | 0.0% |
| lodash | markdown | 1,585 | 5 | 0.3% |
| lodash | **javascript** | 285 | **68** | **23.9%** |
| lodash | **css** | 40 | **39** | **97.5%** |
| lodash | yaml / json / html / xml | 431 | 0 | 0.0% |

### Shape 1 — lodash JS: 68 wrong, dominated by ONE vendored file

**53 of the 68 are `vendor/firebug-lite/src/firebug-lite-debug.js`** — a vendored standalone browser
debugger that contains **zero** `require`/`import` statements by design:

```js
// line 489
value = eval(unescape(parts[1]));
//   bound to `unescape` @ lodash.js:15271
// firebug-lite-debug.js has 0 imports; it loads in a <script> tag and uses globals.
```

So the file cannot reach `lodash.js` by any import path, and a bare `unescape`/`isFunction`/`A` is
bound to lodash's same-named symbol. **This is the guard shape**, and it is not lodash-specific: a
vendored third-party file with no import graph is a name-collision magnet.

### Shape 2 — lodash CSS: 39 wrong of 40, ONE pattern

A CSS `contains` row's line is not the member's declaration line in 39 of 40 cases — the selector
tree is flattened differently from the line attribution. **A whole-language defect in CSS
containment**, worth its own investigation and not express-shaped at all.

Express has neither shape: its 12 remaining are 10 `uses`/`instantiates` of `View` in
`lib/application.js` (a constructor alias the import graph misses) and 2 others.

---

# UNIT 2 — the absence fallback: YES, it exists in COMPLETE corpora, and it is a DIFFERENT defect

## The answer to the lead's question, precisely

The lead asked: *is the fallback correct for a store where the target IS present?* If a file is
indexed but the symbol is not declared there, binding to a same-named symbol elsewhere is a wrong
binding, not a fallback.

**Measured: yes, and it is worse than the react case because the receiver is resolvable.** I searched
for the react fingerprint — `(name, receiver file)` pairs where **two or more** source files bind to
that receiver **and cannot reach it by any import path** (direct import, barrel, or the resolver's own
recorded `brain_import.resolved_symbol_id`):

| corpus | (name, receiver) pairs | rows involved |
| --- | --- | --- |
| moment | 7 | 16 |
| express | **0** | **0** |
| lodash | **6** | **52** |

**Express is clean. Moment and lodash are not.**

```
lodash   22 of 22  'A'          -> vendor/underscore/test/objects.js
lodash   15 of 15  'isFunction' -> lodash.js        (source: firebug-lite-debug.js)
lodash    8 of  8  'result'     -> lodash.js
moment    4 of 10  'isValid'    -> src/lib/create/valid.js
```

## WHY THIS IS NOT THE REACT CASE, and why it matters

I checked whether the receiver symbols actually exist in their claimed files:

```
'isFunction' in lodash.js                          DECLARED at line 11746
'A'          in vendor/underscore/test/objects.js  DECLARED at line 65
'result'     in lodash.js                          DECLARED at line 13722
```

**All present.** So the two populations differ in mechanism, and only one is unavoidable:

| | react | moment / lodash |
| --- | --- | --- |
| target file in store | **no** (Flow, unparseable) | **yes** |
| receiver symbol declared | n/a — the file does not exist | **yes, in a different file** |
| resolver's behaviour | best available guess | **a same-named symbol in an unrelated file** |
| avoidable? | no | **yes** |

React's fallback is a *consequence* of missing evidence. Lodash's is a **name collision between two
files that both exist**, where the source cannot reach the receiver at all. The store holds every fact
needed to refuse it.

## RECOMMENDATION: this is a guard, not a documented limit

The rule is the r1 scoping rule, applied to a different population: **a cross-file binding whose
source file cannot reach the target's file by any import path, and whose target was NOT reached
through a resolved import record, is a name collision and should not be bound.** The r1 pass already
implements this for `bindingBasis = r1-qualified-name`; these rows carry other bases, which is why
they survive it.

**Scope: it would withdraw 52 rows on lodash, 16 on moment, 0 on express, and would very likely
remove the large majority of lodash's remaining 68 JS wrong rows.** It would also remove most of the
53 firebug-lite mis-bindings, which are the single largest wrong-binding cluster left in a complete
corpus.

I have NOT implemented it — it belongs in `parallel-indexer.ts`, which is the lead's file, and the
decision to widen r1's population to other binding bases is a policy call, not a measurement.

---

# Receipts

All stores gated before use:

```
moment   status=complete  files=663   rows=103,424  resolved=6,323  markers 16025 / 450
express  status=complete  files=190   rows=17,750   resolved=1,004  markers    65 / 338
lodash   status=complete  files=76    rows=54,587   resolved=2,341  markers    10 /  36
```

lodash required `BB_FILE_TIMEOUT_MS=180000`: `test/test.js` is 814 KB and its worker was killed on the
default timeout, leaving the store `partial` (75/76). With the longer timeout all 76 files store and
the status reads `complete`. **The default timeout is too low for large single JS files**; a corpus
with one 800 KB file silently loses it.

## Reproduction

```
python3 validation/js-lane/verify-react-store.py <store>/brain.db <projectId> <copy>.db
python3 validation/js-lane/verify_resolved.py    <copy>.db <corpus> .corpus/<corpus>
python3 validation/js-lane/absence-fallback.py   <copy>.db <corpus> .corpus/<corpus>
```
