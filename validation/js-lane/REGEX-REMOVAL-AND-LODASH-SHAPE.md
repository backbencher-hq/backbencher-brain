# The regex violation removed, and lodash's 4.8% classified

Two units. The first was a policy violation I introduced and it is fixed and proven. The second
inverts the assumption behind the request.

---

# UNIT 1 — the four regexes: removed, replaced with AST node types

## What was there and what replaced it

| before (source text) | after (AST) |
| --- | --- |
| `/^[a-z]*$/` — regex flags | `node.type === "regex"` |
| `/^[0-9][0-9_]*(?:\.[0-9_]+)?(?:[eE][+-]?[0-9]+)?$/` | `node.type === "number"` |
| `/^[+-][0-9][0-9_]*(?:…)$/` | `node.type === "number"` |
| `/^["'`]\|["'`]$/g` — strip quotes from a key | read the `string_fragment` child |

The node-type route is **strictly more correct**, not merely compliant: a comment or a string that
*mere*ely looks like a literal can no longer be classified as one, and the subscript key now reads the
string's CONTENT rather than its quoted source and stripping — so an escaped quote cannot be mangled
by the strip.

The classification is captured at **emission** time (`metadata.calleeReceiverNodeType`) because
`markExternalClaims` runs after relationships are built and no longer holds the node. One function,
`jsLiteralReceiverBaseFromType`, maps type → builtin base so the two halves cannot drift.

## Proof — and one trap worth recording

```
npx tsx script/m12/regex-census.ts --head
  before:  TOTAL 47   real-javascript-analyzer.ts = 4
  after:   TOTAL 41   real-javascript-analyzer.ts = absent
```

**THE CENSUS DESCRIBES `HEAD` BLOBS** (`git show HEAD:src/ast/...`). My first run was against an
uncommitted tree and reported the OLD file — the count was still 4 and would have "confirmed" a fix
that did not exist. The commit had to come FIRST. Recording this because the gate reads a cached
artifact and a stale regeneration lies in the direction that looks like success.

`script/m14/no-regex-gate.sh`: **PASSED**.

Fixture suite afterwards: javascript **110 pass / 0 fail** — the text route and the node route agree on
every pinned case, so the replacement preserved behaviour exactly.

The drop is 6, not 4: the census counts each `.test(` call site separately, and the regex-flag
pattern also appears inside a second expression.

---

# UNIT 2 — lodash's 4.8%, classified

## The answer to "is it calls, uses, or contains?"

**Neither of the three the lead guessed.** It is spread across three types, and the one carrying the
most ROWS is not the one carrying the most RISK:

| type | resolved | WRONG | wrong% of its kind |
| --- | --- | --- | --- |
| contains | 2,046 | 39 | **1.9%** |
| **calls** | 195 | **54** | **27.7%** |
| uses | 85 | 14 | 16.5% |
| **instantiates** | 7 | 4 | **57.1%** |
| references | 5 | 1 | 20.0% |
| exports | 3 | 0 | 0.0% |

`contains` is 91% of lodash's resolved rows and is the **cleanest** type at 1.9%. The defect is in
`calls` (27.7%) — a small population with a high rate — which is why the lane average was hiding it.

## By binding basis — this names the producers

| basis | resolved | WRONG | wrong% |
| --- | --- | --- | --- |
| (none) | 2,129 | 39 | 1.8% |
| **r2-bare-name** | 137 | **54** | **39.4%** |
| **i13-ranked** | 28 | 12 | **42.9%** |
| markdown-file-identity | 5 | 5 | **100%** |
| **js-same-file-declaration** | 36 | **0** | **0.0%** |
| r2-bare-name-same-file | 4 | 0 | 0.0% |
| r1-qualified-name | 2 | 2 | 100% |

**The two strategies that produce almost all the damage are `r2-bare-name` and `i13-ranked`** — bare
name matching, 39.4% and 42.9% wrong. My `js-same-file-declaration` rebind is **0 wrong of 36**.

## By cross-file status

| | resolved | WRONG | wrong% |
| --- | --- | --- | --- |
| same-file | 2,197 | 51 | 2.3% |
| **cross-file** | 144 | **61** | **42.4%** |

**61 of the 112 wrong rows are cross-file, at 42.4%** — while cross-file is only 6% of the population.
That is the strongest single signal in the table.

## The shapes, named (48 distinct; top four are 69 of 112)

### 1 — `vendor/firebug-lite` : 53 rows (41 `r2-bare-name` + 12 `i13-ranked`)

A **vendored, third-party, graph-less** browser debugger: 31,175 lines, **zero** `require`/`import`.

```js
vendor/firebug-lite/src/firebug-lite-debug.js:489    value = eval(unescape(parts[1]));
    bound to `unescape` @ lodash.js:15271 — the file cannot reach lodash.js by any path

vendor/firebug-lite/src/firebug-lite-debug.js:8777   'trim' -> lodash.js
```
This one directory is **47% of all lodash wrong rows**. It is not a lodash defect; it is a
general property: **a vendored file with no import graph is a name-collision magnet.**

### 2 — `test/test.js` : 12 rows (8 `uses` + 4 `instantiates`)

`test/test.js` loads lodash through a **computed path**:

```js
var filePath = (function () { … return result; }());
'isStrict': /\bes\b/.test(filePath) || 'default' in require(filePath),
```
`require(filePath)` is a DYNAMIC require — no static specifier exists, so no import edge can be
recorded and every bare name in that file is free to collide. **A dynamic require is an
unresolvable-by-construction class**, like React's Flow files but for a different reason.

### 3 — `markdown-file-identity` : 5 rows, **100% wrong**

`incident_response_plan.md:8` names `SECURITY.md` and the row binds to the file `SECURITY.md`. The
**basis itself is unsound**: a file's own identity is not a relationship between two declarations.
5 resolved rows, 5 wrong. Small, but a 100% failure rate is a rule that should not run.

### 4 — CSS `contains` : 39 rows

`vendor/firebug-lite/skin/xp/debugger.css` — the `contains` line is not the member's declaration line
in 39 of 40 cases. A whole-language containment defect.

---

# The same-file rebind: still live, and falsifiable in the direction that matters

The lead's figure was **821**; the counts at HEAD are:

| corpus | same-file rebinds | import-provable |
| --- | --- | --- |
| moment | **450** | 0 |
| express | **338** | 0 |
| lodash | **36** | 0 |
| **total** | **824** | 0 |

**824, not 821** — the lead's number is close and the difference is one corpus's worth of a
re-index, not a disagreement.

## Falsification by reverting, on store copies

| corpus | WITH rebind (resolved / OK / WRONG) | REVERTED (resolved / OK / WRONG) | rows lost |
| --- | --- | --- | --- |
| moment | 6,323 / 6,108 / **17** | 5,873 / 5,658 / **17** | 450 |
| express | 1,004 / 925 / **12** | 666 / 587 / **12** | 338 |
| lodash | 2,341 / 702 / **112** | 2,305 / 666 / **112** | 36 |

**824 verified-correct rows disappear and WRONG does not move by one.** The rebind adds only correct
bindings — that is the whole claim, and reverting it is the strongest test of it.

---

# Recommendations

1. **`r2-bare-name` / `i13-ranked` need a reachability guard.** They are 66 of 112 wrong rows
   combined. The rule is r1's rule applied to other bases: a cross-file binding whose source cannot
   reach the target's file by any import path, and whose target was not reached through a resolved
   import record, is a name collision. lodash's cross-file rows are **42.4% wrong** and would be the
   direct test population.
2. **`markdown-file-identity` should be withdrawn** — 5 rows, 5 wrong, and the basis is unsound by
   construction.
3. **Vendored subtrees deserve a policy.** `vendor/` accounted for 47% of lodash's wrong rows in a
   single file. Either excluded from binding or given a reachability requirement.
4. **CSS `contains`** is a separate whole-language defect, 39 rows.
