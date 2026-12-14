# JAVASCRIPT — THE DECISIVE JOIN, AND WHY THE RE-EXPORT CHAIN IS NOT THE 1,093 CLASS

Round 8. Lock was HELD by `s2-scala-fresh` for the whole round; **no index was started, no `dist/` build
was run, and the store was not written.** All of this is read-only measurement against a settled store
(no WAL, untouched since 2026-12-13 19:55). I did not poll any store during a re-index.

**No `src/` change this round.** The measurement says the fix I was scheduled to write would move ~10
rows, so writing it would have produced motion without value. That is reported rather than papered
over with a plausible-looking commit.

---

## A. THE DECISIVE JOIN — JAVASCRIPT IS GO-LIKE, NOT C#-LIKE

Run on the whole GAP, exactly as the instrument computes it (symbol-scoped rows joined through the
source symbol plus file-level rows attributed by the path in their row id).

| measure | rows | share of GAP |
|---|---:|---:|
| **GAP total** | **19,558** | 100% |
| leaf PRESENT as a `brain_symbol.name` | **1,351** | **6.9%** |
| leaf ABSENT from the project | **18,207** | **93.1%** |
| `qualified_name` present | **0** | 0.0% |

**Adjacency answer: go-like.** C# was 50,436 present / 0 absent; go 0 of 8,682; swift 0 of 1,399. JS
is 93.1% absent. **A receiver-typing build would address ~1,351 rows — 6.9% — and should not be
justified on JavaScript's account.**

### By kind, with denominators

| kind | GAP | leaf present | pct |
|---|---:|---:|---:|
| uses | 11,521 | 0 | **0.0%** |
| calls | 4,405 | 0 | **0.0%** |
| imports | 2,832 | 1,093 | 38.6% |
| exports | 281 | 0 | 0.0% |
| contains | 259 | 258 | 99.6% |
| renders | 117 | 0 | 0.0% |
| instantiates | 88 | 0 | 0.0% |
| extends | 39 | 0 | 0.0% |
| references | 16 | 0 | 0.0% |

The largest kind whose leaves ARE present is **imports (1,093 of 2,832)** — which is why the re-export
chain looked like the right target. §C shows it is not.

`contains` is 99.6% present but only 259 rows. It is a genuine, small resolver miss on real
declarations — a separate and much cheaper defect than anything else here, recorded for a future round.

---

## B. WHY `uses`/`calls` ARE 0% — AND IT IS A GRAMMAR BOUNDARY, NOT A RESOLVER GAP

Absent rows by emission shape: **bareRead 10,780 · other 5,594 · importForm 1,135 · fieldAccess 698.**

The 10,780 bare reads name things like `Fiber`, `stateNode`, `memoizedState`, `gate`, `has`. The cause
is proven on disk, not inferred:

```
packages/react-reconciler/src/ReactInternalTypes.js   has_syntax_errors=1   symbols=0
   89:  export type Fiber = {
```

`Fiber` is declared in that file. The file is `@flow`, the parsing of it fails, **zero symbols are
extracted**, and therefore no name lookup can ever find the declaration.

**MEASURED: 931 rows — 4.8% of the GAP — name a leaf textually declared in one of the 247 unparsed
`@flow` files** (489 JS files index with zero symbols; 247 carry a `@flow` pragma).

This is the RULED item: `tree-sitter-flow@0.1.0-rc.5` on npm is the Flow *orchestration* language, the
correct grammar (`VladimirMakaev/tree-sitter-flow`) ships only `parser.c` with no `.wasm`, and the JS
grammar bump is a measured net −2 regression. **Boundary named, not breached.**

---

## C. THE RE-EXPORT CHAIN IS WORTH ~10 ROWS, NOT 1,093

I was scheduled to build re-export-chain surface recovery on the belief it would unlock ~1,093 rows.
I measured it before writing it, and it does not.

### C.1 Where the 2,832 GAP import rows actually fail

| failure point | rows |
|---|---:|
| no colon in target (not a symbol import) | 604 |
| specifier names no file in the project | 142 |
| specifier matches more than one file (ambiguous) | 483 |
| **resolves to a unique file, then the export gate blocks** | **1,603** |

### C.2 The 1,603 that reach a unique file — why the gate blocks them

| reason | rows |
|---|---:|
| **item is not in the target file at all** | **1,329** |
| item appears only in an unbound `exports` row of the target | 264 |
| item IS a declaration in the target file | 10 |

The 264 are the class my round-5 export-surface fix already recovers. The 10 are what a chain walk adds.

### C.3 The chain, measured end to end, including multi-hop

Following each row's own specifier through the store's own `brain_import`/`exports` rows — never a naming
convention — with up to 5 hops:

| measure | rows |
|---|---:|
| GAP import rows resolvable through the export gate, today | 8 |
| **…including the re-export chain (multi-hop)** | **18** |
| **of which CHAIN-ONLY** | **10** |

**The re-export chain is worth 10 rows.** Against 2,832. That is 0.35% of the import GAP and 0.05% of
the whole GAP. **Building it would not have been a fix; it would have been a commit.**

### C.4 Why — the same grammar boundary, one layer out

For the 1,329 rows whose item is absent from the target file:
- **691 name a symbol that IS declared elsewhere in the project** — the target re-exports it, and the
  re-export's intermediate file is `@flow` (`packages/react/src/ReactClient.js`: `symbols=1`,
  `imports=0`, `exports=53` — the import rows are never emitted, so the chain has no first hop to
  follow). **The chain breaks at the same 247-flow-file boundary.**
- **902 name a symbol declared nowhere in the project** — undeclared externality / names from files the
  parser could not read.

Measured directly: of the 2,002 unbound `exports` rows not declared in their own file, **1,047 (52.3%)
sit in files with ZERO import rows**, so no chain walk can start there.

---

## D. CONCLUSION — AND WHAT I DID NOT DO

1. **JavaScript is go-like (6.9% leaf-present). Do not build receiver typing for this lane.**
2. **The re-export chain is worth 10 rows.** I did not write it. A diff that moves 10 rows while
   carrying the complexity of a multi-hop, cycle-guarded, ambiguity-refusing chain walker is a bad
   trade, and the lead's own instruction was explicit: *"do not chase the 1,093 imports rows if the
   re-export chain turns out to need `@flow` parsing… report the boundary, do not breach it."*
3. **The boundary is Flow**, and it is now measured from three independent angles: 931 GAP rows name a
   leaf textually declared in a `@flow` file; 52.3% of the chain class is blocked at zero-import-row
   files; `ReactClient.js` extracts 1 symbol and 0 imports while containing 53 exports.

### What actually WOULD move this lane, in order of measured size

| class | rows | what it needs |
|---|---:|---|
| undeclared externality (`uses` bare reads on non-declarations) | ~10,780 | a declaration pass with proof — the go/java/csharp path, but see the leaf data: 93.1% name nothing, so most are genuinely external |
| `@flow` grammar | 931 + 691 + 902 | a WASM Flow grammar — **RULED, unavailable** |
| `contains` misses | 258 of 259 present | a small genuine resolver fix, cheap |
| re-export chain | 10 | **measured as not worth it** |

---

## E. FALSIFIER DISCIPLINE — THE TWO ERRORS I CAUGHT IN MYSELF THIS ROUND

Both are recorded because a join that reports the number you expect is the one to distrust.

1. **First join counted resolved rows** — 73,613 instead of 19,558. Caught by checking the total against
   the known GAP before reading any percentage.
2. **First shape census compared JSON booleans with `=== 1`** — JSON `true` is not `1`, so it reported
   `fieldAccess 0` and `bareRead 0` across 11,521 rows. Caught because a zero that clean is not
   credible. Corrected to `=== true || === 1`, after which 10,780 bare reads appeared.
3. **The "0 rows pass" result** was measured over only 295 rows because I had filtered to symbol-scoped
   rows with a metadata test; the full population is 2,832. Caught by printing the denominator beside
   the result.

`path_aliases` remains **ABSENT** from this store (0 rows; the only two `brain_project_meta` keys are
`last_cross_language_phase` and `last_embed_outcome`). A reader must not assume alias machinery was
available — the workspace route added in round 7 is a different mechanism (package name → directory),
and no tsconfig alias ever existed here to explain or excuse any of the above.
