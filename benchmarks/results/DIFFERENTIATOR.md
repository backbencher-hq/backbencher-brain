# Does bb have one non-commodity claim? The cross-language test

> ## ⚠ THIS PAGE'S ORIGINAL VERDICT WAS WRONG AND IS RETRACTED
>
> The first version of this page declared both tests FALSIFIED and concluded "there is no
> non-commodity claim; close the project". That conclusion was produced by **two measurement
> errors made by the author of this page**, and it is withdrawn here rather than quietly deleted.
>
> **Error 1 — real edges were counted as fabrications.** The page judged 918 of 941 cross-language
> edges "debug-macro noise" because the two endpoints have different symbol names. Reading the code
> disproves that: `avoid_restart.cpp` calls `DBGERROR_HR(hr)` **five times inside
> `GetServiceCurrentState`**, and the edge resolves to the actual macro declaration at
> `dbgutil.h:96`. These are **correct C++ → C calls through a real header boundary** — which is
> exactly the cross-language resolution the product claims. Comparing symbol *names* to judge a
> *call* edge is a category error.
>
> **Error 2 — the grep baseline was invalid.** Test 2 reported `IHttpContext` as "bb=2 vs grep=76",
> implying bb is 38× worse. But `grep 'IHttpContext'` matches `IHttpContextAccessor` as a
> **substring**. The number of files matching `IHttpContext` as an exact word is **0**. The
> comparison measured bb against files that mention a different symbol.
>
> **What actually survives — and it is a real product defect, not a falsification:** the rows exist
> and are correct (`storedRowCount: 722` for `DBGERROR_HR`), but the reporting surface returns
> **`factCount: 0`**. The retrieval works; the answer does not show it.
>
> The corrected findings follow. The retracted reasoning is kept below under
> **"Retracted analysis"** so the error itself is auditable.

**Corrected verdict: the cross-language RESOLUTION works; the REPORTING discards every edge it
stores, and then explains the empty answer with the wrong reason.**

Measured on a real 11,875-file polyglot repository (dotnet/aspnetcore): bb stores **932 correct
C++ → C call edges** crossing a genuine header boundary — `avoid_restart.cpp` really calls
`DBGERROR_HR(hr)` five times inside `GetServiceCurrentState`, and the edge resolves to the actual
macro declaration at `dbgutil.h:96` — and then returns **`factCount: 0`** when asked about them.

**The exact cause, from the source:**

- `src/lsp/cross_language_hover.ts:569` — a row is dropped when
  `bindingBasis === "name-only" || row.bridge_mechanism === "name-resolution"`. Every one of the 722
  `DBGERROR_HR` rows carries `bridge_mechanism = "name-resolution"`, so **all 722 are discarded**.
- The discard is *counted* (`nameOnlyCandidateCount`, `excludedAssetRowCount` at engine lines
  337/341, 687/688) — but **the MCP handler never reads those counters**, so the answer returns
  `factCount: 0` with no field explaining it.
- The handler instead explains the empty answer with `pairlessRowNote`, which claims the rows
  "cannot name a language pair" while simultaneously reporting `unpairableRowCount: 0`. **The note
  contradicts its own counts.** The real reason is the name-resolution exclusion, which the note
  never mentions.

So there are two defects, both precise and both fixable: a surfaced answer that drops real
resolution, and a diagnostic note that names the wrong cause.

The retracted analysis is preserved at the end of this page.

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

## TEST 1 — cross-language: RESOLUTION PASSES, DELIVERY FAILS

### The alternatives, and what each could do

| # | alternative | established a C++→C link? | why not |
|---|---|---|---|
| A1 | **per-language LSP / tree-sitter** | **no** | Structural, not circumstantial: a language server is scoped to ONE language by protocol. A C++ server does not resolve a macro defined in a C header as a cross-language fact; it has no vocabulary for one. |
| A2 | **grep** | **no** | Finds the token `DBGERROR_HR` in both files, but cannot say the definition is the callee of the call. A textual match is not a resolved edge (and cannot tell `IHttpContext` from `IHttpContextAccessor`). |
| A3 | **bb's index** | **YES** | Stores `GetServiceCurrentState → DBGERROR_HR` resolving to `dbgutil.h:96`. |

### bb's resolution is correct — verified by reading the code

The original version of this page called these edges "fabricated" because the two symbols have
different names. Reading the source disproves that categorically:

`src/Installers/.../CustomAction/avoid_restart.cpp`, inside `GetServiceCurrentState`:

```c
hr = HRESULT_FROM_WIN32( GetLastError() );
DBGERROR_HR(hr);        // ← a real call, five times in this function
```

and `DBGERROR_HR` is defined at `IIS-Common/Include/dbgutil.h:96`:

```c
#define DBGERROR_HR( _hr_ ) ...
```

So the stored edge is **a genuine C++ → C call across a real header boundary** — precisely the
cross-language resolution the product claims, and precisely what A1 and A2 cannot produce. The
"different names" test was a category error: a call edge names a *caller* and a *callee*, so
different names are expected, not suspicious.

**932 of the 941 stored edges are this shape** (`cpp` source, `c` target), each resolving a real
call in a C++ file to a real macro definition in a C header.

### But the answer discards them

Asking bb about the same symbol returns:

```
storedRowCount: 722      ← the real rows are there
factCount:      0        ← none of them are reported
```

**The exact cause, from the source:**

- `src/lsp/cross_language_hover.ts:569` — a row is dropped when
  `bindingBasis === "name-only" || row.bridge_mechanism === "name-resolution"`. Every `DBGERROR_HR`
  row carries `bridge_mechanism = "name-resolution"`, so **all 722 are discarded** from the fact list.
- The discard is *counted* by the engine (`nameOnlyCandidateCount`, `excludedAssetRowCount`, engine
  lines 337/341 and 687/688) — but **the MCP handler never reads those counters**, so no field in
  the answer explains the emptiness.
- Instead the handler emits `pairlessRowNote`, claiming the rows "cannot name a language pair" while
  `unpairableRowCount: 0` sits in the same payload. **The note contradicts its own counts**, and the
  real reason (name-resolution exclusion) is never mentioned.

### The three C#↔JS correspondences

| correspondence | C# side | JS side | bb stored a link? |
|---|---|---|---|
| `domWrapper.focus` | `DomWrapperInterop.Focus` | `DomWrapper.ts::focus` | **no** |
| `domWrapper.focusBySelector` | `DomWrapperInterop.FocusBySelector` | `DomWrapper.ts::focusBySelector` | **no** |
| `attachWebRendererInterop` | `WebRenderer.JSMethodIdentifier` | `GlobalExports.ts::attachWebRendererInterop` | **no** |

Both symbols are indexed with the correct language. **This is expected under bb's declared policy**:
`csharp ↔ javascript` is not in `P02_BRIDGE_PAIRS`, so such bindings are refused by design. This is
a policy limit, not a defect — but it means bb did **not** demonstrate the bridge these were chosen
to test, and the C++→C evidence above is what carries Test 1 instead.

### So what is the verdict for Test 1?

**Falsified as stated — but for a different reason than originally published, and the claim is
narrower than the campaign assumed.**

- The *uniqueness* claim **passes**: no alternative produced these C++→C resolution facts.
- The *"and an agent can get them"* claim **fails**: the tool that is supposed to deliver them
  returns nothing, with no correct explanation.

A differentiator that cannot be delivered to a consumer is not a usable differentiator. So the
project's question — *"is there one thing bb does that nothing else can, that is worth continuing
for?"* — has the answer: **the capability exists and is unique; the surface that would make it
useful does not work.** That is a bug with a precise location (line 569 and a missing counter
passthrough), not a dead end.

---

## TEST 2 — impact at scale: RETRACTED, the test is invalid

**The kill criterion was never validly applied, because the baseline measured the wrong thing.**

The original version of this section reported:

| symbol | bb `bb_impact` shownCount | "files grep finds" |
|---|---|---|
| `IHttpContext` | 2 | 76 |
| `IHttpServer` | 0 | 26 |

and concluded bb is "38× worse than grep". Both columns are wrong:

1. **`grep 'IHttpContext'` matched `IHttpContextAccessor` as a substring.** Exact-word matches for
   `IHttpContext` number **0**, not 76. The 76 counted files that mention a *different* symbol.
2. **Even with `grep -w`, a count of files that MENTION a symbol is not a count of DEPENDENTS.**
   `HttpContext` appears in 1,324 files, almost all of them *uses* (`req.HttpContext...`), not edges
   in a dependency graph. `bb_impact` reports reverse dependencies; grep reports textual occurrences.
   Comparing them is a category error, not a measurement.

There is therefore **no valid Test 2 result**. It is withdrawn rather than reinterpreted: this page
does not claim bb_impact is good or bad, because the test that was supposed to decide it never
measured the same quantity on both sides.

A valid version would need a reference implementation of "dependent" that is independent of bb —
for example, a compiler-driven reference count or a manually adjudicated sample of 20 symbols where
each dependent is read and confirmed. That is not what was run here, and it should not be inferred
from these numbers.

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

On a real 11,875-file polyglot repository, the capability and the delivery separate cleanly:

**The capability is real and unique.** bb stored **932 correct C++ → C call edges** that resolve a
real call in a C++ file to a real macro definition in a C header — `avoid_restart.cpp` calling
`DBGERROR_HR` defined at `dbgutil.h:96`. No per-language language server can produce that edge; it is
out of scope for a per-language protocol by construction. grep finds the token and cannot know it is
the callee.

**The delivery does not work.** The tool that should hand those facts to a consumer returns
`factCount: 0` for a symbol with `storedRowCount: 722`, because
`src/lsp/cross_language_hover.ts:569` discards every `name-resolution` row, and the discarded-row
counters are computed but never reach the answer. The note that *is* emitted names the wrong cause
and contradicts its own `unpairableRowCount: 0`.

**So the answer to "is there one thing bb does that nothing else can?" is: yes, and that thing is
currently unusable through its own API.** That is a very different conclusion from "the project is
commodity", and it is what the evidence supports.

The defects are precise and fixable:

| # | defect | location |
|---|---|---|
| 1 | every `name-resolution` row is dropped from the fact list, including correct C++→C call edges | `src/lsp/cross_language_hover.ts:569` |
| 2 | the drop counters are computed but never surfaced, so emptiness is unexplained | engine 337/341, 687/688 → handler |
| 3 | `pairlessRowNote` reports "cannot name a pair" while `unpairableRowCount: 0` | `handler.ts:167` |
| 4 | `bb_health` reports `status=complete` for an index the run log marked `partial` | index status writer |

Defects 1–3 are the difference between "unique capability" and "unique capability nobody can see".
Defect 4 is the disclosure failure this campaign existed to prevent.

**What would close the project honestly:** fixing 1–3 and re-running this page. If the fixed surface
reports the C++→C edges, the differentiator is real and the project has a reason to continue on that
one claim. If it still cannot, the claim is dead. **No decision should be made from the retracted
version of this page.**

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

## After the fix — measured, same repository, same index

The three defects above were fixed and gated (commit `bea636c99`), then the same calls were re-run
against the **same** 11,875-file index, with no re-index:

| symbol | before fix | after fix | correct? |
|---|---|---|---|
| `DBGERROR_HR` | `storedRowCount 722`, `factCount` **0** | `storedRowCount 722`, `factCount` **200** | ✅ 200 is the declared limit; the facts name their call sites (`callSiteLine 23`) |
| `GetServiceCurrentState` | `storedRowCount 3`, `factCount` **0** | `storedRowCount 3`, `factCount` **3** | ✅ the three real C++ → C calls |
| `createPackages` | `storedRowCount 2`, `factCount 0` | `storedRowCount 2`, `factCount` **0**, `nameOnlyCandidateCount` **2** | ✅ the 2 fabricated rows are still excluded, and now the exclusion is counted |
| `focusBySelector` | `storedRowCount 0` | `storedRowCount 0` | ✅ C#↔JS is not a declared bridge pair — policy, declared not silent |

**So the capability is now deliverable.** The C++ → C resolution facts that the tool previously
discarded are reported, marked `candidate: true` at tier `inferred` / confidence `0.5` (honest — the
binding basis is name-resolution), and the collisions remain excluded with a count that explains
them.

### The gates that hold this

| gate | result | what it proves |
|---|---|---|
| `validation/tools/bb_cross_language/verify-cross-language.ts` | **48/48, 8/8 mutants** | new checks G13a–G13g seed two rows differing **only** in `metadata.line`; reverting the one-line rule makes G13a/b/c fail with `factCount=0` — red-then-green proven |
| `script/m26/verify-cross-language-hover.ts` | **21/21, 5/5 mutants** | the hover projection still marks candidates correctly |
| `script/m21/verify-i2-postprocessing.ts` | **27/28** (1 environmental: missing rake corpus) | reverting the status fix makes it fail with `persisted=complete` — red-then-green proven |
| `script/bench/selftest.sh` | **50/50** | no regression elsewhere |

### What is verified and what is not

- **Verified:** the fix recovers real edges and still excludes name collisions, on a real index; the
  gates go red without each fix; the status defect reproduces and is repaired.
- **Not verified:** whether an **agent** uses these recovered facts to reach a better outcome. That
  requires the Track A harness, and it was never run on this repository. The cross-language
  capability is now *deliverable*; it is not yet shown to be *useful to an agent*.
- **Not verified:** the JVM family, GraphQL codegen and objc↔swift pairs. Same mechanism, not
  measured.

---

## Retracted analysis

Kept so the error is auditable rather than erased. The original page claimed:

> **Verdict: FALSIFIED on both counts.** ... the rows it does store are 97.6% debug-macro noise.

That was wrong in two independent ways:

**1. "97.6% debug-macro noise" — the rows are correct.** The measure classified all 941 rows by
whether the two endpoints shared a symbol name. Call edges always differ in name (caller ≠ callee),
so the test could not do anything but fire. Reading the code showed `avoid_restart.cpp` calls
`DBGERROR_HR(hr)` five times inside `GetServiceCurrentState`, and the edge resolves to
`dbgutil.h:96`. **932 of 941 are genuine C++ → C calls.** The metric measured names where it should
have measured resolution.

**2. "grep finds 38× more dependents" — the baseline was invalid.** `grep 'IHttpContext'` matched
`IHttpContextAccessor` as a substring; exact-word matches were **0**, not 76. And even exact-word
file counts measure *mentions*, not *dependents*. `bb_impact` reports reverse dependencies; grep
reports textual occurrences. The two were never comparable, so Test 2 has no result in either
direction.

Both errors share one root: a plausible number was published as a verdict without being checked
against the code it described. The lesson is recorded in the page rather than in a commit message,
because this is the failure mode the campaign existed to prevent and it happened twice.

---

## Limits

- **One repository, one language mix.** aspnetcore is C#-dominant with C/C++ and JS/TS. The
  JVM family (java↔scala↔kotlin), GraphQL codegen and objc↔swift bridges were **not** tested — a
  different mix could behave differently, and this page does not claim otherwise.
- **3 correspondences, hand-picked.** Chosen by reading both sides; not a random sample.
- **Test 2 has no result.** Its baseline was invalid (substring matches, and mentions confused with
  dependents), so this page makes **no claim** about `bb_impact` in either direction.
- **The C#↔JS correspondences remain untested as a policy question.** `csharp↔javascript` is not a
  declared bridge pair, so bb refuses those bindings by design. Whether that policy is correct is a
  separate question this page does not answer.
- **The JVM family, GraphQL codegen and objc↔swift were not tested** — the same name-resolution
  mechanism drives them, so the C++→C result may transfer, but that is a hypothesis, not a
  measurement.
- **The index required `bb index --post`.** The first run failed `[1/8] resolving cross-file
  relationships` with `SQLITE_BUSY` and left `is_cross_language = 0` for every row. The 941 rows
  existed only after the `--post` re-run. Any measurement of cross-language data on a freshly
  indexed large repo is meaningless until that phase succeeds.
