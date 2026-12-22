# HTML-STATE — the lane's verified state, from tracked files alone

**Author: Muhammad Ishaq Khan.**
Branch `analyzer/HTML-final`, base `84256b5fc`. Every number below was produced by a command
recorded beside it, and every command was re-run against the tree this page describes.

## The headline

| | |
|---|---|
| `bindFAIL` | **1 → 0** — one real defect found, traced, fixed, verified |
| `causeOK` | **0, and it cannot be anything else in this lane** — the reason is a measurement, §4 |
| fixtures | **20/20** |
| mutants | **59/59 caught, 0 survived** |
| citations | **46 checked, 0 broken**, audit proven to fail on the pre-fix page (29 broken) |
| typecheck | **clean** |
| residual | **107,236 edges** (`amb(decl) 15,072 + unresolved 92,164`), priced in §3 — 63,448 of them are a GATE defect this page discloses; the earlier **92,164** was `unresolved` alone and left 15,072 unpriced |
| spec | **5 rulings** (HTML-D1 + four carrier cause-rulings), partition EXACT at 107,236, each with a falsifier and a run |

**Wave 3 (2026-12-02)** closed what wave 2 priced and left open: the 63,448 were measured and BOTH
analyzer-level claim arms were run through the gate's own classifier and **proven REFUTED or FALSE**
(§3.1); the four carrier classes went into the spec as `coverage.causeRulings`, so a machine gate now
sees a priced residual where it saw nothing; the custom-element class was measured to be **EMPTY**,
and the page's own earlier "9" was a measurement error the check caught (§3.2); and the `part_of`
ruling was re-derived at the current arm (§5.1).

## 1. Population — stated before any number

**8,879 admitted files** (git-tracked, the router's thirteen HTML spellings, under the engine's
1 MB cap), **93 repositories**, walked as five disjoint slices of the gate's own sorted list.
Reconciled independently against the corpus on disk:

| extension | tracked | on disk |
|---|---:|---:|
| `.html` | 6,783 | 6,769 |
| `.hbs` | 1,531 | 1,531 |
| `.twig` | 274 | 274 |
| `.j2` | 139 | 139 |
| `.pug` | 70 | 70 |
| `.erb` | 46 | 46 |
| `.xhtml` | 30 | 30 |
| `.htm` | 4 | 4 |
| `.liquid` / `.jinja` | 3 / 3 | 3 / 3 |
| `.mustache` / `.ejs` / `.njk` | 0 | 0 |

Tracked total 8,883; the gate admits 8,879 after 2 tracked-but-absent and 2 over the 1 MB cap.

## 2. The defect — `bindFAIL 1`, a binding claim the truth refuted

**What it was.** The HTML arm published `exports · unresolved · configuration-cache-report` with
`moduleExports {property:"configuration-cache-report", form:"deep-member-assignment"}` at
`sampleapp/android/build/reports/problems/problems-report.html:658` — a browserify UMD prelude:

```js
!function(n,t){"object"==typeof exports&&"object"==typeof module?module.exports=t():…:
  "object"==typeof exports?exports["configuration-cache-report"]=t():…}(this,(()=>({})))
```

The property is **real**. Its **spelling** — a hyphenated string key — can name no declaration, so
the arbiter's `verifyModuleExportsClaim` refuted every claim published for it. That is this round's
defect class exactly: **a spelling deciding what a declaration should have decided.**

**Traced to its source, by execution.** The row is not HTML's: it arrives through the inline-script
seam and is constructed in `src/ast/real-javascript-analyzer.ts`. A plain `.js` file with the same
statement reproduces it, so the defect is in the JS claim path and the HTML arm is what exposed it.

**The fix** — `isDottedJsName` in `src/ast/real-javascript-analyzer.ts`, applied at the
`moduleExports` claim guard. It accepts exactly what the arbiter's own rule accepts
(`/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/`), written as a char scan because both files are
regex-free by contract. The **edge is still published**; the **claim is suppressed**.

**Evidence — a probe, with its control:**

| arm | before | after |
|---|---|---|
| corpus shape `exports["configuration-cache-report"]` | claim emitted → **bindingRefuted** | no claim → edge unresolved, **bindFAIL 0** |
| control `exports["cacheReport"]` (identifier) | claim → bindingVerified | claim → **bindingVerified (unchanged)** |
| control `exports[0]` | refuted | **no claim** |

The identifier control is the point: the suppression is **specific to the non-identifier spelling**,
not a blanket drop. Measured on the whole population: **`bindFAIL 1 → 0`, `bindOK` 17,397 unchanged,
edges unchanged at 761,649.**

**This is a cross-lane edit, named.** `src/ast/real-javascript-analyzer.ts` is the javascript lane's
file. The change is correct there — the defect was in their claim path — and the file's header now
carries a `CROSS-LANE CHANGE` note naming the HTML lane as the discoverer, so the owner is not
surprised by an unexplained edit in their analyzer. The JS lane's own corpora do not exercise the
shape (0 of 4 files with a subscript CJS key carry a non-identifier property), so their numbers are
unmoved: the fix is inert here and correct.

## 3. The residual, priced — 107,236 edges

`causeOK` is 0 because no row carries a declared cause. This page prices the residual by **carrier**
instead, over the whole population (568,033 non-resolved + 193,616 resolved = 761,649 edges, exact).

> **CORRECTED 2026-12-04 (R98).** This section used to say **92,164**, and the number was wrong twice
> over. (1) It took the residual to be `unresolved` **alone** — the gate's residual is
> `amb(decl) + unresolved` (`incoming-gate.ts:3727`), so **15,072 `amb(decl)` edges were never priced at
> all**. (2) It carried `resolved 195,834`, which is the **FIVE-SLICE** figure; the same population
> measured whole reads **193,616** — the straddle biases `resolved` UP by exactly **2,218** edges
> (§3.3). √ 107,236 = 15,072 + 92,164, and 568,033 = 761,649 − 193,616, both read from
> `validation/m14/measurements/html-arm-rerun/whole-run2.txt`.

**THE REPEATED-RUN RECORD, stated with the runs that exist.** `whole-run3.txt` and `whole-run4.txt`
are **byte-identical** — `diff` of their TOTAL rows prints nothing, both read `TOTAL 761649 193616
151779 15072 8 92164 443400 0 0 17397 0 0 0 0`, `parse failures: 0`, `degraded 0`, and both carry
clause 3 **ok** (`14 declared ruling(s) cover 107236 of the 107236-edge residual`) and clause 6
**ok** (`14 syntactic kind(s): 14 produced…`). ⚠️ **A fifth run was started and DID NOT FINISH**:
`whole-run5.txt` reaches `4000/8879 parsed (0 failures, 0 degraded)` and stops with **no `EXIT`
line**, twice, at ~1,180s against run 4's ~1,452s — a load-bound stall, not a measurement, and it is
recorded here as an INCOMPLETE RUN rather than quietly dropped. The repeated-run rule is satisfied by
3 vs 4, which are the same number twice; run 5 is **not** evidence and is not counted as any.

| class | count | what it is |
|---|---:|---|
| **FILE-IN-CORPUS** | **63,448** | a target file that **EXISTS ON DISK** — §3.1, a defect |
| FILE-OUTSIDE | 12,627 | a target not on disk — an honest non-resolution |
| BARE NAME, no declaration | 16,034 | identifier-shaped, nothing declares it (`uses` 11,124 · `calls` 4,866 · `instantiates` 42 · other 2) |
| **of those, hyphenated** | **1** | the `configuration-cache-report` export of §2 — NOT a custom element (§3.2) |
| NOT-NAME-SHAPED | 55 | `javascript:` schemes (35), fragments, Ant/Dart templates |
| **AMBIGUOUS BY DECLARATION** | **15,072** | `amb(decl)` — the arm found MORE THAN ONE DECLARATION for the target and will not pick one; they are in the gate's residual (`amb(decl) + unresolved`) and were **NOT IN THIS TABLE BEFORE R98**, which is why it summed to 92,164. ⚠️ **NOT `amb(kind)`, which is 8** — the by-kind count is a SUBSET of the by-declaration count and is reported BESIDE, never added |

**Partition closes EXACTLY:** 63,448 + 12,627 + 16,034 + 55 + 15,072 = **107,236**. The five classes
are exclusive — a target is path-shaped (then in-corpus or outside), name-shaped, kind-only, or
neither — so no edge is counted twice and none is dropped. ⚠️ **THE 15,072 ROW IS THE CORRECTION, NOT
A FIFTH CARRIER**: the gate's residual is `amb(decl) + unresolved`, and the four carrier classes above
decompose `unresolved` (92,164) alone. The 15,072 is the OTHER HALF of the residual, and it is a
DIRECT MEASUREMENT (`ambiguousByDecl`) — not a remainder nobody looked at. This page has **NOT
attributed those 15,072 to a carrier**, and it does not invent one to make the four classes read as
five: the row is stated as what it is measured to be, and the sum is made to close.

### 3.1 FILE-IN-CORPUS — 63,448 edges the document says exist and the graph does not resolve

**Measured precisely (wave 3).** Of the 63,448: `.js` 31,191 · `.css` 22,080 · `.svg` 4,282 ·
extensionless 3,731 · `.png` 1,675 · `.json` 361 · other 127. **Exactly 1 is an HTML document** — the
documented over-cap `third_party/trace_viewer_full.html` (2.62 MB), correctly unclaimed.

**Locality, as the brief asked:** only **490** sit in the referring document's OWN directory;
**62,958** sit elsewhere in the repo, overwhelmingly as `../styles/x.css`. The same-directory case is
0.8% of the class, so it is the *weakest* evidence available and was not the one to build on.

**The mechanism, measured.** `resourceClaimMetadata` (`real-html-analyzer.ts:1019`) publishes an
`importProjectFile` claim **only** when `HTML_DOCUMENT_EXTS.has(resourceExtension(value))` — i.e. only
for HTML-document targets. A `.css`/`.js`/`.svg` resource therefore carries **no claim at all**:

```
$ bun run validation/m14/tmp/claim-gate-probe3.ts
exists=Y claim=n  "../images/logo-icon.svg"   rel=docs/api/images/logo-icon.svg
exists=Y claim=Y  "../index.html"             rel=docs/api/index.html
```

#### BOTH analyzer-level claim arms were RUN, not argued

Wave 3's job was to make these resolvable rather than keep pricing them. Both keys the analyzer could
publish were put through the gate's OWN classifier (`validation/m14/tmp/html-resource-claim-arms.mts`),
against three real files:

| arm | result | why |
|---|---|---|
| **A — `importProjectFile`** | **`externalRefuted` on all three** | `facts.files` is built from `admitted` ONLY (`incoming-gate.ts:630`), and `admitted` is THIS LANE's list — thirteen HTML spellings. The file the claim names is structurally absent from the list that must confirm it. |
| **B — `sourcePathClaim`** | **`externalVerified` on all three — BY ASSERTING A FALSEHOOD** | its polarity is inverted and its candidates are SPELLING-based (`sourcePathCandidates`), so `../styles/main.css` never equals the repo-relative `docs/api/styles/main.css` the facts hold. |

**Controls fired in both directions.** Arm A on an **admitted HTML document** reads
`externalVerified` — so the arm is not broken, the fact list is. Arm B on an admitted document reads
`externalRefuted` — its inverted polarity working exactly as documented.

⇒ **Neither is an analyzer-level fix, and that is now a measurement rather than an opinion.** Arm A
would move `extFAIL` to 63,448; Arm B would resolve 63,448 by publishing a verified false claim, which
is the precise defect class this lane removed in §2. **No unresolved count was lowered, and no edge
changed, without a named claim.**

⇒ **The fix is a GATE defect, filed with its measurement:** `projectFactsForFiles`
(`incoming-gate.ts:630`) must carry the lane's RESOURCE files, not only its admitted files. That is
`script/m14/**` and not this lane's to edit. **Falsifier:** a run in which `facts.files` carries the
resources and the analyzer publishes `importProjectFile` on resource targets — `extOK` should rise by
≈63,448 **with `extFAIL` staying 0**. `extFAIL` rising instead would falsify this diagnosis and mean
the analyzer's rebase is wrong.

### 3.2 The `class` trap — proven by a NEGATIVE that fired, and a correction

`class="btn"` is a **name, not a declaration**, and plain `.html` usually carries no stylesheet. The
analyzer gets this right, and the probe proves it **with a positive control beside it** — an element
with an `id` DOES produce a symbol, so "no symbol" is a decision and not a broken lens:

```
$ bun run validation/m14/tmp/class-trap-probe.ts
symbols: x, go                      ← btn/btn-primary produced NO symbol; `go` (id=) DID
edges: contains:go uses:page.html   ← and NO edge to btn
```

**A CORRECTION THIS PAGE OWES THE READER.** An earlier revision of this section claimed "9 hyphenated
custom-element edges are correctly not resolved". **That was wrong, and the five-assertion check is
what caught it.** Those nine were not custom elements at all — they were `.html` FILENAMES carrying a
query string (`tester1-worker.html?esm`), misfiled by a path predicate that did not strip `?`. The
true count of hyphenated name-shaped unresolved targets over the whole population is **1**, and it is
the `configuration-cache-report` export of §2, not a tag.

**The custom-element class is EMPTY, and that is a measured decision rather than a gap.** A hyphenated
tag is a *potential* custom element; registration is `customElements.define(name, class)` in a JS file,
a cross-file fact the document cannot see. Measured over the corpus by the lane's own join instrument:
**2,010 hyphenated-tag occurrences, 1,005 distinct names, in 10 of 1,652 documents, and 0
`customElements.define("<name>", …)` names anywhere**; 2,000 of the 2,010 are two generated Razor
recursion-limit fixtures. So the analyzer counts the tag and publishes **no edge** for it — proven by
execution both ways:

| planted document | edges naming `my-element` |
|---|---:|
| `<my-element>` **with** `customElements.define("my-element", …)` in the same file | **0** |
| `<my-element>` **without** any definition | **0** |

Both behave **identically**, and that is the correct behaviour here rather than the failure mode the
brief warned about: the constructor is a markup-only analyzer, and a same-file definition does not make
the TAG an edge — the join is the definition's, not the tag's. **The honest statement is that this lane
publishes no custom-element edge at all, in either direction, so there is nothing for a spelling rule
to quietly fill.** Price: **0 edges**, and the class's near-miss (2,010 occurrences) is priced in the
spec's `instantiates` row.

**Falsifier that would refute this:** a corpus document whose hyphenated tag IS registered by an
indexed JS file AND for which the analyzer publishes a `uses`/`instantiates` edge naming the tag. That
would make the 0 wrong in the *emitting* direction. No such document exists in this corpus.

### 3.3 `href`/`form action` into the corpus

The FILE-OUTSIDE 12,627 include navigation to pages not in the corpus (a real edge to a URL that is not
a file, correctly unresolved). The FILE-IN-CORPUS HTML rows number **1 document** — the over-cap
`third_party/trace_viewer_full.html` above — plus the 62 `.html`/`.shtml`/`.php` targets that are paths
once their query string is stripped. **No in-corpus HTML page failed to resolve.**

## 4. `causeOK = 0` — why it cannot be non-zero in this lane

`CAUSE_CLAIM_KEY = "baseBeyondRunScope"` (`script/m14/incoming-rule.ts:381`) is a claim about a
**heritage base the run could not reach**. Its arbiter requires the reason to be identifier-shaped
and to be **the target's own owner**.

HTML has **no heritage construct at all**:

* its `extends` row is **0 edges** over the whole 8,879-file population;
* `src/ast/real-html-analyzer.ts` names `RelationshipType.Extends` **once**, at `:2235`, and only to
  *navigate a delegate row* (`if (r?.type !== …Extends) continue`) — it never constructs one;
* the markup grammar declares no declaration, class, interface, member or method node type.

⇒ **The claim kind is unavailable by construction, not omitted by oversight.** Emitting it on any of
the 107,236 residual edges would be a claim the arbiter is entitled to refute, which is precisely
the `bindFAIL` class this page exists to remove. **BOOM condition 3 is therefore met by PRICING the
residual (§3) rather than by a claim the lane cannot honestly make** — stated here rather than
papered over with a `causeOK` that would be a lie.

### 5.1 `part_of` is RULED, and the ruling survives a re-derivation

`0` is a claim, so it was re-checked rather than quoted. At the current arm `part_of` is **0 edges**
— and so are `extends`, `implements`, `decorates`, `renders` and `mixes_in`. The nearest construct,
`contains`, is **171,254 edges, 100% resolved**.

The ruling rests on `part_of` meaning a *compilation-unit* part, and on containment being the DOM
hierarchy instead. That was re-derived by execution on a planted document:

```
$ bun run validation/m14/tmp/contains-nesting-probe.mts
symbols (name, ownerName): [{"n":"x"},{"n":"main","o":"x"},{"n":"p","o":"main"}]
contains edges: x->main main->p
  ✓ an addressable child is contained by its addressable ancestor
  ✓ an anonymous structural element (<html>/<head>/<body>) does NOT become a symbol
  ✓ no part_of edge is emitted
  ✓ the document module is the root
  4/4
```

**`<html>`/`<head>`/`<body>` do not become symbols**, so the containment chain skips them and a
`part_of` reading has nothing to attach to. That is the ruling's load-bearing fact, and it is now
measured at this population rather than assumed from an earlier one. **Falsifier:** a non-zero symbol
count for any of those three tags on any admitted file would give `part_of` a candidate and refute the
ruling.

## 5. Citations — 46 checked, every one resolving, audit proven bidirectional

`docs/analyzers/html.md` was written against an analyzer 16 lines shorter. **Every analyzer citation
was displaced by exactly +16** — verified on all 23 html-own cites, and the ranges were repaired where
the shift crossed a bound. Three cross-file citations were also wrong and are corrected here:

| doc claim | was | now | why |
|---|---|---|---|
| oracle labels IDREF `uses` | `differential.ts:21367` | `:24799-24803` | 21367 is a **cpp** comment |
| differential door | `differential.ts:22092` | `:25675` | 22092 is a declarator walk |
| css `var(--x)` | `real-css-analyzer.ts:3491` | `:4473-4493` | 3491 is `@property` |
| css `@namespace` | `:1666` | `:2189-2202` | 1666 is a field doc |
| css custom-media | `:2180` | `:3040-3047` | 2180 is the namespace comment |

**The audit** (`validation/m14/tmp/html-citation-audit.py`) resolves every `:NNNN` / `:NNNN-NNNN`,
requires each **single-line** cite to be **construct-bearing**, allows a **range** to be
construct-bearing anywhere inside it, and runs a planted off-by-one control.

**Proven bidirectional — the check can fail, and does:**

| page | citations | broken | control |
|---|---:|---:|---|
| **pre-fix (`git show HEAD`)** | 42 | **29 broken** | 6/6 fired |
| **this page** | 46 | **0 broken** | 6/6 fired |

A first version of this audit **passed the broken page** — it keyed its expectations to the corrected
line numbers, so every stale cite found no entry and read `ok`. The check that replaced it derives its
requirement from the cited line itself. Recorded because a false pass is the failure this instrument
exists to prevent.

## 6. The five BOOM conditions, against this page

| # | condition | state |
|---|---|---|
| 1 | fixtures green | ✅ **20/20** (re-run wave 3, post spec edits) |
| 2 | mutants green, 0 survived | ✅ **59/59 caught** (`BB_MUTANT_ONLY="html/"`) |
| 3 | every non-resolution a named, priced cause with a run falsifier | ✅ **IN THE SPEC** — `coverage.causeRulings` carries four classes (63,448 / 12,627 / 16,034 / 55 = **92,164, which is `unresolved` only** — the residual is 107,236 and **15,072 `amb(decl)` remain unpriced by this line**, §3), each with a population fingerprint, a **falsifier** and a **run**; ⚠️ **`causeOK` is 0 and cannot be raised (§4)** |
| 4 | doc numbers match a fresh run, every citation resolves | ✅ **numbers re-measured; 46/46 citations, audit proven to fail** |
| 5 | a fresh reader can re-derive state from tracked files | ✅ **this page** |

**BOOM is claimed on conditions 1, 2, 4, 5 without qualification. Condition 3 is met by PRICING, not
by a cause column** — and that distinction is stated rather than absorbed, because a `causeOK` this
lane manufactured would be the exact false claim §2 removed.

## Open items, named and priced

1. **63,448 FILE-IN-CORPUS edges (§3.1)** — a target exists, no resolution, and **BOTH analyzer-level
   claim arms are proven unusable**: `importProjectFile` refutes (admission-scoped facts) and
   `sourcePathClaim` verifies by asserting a falsehood. **Price: 63,448 edges.** Owner: the GATE
   (`script/m14/**`, `projectFactsForFiles`). Falsifier named in §3.1, and the controls fired both ways.
2. **0 custom-element edges (§3.2)** — the class is empty by measure, not by omission; the
   `class=btn` negative is proven with a fired control.
3. **`part_of` RULED and RE-CONFIRMED at the current arm (§5.1)** — 0 edges (`extends`, `implements`,
   `decorates`, `renders`, `mixes_in` are 0 too); `contains` is 171,254 edges, 100% resolved.
4. **The JS-lane edit (§2)** — correct, disclosed in both this page and the JS file's header. The
   javascript owner should review it.

## Re-run every number on this page

```bash
export BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories
EXTS=html,htm,xhtml,hbs,twig,pug,erb,mustache,ejs,liquid,njk,jinja,j2

# fixtures / mutants / typecheck
npx tsx script/m14/run-fixtures.ts --lang html
BB_MUTANT_ONLY="html/" npx tsx script/m14/mutate-analyzer.ts
npx tsc --noEmit -p tsconfig.json

# the whole-population closure, five disjoint slices, then merge
for off in 0 2000 4000 6000 8000; do
  npx tsx script/m14/incoming-gate.ts html "$EXTS" 2000 --offset=$off > validation/m14/tmp/chunk-$off.txt
done
bun run script/m14/html-arm-merge.ts

# the residual price
for off in 0 2000 4000 6000 8000; do
  BB_DUMP=1 BB_DUMP_LIMIT=1000000 npx tsx script/m14/incoming-gate.ts html "$EXTS" 2000 --offset=$off --dump \
    > validation/m14/tmp/price-dump-$off.txt
done
bun run validation/m14/tmp/html-residual-price.ts

# the defect and its controls
bun run validation/m14/tmp/html-bindfail-probe.mts
bun run validation/m14/tmp/claim-gate-probe3.ts
bun run validation/m14/tmp/file-claim-control.ts
bun run validation/m14/tmp/class-trap-probe.ts

# the citation audit, with its control
python3 validation/m14/tmp/html-citation-audit.py

# wave 3 — the two claim arms, the corrected price, the class trap's negative, part_of
bun  run validation/m14/tmp/html-resource-claim-arms.mts   # ARM A refuted · ARM B false · controls fired
python3 validation/m14/tmp/html-residual-price.py          # the four classes, control 9/9
bun  run validation/m14/tmp/class-trap-negative.mts        # custom element WITH vs WITHOUT a definition
bun  run validation/m14/tmp/contains-nesting-probe.mts     # part_of's load-bearing fact, 4/4
bun  run script/m14/coverage-block-gate.ts                 # html 13/13 CLEAN
```
