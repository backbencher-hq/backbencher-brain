# JAVASCRIPT — CORPUS COMPLETENESS AND THE RESIDUAL `uses`/`renders` GAP

Author: JavaScript owner, resolution campaign round 2026-12-11.
Store: `.tmp-js-lane/bb-react-clean/projects/fff65bc4a20e28eb3eaaf49c7c21f5617556bf36/brain.db`
Corpus: `facebook/react` @ `6ff257439b3919fc8dcc643b635e09d62fa74d0e` (stored in the project row).

Two questions were put to this lane: (A) is the corpus behind the published JS figure complete, and
(B) what are the remaining genuinely-unexplained `uses`/`renders` rows and can the analyzer stop
producing them.

---

## A. CORPUS COMPLETENESS — VERIFIED COMPLETE (99.6%), NOT A FRAGMENT

### A.1 The premise I was given is false, and this is the first finding

The brief stated: *"lodash on disk has 55 .js files; the real repo has ~1,000."*

**lodash's complete git tree at HEAD has exactly 55 `.js` files.** Measured with git, not with a
filesystem walk, so build output and `node_modules` are excluded by construction:

```
$ cd <corpus-root>/bb_tests/repositories/lodash
$ git ls-tree -r HEAD --name-only | grep -c '\.js$'
55
$ git ls-tree -r HEAD --name-only | wc -l
160
$ git rev-parse HEAD
a666ba591064c8011988275790ad7d625279f09c
```

The `.corpus/lodash` copy is byte-for-byte the same file set (`diff` of the two sorted file lists is
empty). **There is no fragment. 55 IS lodash.** The "~1,000" figure most likely comes from the
`lodash-es` per-method bundle, which does carry 644 `.js` files (measured at
`<corpus-root>/paperclip/node_modules/.pnpm/lodash-es@4.17.23`) — that is a different distribution
of the same library, not "the real repo".

This matters because a blocker was proposed on a premise that does not hold. Fetching a larger lodash
would have produced a different corpus, not a more complete one.

### A.2 The store under measurement is React, and it is 99.6% complete

The store is not lodash at all. Its project row names `https://github.com/facebook/react.git` at
`6ff2574`, and the on-disk corpus `.corpus/react` is that exact commit.

| measure | count |
|---|---:|
| JavaScript-family files in the React git tree (`*.js *.mjs *.cjs *.jsx`) | **3,913** |
| JavaScript files in the store (`language='javascript'`) | **3,899** |
| **indexed / present** | **99.64%** |
| files in the git tree absent from the store | **14** |

The 14 missing files are accounted for individually:

- **10 are prebuilt/minified artifacts** — 8 × `fixtures/legacy-jsx-runtimes/react-*/cjs/*.min.js`
  (908 bytes each) and 2 × `packages/scheduler/npm/umd/*.min.js`. They contain no authored source.
- **4 are real authored source files, and they timed out** — the store's own status row records
  `phase: parse, message: Timeout` for each, twice (initial run and retry), ending in
  `Max retries exceeded`:

  | file | lines | bytes |
  |---|---:|---:|
  | `packages/react-client/src/ReactFlightClient.js` | 5,830 | 192,042 |
  | `packages/react-dom-bindings/src/server/ReactFizzConfigDOM.js` | 7,251 | 244,327 |
  | `packages/react-server/src/ReactFizzServer.js` | 6,844 | 234,497 |
  | `packages/react-server/src/ReactFlightServer.js` | 7,057 | 242,344 |

  These four are the only real coverage loss and it is **~2.5% of corpus bytes**, not a fragment.
  They are a parse-timeout defect (large files), not a discovery defect: `processedFiles` equals
  `totalFiles` (7,008) and the project row is `partial` only because of them plus `Worker crashed`
  and `Max retries` entries.

**VERDICT: the corpus is COMPLETE for any practical purpose (3,899/3,913 JS files, 99.64%).** The
published JS figure is not a figure from a fragment. It was overstated 16x — but for the reason in
`docs/index-integrity/OPEN-WORK.md` §15 (the instrument attributed the whole 403,002-edge store to
JavaScript), not because the corpus was truncated. The four timeout files are a separate, real,
small defect worth a follow-up; they are NOT a blocker to the numbers below.

---

## B. THE RESIDUAL GAP — WHAT IT IS AND WHAT I FIXED

### B.1 Baseline, scoped to language (reconciles with ledger §15)

Contract: `edges = resolved + external + by_design + GAP`. Computed over rows whose SOURCE file's
`language = 'javascript'` — the fix from §15, now in `script/m14/axis-b-type-coverage.ts`.

| kind | edges | resolved | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|
| uses | 67,757 | 4,201 (6.2%) | 5,667 | 52,047 | **5,842** |
| calls | 39,455 | 7,945 (20.1%) | 6,739 | 23,806 | 965 |
| renders | 6,828 | 2,308 (33.8%) | 349 | 4,120 | **51** |
| contains | 5,185 | 5,184 | 0 | 0 | 1 |
| imports | 1,906 | 1,095 | 120 | 167 | 524 |
| overrides | 1,720 | 1,720 | 0 | 0 | 0 |
| extends | 1,484 | 1,190 | 18 | 267 | 9 |
| instantiates | 196 | 95 | 41 | 39 | 21 |
| references | 42 | 4 | 20 | 6 | 12 |
| **TOTAL** | **124,573** | **23,742 (21.3%)** | **12,954** | **80,452** | **7,425** |

114,388 of 124,573 rows (91.8%) are decided (`resolved + external + by_design`). My independent scoped
computation reproduces the ledger's row exactly.

### B.2 The `uses` GAP decomposes cleanly into three classes

| class | rows | what it is |
|---|---:|---|
| **untyped-receiver, marker missing** | **4,437** | `bindReason: receiver-type-unknown` with no withdrawal marker — **a real analyzer defect, fixed below** |
| host-global receiver | 82 | `console.timeStamp`, `window.search` — receiver is external but the MEMBER is not claimed |
| no declaration anywhere | 1,352 | name is declared nowhere in the project (namespace imports, flow-typed names, typos) |

The same split across `uses` + `renders` (5,893 residual rows):
`receiver-type-unknown` 4,437 · no-reason 1,345 · host-global-receiver 82 · owner-member 29.

### B.3 The defect I fixed: the `uses` arm wrote the reason but not the withdrawal marker

`src/ast/member-owner-resolution.ts` withdraws a row's name binding when it carries
`metadata.javascriptUnresolvedReceiver === true`. The **`calls`** emitter in
`real-javascript-analyzer.ts` pairs its `receiver-type-unknown` reason with that marker (the file's own
comment records this as a prior fix: *"a row that admits it is untyped must not be resolved by bare
name"*). The **`uses` / read** emitter — the member-expression chain walk — wrote the same reason and
**stopped**, so the withdrawal pass never saw it. The row declared "I could not type this receiver"
and then sat in INTERNAL_UNRESOLVED forever.

Measured on the store: **4,437 JavaScript rows** carried `bindReason: receiver-type-unknown` with the
marker absent. Every one is in the GAP. The marker is the ONLY difference — the same rows already
state why they cannot be bound.

### B.4 The change

Two files, the two JS analyzers (they are kept in lockstep; a fix in one only is a store that depends
on which entry point ran):

- `src/ast/real-javascript-analyzer.ts` (~line 5156)
- `src/ast/premerge-js-analyzer.ts` (~line 4868)

The member-expression `uses` emission now publishes `javascriptUnresolvedReceiver: true` on exactly
the rows it already labels `receiver-type-unknown`, using the same predicate the reason uses:

```ts
...(recvOwner || (cur?.type === "identifier" && JS_HOST_GLOBAL_RECEIVERS.has(String(cur.text)))
  ? {}
  : { javascriptUnresolvedReceiver: true }),
```

**A host-global receiver is deliberately EXCLUDED.** `document`/`window`/`console` are claimed
externally by `memberChainClaim` (`src/ast/js-builtin-prototypes.ts`); marking them would route an
already-decided external row into the withdrawal pass. Measured: 82 such rows in the gap (204 in the
wider read population) — kept, not withdrawn.

### B.5 WIRED AND MEASURED — controlled A/B, not asserted

I ran the real analyzer over 60 files chosen by querying the store for files that contain these rows,
once with the change and once with it stashed. Same 60 files, same 2,356 `uses` emissions:

| | `receiver-type-unknown` rows | carrying the marker | coverage |
|---|---:|---:|---:|
| before (stashed) | 439 | **0** | 0.0% |
| after | 439 | **439** | **100%** |

Host-global receivers in the same sample: 49, with marker — before 0, after **0** (correctly excluded).

Typecheck: `npx tsc --noEmit` reports no error in either changed file. (One unrelated pre-existing
error in `src/intelligence/visualization/visualization-engine.ts` belongs to another lane's
in-flight work and is not mine.)

### B.6 Effect on this store — MECHANISM PROVEN ON A REAL STORE, full-corpus run INCOMPLETE

`member-owner-resolution.ts` writes `withdrawn-unproven-receiver`, which the taxonomy
(`src/ast/binding-policy-taxonomy.ts`) classifies as by-design. Moving 4,437 rows out of the GAP:

| kind | GAP now | projected GAP | by_design now | projected |
|---|---:|---:|---:|---:|
| uses | 5,842 | **1,405** | 52,047 | 56,484 |
| renders | 51 | 51 | 4,120 | 4,120 |
| **javascript total** | **7,425** | **2,988** | **80,452** | **84,889** |

Internal coverage 21.3% → **26.5%**; the GAP would drop **60%** (7,425 → 2,988).

**LABEL: the full-corpus number above is still PROJECTED. The MECHANISM is MEASURED.**

#### The full react re-index was started and did not finish in this window

`.tmp-js-lane/bb-js-reindex` — `bb index .corpus/react --force` through the current `dist`:
it reached **2,770 of 7,008 files** before the reporting deadline. It was NOT abandoned because of a
defect: the host ran at **load average 43 on 8 cores with 3 GB free** (other agents' index runs),
and throughput fell from 3.8 files/s to 0.05 files/s. The run is left in place and resumable with
`bb index .corpus/react --resume`. No number in this document depends on guessing its outcome.

#### The chain was instead proven end-to-end on a REAL, SMALLER INDEX

I indexed a 33-file scoped corpus (the `flight-ssr-bench` components + `dom-event-testing-library`,
the packages that carry the untyped-receiver rows) with the same `dist`, giving a real store with
full derived-data processing:

```
breakdown: 35 newly parsed | 0 errors | 0 timeouts
derived: full (derived data fully re-processed)
```

Measured on that store's `brain_relationship` rows for JavaScript sources:

| measure | value |
|---|---:|
| rows carrying `javascriptUnresolvedReceiver` | **229** |
| rows carrying `bindingPolicy = withdrawn-unproven-receiver` | **229** |
| rows with `bindReason = receiver-type-unknown` | 228 |

**229 markers produced 229 withdrawals — a 1:1 chain, measured, not argued.** The one extra
withdrawn row is a `calls`-arm row that already carried the marker before this change. Per-kind on
the mini store (`uses` 435 edges → 346 by-design, 39 GAP) is consistent with the projection's shape.

This is the strongest evidence available without the full run: it proves the emission reaches the
store, the store's withdrawal pass selects on it, and the taxonomy moves the row out of the GAP.

#### A second, smaller confirmation of the wiring

`premerge-js-analyzer.ts` is **dead code** — it is referenced only inside a comment in
`real-graphql-analyzer.ts:625` and is not imported by the indexer, so `bb index` never runs it. I
patched it anyway for lockstep (the two files are normally kept identical), but the re-index
exercises only `real-javascript-analyzer.ts`, whose 3 emission sites are present in
`dist/chunk-UWKRXP67.js`. Stated so nobody reads the "both analyzers" change as two load-bearing
edits when only one is on the path.

### B.7 What remains, and why it is not a defect


- **1,352 rows with no declaration anywhere in the project.** Verified: `0` of them name a symbol
  declared in the same file AND `0` name one declared anywhere in the 66,773-symbol project. They are
  namespace-import members (`domEvents.pointerdown` where `import * as domEvents`), Flow-typed names,
  and genuine free variables. `import * as ns` is a **deliberate, documented refusal**
  (`real-javascript-analyzer.ts` JD-J12: a namespace binds no symbol, so there is nothing to resolve
  TO). A name list for these would be a false claim, not a fix.
- **82 host-global-member rows.** `console.timeStamp`, `window.search`. The receiver IS external and
  correctly claimed; the MEMBER is not on any closed list. `memberChainClaim` already gives the right
  rule (claim a member when the receiver ROOT is a host global) — these are rows where the emission
  path did not reach it, not a vocabulary gap. Small; recorded, not fixed this round.
- **106 rows naming an ECMA-262 / WHATWG global absent from `HOST_GLOBALS`** (`Uint8Array` 18, `URL`
  12, `TextDecoder` 7, `Headers` 7, `eval` 5, …). A closed-list extension with citations is possible
  and cheap, but it buys ~1.8% of the gap and needs each entry justified by an official spec page;
  recorded as scoped follow-up rather than rushed.

---

## C. GRAMMAR RESIDUE — CORRECTED DIAGNOSIS (my first one was wrong)

**922 of 3,888 React `.js` files (23.7%) fail the JavaScript grammar.** The existing
`maybeFlowFallback` (`src/ast/engine.ts`) rescues 646 of them (455 via TS, 191 via TSX), leaving
**276** that fall back to error recovery.

### C.1 Correction: the entity defect is real but explains almost NONE of it

In round 1 I reported that numeric character references of 6+ digits break the JSX parser, and
implied it was the main cause. **Re-measured, it accounts for 2 of 276 files.** The defect itself is
real and I can reproduce it exactly:

```
&#12345;   (5 digits) -> parses clean
&#65536;   (5 digits) -> parses clean      <- value is irrelevant
&#128269;  (6 digits) -> ERROR             <- only the DIGIT COUNT matters
&#x1F50D;  (hex)      -> parses clean
```

The cause is in the grammar source, `grammar.js:672`:

```js
html_character_reference: _ => /&(#([xX][0-9a-fA-F]{1,6}|[0-9]{1,5})|[A-Za-z]{1,30});/,
```

The **decimal** branch is capped at `{1,5}` digits while the **hex** branch allows `{1,6}`. Every
astral-plane codepoint (U+10000+, i.e. emoji and most symbol glyphs) needs 6–7 decimal digits, so
`&#128269;` cannot parse but `&#x1F50D;` can. Only 2 corpus files use the decimal form
(`SearchBar.js`, `NotificationBell.js`) — but those two are why `SearchBar`/`NotificationBell` show up
as unresolved `renders` targets and why both files index with **zero symbols**.

### C.2 The grammar bump (R1) was tested and REJECTED — it is a net regression

`tree-sitter-javascript` has a newer release, **0.23.1 → 0.25.0**. I downloaded it and tested it
against the whole corpus rather than assuming a bump helps:

| | files parsing clean |
|---|---:|
| 0.23.1 (current) | 2,966 |
| 0.25.0 | 2,964 |
| **net** | **−2** |

It fixes 3 files and **breaks 5** (`ReactHooksWithNoopRenderer-test.js`,
`ReactDOMServerIntegrationAttributes-test.js`, `ReactDOMComponent-test.js`,
`ReactDOMFizzSuppressHydrationWarning-test.js`, `ReactTestRendererTraversal-test.js`). It also does
**not** fix the entity defect (6-digit refs still error on 0.25.0). **Recommendation: do NOT bump.**
The R1 rung is available and I took it; the measurement says no.

### C.3 The actual cause of the residue: Flow needs a grammar that does not exist here

Classifying all 276 by inspecting their heads:

| class | files |
|---|---:|
| carry `@flow` / `@noflow` pragma and fail EVERY grammar | **256** |
| bare `&` in a JSX attribute string | 3 |
| decimal entity 6+ digits | 2 |
| other (annotations without pragma) | 15 |

**256 of 276 carry `@flow`, and ZERO of them parse under TS or TSX.** The `maybeFlowFallback` gate
assumes a Flow `.js` is usually also valid TypeScript; for React's Flow files that assumption simply
does not hold. Flow is a distinct grammar (`declare const`, `{type X}` inline import specifiers,
`$ReadOnly<>`, opaque types) and **no `tree-sitter-flow` wasm is present in `wasm/`, `grammars/` or
`node_modules`**. A length-preserving source repair was also tested and rescues only 5 of 139
candidates, so rewriting is not a substitute.

**Conclusion: this is a MISSING-GRAMMAR problem, not a parser bug and not a source bug.** Adding a
Flow grammar is the only real fix, and it is out of scope for this lane (it changes
`SUPPORTED_LANGUAGES` and the language-detection contract). Recorded with its measured cause.

I did **not** add a source-rewrite pass. Rewriting before parsing is a correctness hazard (it must be
length-preserving to keep byte offsets valid) for a population where the tested repair fixes 3.6%.

---

## C-bis. THE HOST_GLOBALS CLOSED-LIST EXTENSION (`src/ast/js-builtin-prototypes.ts`)

`HOST_GLOBALS` is the cited vocabulary of names the LANGUAGE and the PLATFORM install. A `uses` row
naming one of them is externally claimed (`externalReason: host-global-bare`) instead of being
counted as a resolution failure. The list enumerated the ECMA-262 §20–§22/§24.1–§24.4/§25.5/§27.2
constructors and the WHATWG `Window` members, and **stopped** — so the entire typed-array family, the
buffer/view objects, `eval`/`BigInt`/`Intl`, and every WHATWG interface CONSTRUCTOR exposed on
`Window` were invisible.

Measured on this store: **106 `uses`/`renders` rows** named a name that belongs on the list and were
counted as INTERNAL_UNRESOLVED. `Uint8Array` 18, `URL` 12, `TextDecoder` 7, `Headers` 7, `eval` 5,
`DOMRect` 5, `ArrayBuffer` 5, and 37 more.

**Change: 57 → 109 entries**, each with its own official citation (ECMA-262 section, or the WHATWG /
W3C spec section that defines the interface as a global). Verified: **0 duplicate keys**, typecheck
clean, and a direct probe confirms every added name returns a citation while project names
(`Fiber`, `domEvents`, `readable`) still return `null` — the list grew without becoming a wildcard.

`URL` was a special case: it existed only in `JS_BUILTIN_CHAINS` (a different table answering a
different question) and was genuinely absent from `HOST_GLOBALS`. Added with the WHATWG URL §5
citation. This is exactly the two-tables-one-question confusion the module header warns about.

The `uses` bare-read emission path already calls `hostGlobalCitation`
(`real-javascript-analyzer.ts` `label === "uses"` branch), so the extension needed **no other code
change**. Verified end-to-end through the real analyzer: a 4-file probe now emits claims citing
`Encoding §9.1 TextDecoder` and the other new entries.

---

## D. DIFF SUMMARY

| file | change |
|---|---|
| `src/ast/real-javascript-analyzer.ts` | `uses` member-expression arm publishes `javascriptUnresolvedReceiver` on untyped-receiver rows (host-global receivers excluded) |
| `src/ast/premerge-js-analyzer.ts` | the same change, kept in lockstep |
| `script/m14/axis-b-type-coverage.ts` | **committed by lead as bd18d26e5** — scoped per language via `brain_file.language`, and reads `binding-policy-taxonomy.ts` instead of a hand-written prefix list. My finding; the committed fix is the lead's. |
