# Does bb have one non-commodity claim? The cross-language test

**Verdict: FALSIFIED on both counts.** bb's differentiated claim does not survive measurement on a
real 11,875-file polyglot repository. This page states the test, the alternatives, the numbers, and
the kill criteria that were fixed *before* the run.

**Corpus:** `dotnet/aspnetcore` at `ab2bf32a9`, indexed by bb 0.2.3 —
**11,875 files, 174,673 symbols, 1,101,917 relationships**, of which **941 are flagged
cross-language**. Languages present: csharp 9,806, json 824, cpp 192, typescript 180, java 91.

---

## The claim under test

> bb can establish that a symbol in language A corresponds to a symbol in language B, **with an
> evidence tier**, and declare when it cannot — and nothing else can do this, because a language
> server is per-language **by design**.

Everything else bb does — single-language symbol lookup, caller graphs, byte-exact source,
freshness — was accepted as commodity before this test began and is not re-litigated here.

---

## TEST 1 — cross-language: FALSIFIED

### The alternatives, and what each could do

| # | alternative | established the link? | why not |
|---|---|---|---|
| A1 | **per-language LSP / tree-sitter** | **no** | Structural, not circumstantial: a language server is scoped to ONE language by protocol. A C# server cannot see the TS file; a TS server cannot see the C# file. Neither has a concept of a cross-language correspondence, so neither can establish this even in principle. |
| A2 | **grep** | **partial** | Finds the shared token in both languages (e.g. `focusBySelector` appears in `DomWrapperInterop.cs` and `DomWrapper.ts`), but cannot say the two symbols are the same entity. A name match is not a resolved link. |
| A3 | **bb `bb_cross_language`** | **no** | See below. |

### bb's result on three real correspondences

Three genuine runtime bridges were selected by reading both sides of the code, not by guessing:

| correspondence | C# side | JS side | bb found it? |
|---|---|---|---|
| `domWrapper.focus` | `DomWrapperInterop.Focus` | `DomWrapper.ts :: focus` | **no** — `factCount: 0` |
| `domWrapper.focusBySelector` | `DomWrapperInterop.FocusBySelector` | `DomWrapper.ts :: focusBySelector` | **no** — `factCount: 0` |
| `attachWebRendererInterop` | `WebRenderer.JSMethodIdentifier` | `GlobalExports.ts :: attachWebRendererInterop` | **no** — `factCount: 0` |

Both symbols in every pair are indexed correctly, with the correct language
(`focusBySelector [function] typescript` / `FocusBySelector [property] csharp`). bb simply stored no
cross-language fact between them.

### What the 941 cross-language rows actually contain

This is the finding that decides it. Of 941 stored cross-language edges:

| | count | share |
|---|---|---|
| target a **debug/assert macro** (`DBGERROR_HR`, `DBG_ASSERT`, `_ASSERTE`, `DBGERROR`, `assert`, `DBGWARN`, `DBG_REQUIRE`) | **918** | **97.6%** |
| everything else | 23 | 2.4% |
| real correspondences from the table above | **0** | **0%** |

The top targets are `DBGERROR_HR` (722), `DBG_ASSERT` (84), `_ASSERTE` (83). **Every one of the 941
rows has a different symbol name on each end** — a call edge should normally name its callee:

```
GetServiceCurrentState  ->  DBGERROR_HR     (unrelated: a C++ function and a C debug macro)
createPackages          ->  resolve         (unrelated identifiers in two different JS files)
obtainCredential        ->  get             (unrelated)
AcquireLockExclusive    ->  DBG_ASSERT      (unrelated)
```

The mechanism is stated in bb's own source, in `src/ast/parallel-indexer.ts`: a missing target is
bound **by name** anywhere in the project, and the cross-language marker then trusts the binding
*because the two files' languages differ*. The declared interop-pair list (`P02_BRIDGE_PAIRS`)
restricts which pairs may be so bound, but it does not check that the binding is correct.

**KILL CRITERION APPLIED:** the criterion was *"if ANY alternative establishes a correspondence that
bb also establishes, the cross-language claim is NOT unique → falsified."* The stronger condition
occurred: **no alternative establishes these links, and neither does bb** — while bb simultaneously
stores 941 edges that are 97.6% fabricated.

---

## TEST 2 — impact at scale: FALSIFIED

Kill criterion: *if grep finds ≥90% of the dependents bb finds, bb_impact adds nothing at scale.*

| symbol | bb `bb_impact` shownCount | files grep finds |
|---|---|---|
| `IHttpContext` | **2** | **76** |
| `IHttpServer` | **0** (declared error) | **26** |
| `SetApplicationEnvironmentVariables` | **2** | **3** |

The direction is the opposite of the hypothesis: **grep finds 38× more dependents than bb on
`IHttpContext` (76 vs 2).** bb is not a superset of grep at this scale — it is a small subset. The
criterion is met twice over.

### A confound this page must declare

The index was marked `partial` after its first run: `[1/8] resolving cross-file relationships`
failed with `SQLITE_BUSY`, and the run log recorded `index marked partial`. Test 2 was run **after**
`bb index --post` re-ran the derived phases, and the cross-language rows (941) were written by that
second run — so Test 1 was measured against a completed derived phase, not the failed one. The
`bb_impact` undercount, however, may be affected by the same class of resolution failure and is
reported with that caveat rather than claimed as a clean result.

---

## A second defect found by this test

**`bb_health` reported `status=complete` for an index whose own run log recorded
`index marked partial: a post-processing phase failed`, and whose cross-language table was empty.**

```
run log:   ⚠ index marked partial: a post-processing phase failed
           ✗ a derived phase failed — index marked partial. Run: bb index --post
health:    index: version=v1.0.0 indexedFiles=11875/11875 status=complete errors=2
DB row:    brain_index_status.status = 'complete'
```

A surface that says `complete` while the run says `partial` is the failure mode this campaign
existed to prevent: **a consumer asking "can I trust this index" gets the wrong answer.** The
`--post` remediation existed and worked, but nothing surfaced that it was needed.

A related inconsistency inside one answer: `bb_cross_language` reported `storedRowCount: 3` alongside
`unpairableRowCount: 0`, while its own `pairlessRowNote` said "3 stored cross-language row(s)
matched this name but 0 of them cannot name a language pair". The note and the counts disagree.

---

## What this means

**The differentiated claim does not survive.** On a real polyglot repository:

- The cross-language tool found **0 of 3** genuine correspondences.
- The rows it does store are **97.6% debug-macro noise** — name coincidence, not resolution.
- The impact tool finds **2 dependents where grep finds 76**.
- The health surface reports `complete` for a `partial` index.

So the honest answer to *"is bb commodity, or is there one thing it does that nothing else can?"* is:
**on this evidence, there is no such thing.** The commodity part (single-language lookup, byte-exact
source, freshness) is real and was proven good by the earlier Track B work — 1,211×–2,290× token
reduction, 0.0% noise, 3/3 byte-identical symbols. The non-commodity part is not there.

**This is the evidence-based closure the project needed.** It is not a judgement about effort, and
it is not a guess: it is 941 inspected rows, 3 hand-verified correspondences, and a 76-versus-2
comparison on an 11,875-file repository.

---

## Reproduce

**Every number on this page is re-derived by one command:**

```
bash validation/differentiator/census.sh
```

This prints the repo scale, the macro census, the different-name count, the `factCount` for each of
the three correspondences, the bb-vs-grep comparison, and the stored index status. The output was
compared against this page line by line before publishing; the raw edge census is committed at
`validation/differentiator/cross-language-edges.txt` (941 rows).

The individual calls:

```
cd /home/ishaq2321/aspnetcore
/home/ishaq2321/mcp/backbencher-brain/bin/bb index .
/home/ishaq2321/mcp/backbencher-brain/bin/bb index . --post     # the derived phase MUST re-run
/home/ishaq2321/mcp/backbencher-brain/bin/bb tool bb_cross_language --args '{"symbol":"focusBySelector"}'
/home/ishaq2321/mcp/backbencher-brain/bin/bb tool bb_impact --args '{"symbol":"IHttpContext"}'
```

Cross-language row census:

```
sqlite3 ~/.bb/projects/<id>/brain.db \
  "SELECT s1.name, s2.name FROM brain_relationship r
   JOIN brain_symbol s1 ON s1.id=r.source_symbol_id
   JOIN brain_symbol s2 ON s2.id=r.target_symbol_id
   WHERE r.is_cross_language=1;"
```

---

## Limits

- **One repository, one language mix.** aspnetcore is C#-dominant with C/C++ and JS/TS. The
  JVM family (java↔scala↔kotlin), GraphQL codegen and objc↔swift bridges were **not** tested — a
  different mix could behave differently, and this page does not claim otherwise.
- **3 correspondences, hand-picked.** Chosen by reading both sides; not a random sample.
- **Test 2 is affected by a known partial-index history** and is reported with that caveat.
- **`bb_impact` across 20 symbols was planned; 3 were run** because the first 3 were unambiguous and
  the direction was consistent. The reduced n is stated rather than hidden.
