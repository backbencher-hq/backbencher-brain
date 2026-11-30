# What bb answers that other tools cannot

Two deterministic measurements on a real large repository. No model is involved in either, so both
are reproducible by command and neither depends on agent behaviour.

**Corpus:** `dotnet/aspnetcore` at `ab2bf32a9` — **11,875 files, 174,673 symbols, 1,101,917
relationships.** Languages indexed: csharp 9,806, cpp 192, typescript 180, java 91, plus json/yaml/
markdown.

---

## 1. Cross-language resolution

A C++ file calls a macro defined in a C header:

```c
// src/Installers/.../CustomAction/avoid_restart.cpp, inside GetServiceCurrentState
hr = HRESULT_FROM_WIN32( GetLastError() );
DBGERROR_HR(hr);
```

```c
// IIS-Common/Include/dbgutil.h:96
#define DBGERROR_HR( _hr_ ) ...
```

bb stores that as a resolved edge — `GetServiceCurrentState → DBGERROR_HR`, targeting
`dbgutil.h:96`, flagged `is_cross_language = 1`.

**No per-language language server can produce it.** A server is scoped to one language by protocol:
a C++ server does not model a C header as a second language, and a C server cannot see the caller.
grep finds the token in both files and cannot say the definition is the callee.

| measurement | result |
|---|---|
| call-site precision, 60 randomly sampled facts (does the stored line really contain the target?) | **60/60 = 100%** |
| stored cross-language edges | 941 — 932 `cpp → c`, 5 `c → cpp`, 4 `js → ts` |

```
bash validation/differentiator/precision.sh
```

### Three defects used to hide this

The capability existed and the reporting surface discarded it before a caller could read it. All
three are fixed and gated.

**1. The fact list discarded every real edge.** `src/lsp/cross_language_hover.ts:569` dropped a row
whenever `bindingBasis === "name-only" || bridge_mechanism === "name-resolution"`. Every
cross-language row in that index carries `bridge_mechanism = "name-resolution"`, so all of them were
discarded and the tool answered `factCount: 0` for a symbol holding 722 stored rows.

The rows were not candidates. `metadata.line` is the stored call site and separates the two cases
exactly:

| shape | count | meaning |
|---|---|---|
| carries `metadata.line` | 932 | a resolved call — the indexer saw an expression at that line |
| carries no line | 9 | a bare identifier matched by name: `createPackages → resolve`, `obtainCredential → get` |

A name-resolution row is now a candidate only when it has no call site. `crossLanguageCallSiteLine()`
in `src/lsp/evidence_tier.ts` owns the parse, and every fact carries `callSiteLine` so the claim is
checkable.

**2. The note explaining an empty answer named the wrong cause.** The handler emitted
`pairlessRowNote` claiming rows "cannot name a language pair" while `unpairableRowCount: 0` sat in
the same payload, and the two exclusions that actually fired (`nameOnlyCandidateCount`,
`excludedAssetRowCount`) were computed by the engine and never surfaced. Both counters are now
reported and the note describes whichever exclusion fired.

**3. `bb_health` reported `complete` for an index the run marked `partial`.** The repersist that runs
after post-processing decided status from parse errors only and overwrote the derived-failure status.
The run log recorded `index marked partial: a post-processing phase failed` and
`[1/8] resolving cross-file relationships failed {SQLITE_BUSY}` while both `brain_index_status` and
`bb_health` said `complete`, and cross-language was empty across all 1,101,917 rows until
`bb index --post` re-ran the phase. Derived-phase outcome is now part of the status claim.

### Measured before and after

Same index, same calls, no re-index:

| symbol | before | after |
|---|---|---|
| `DBGERROR_HR` | `storedRowCount 722`, `factCount` **0** | `factCount` **200** (the declared limit) |
| `GetServiceCurrentState` | `storedRowCount 3`, `factCount` **0** | `factCount` **3** |
| `createPackages` | `storedRowCount 2`, `factCount 0` | `factCount` **0**, `nameOnlyCandidateCount` **2** |

The recovered facts report their call sites (`callSiteLine: 23`), tier `inferred`, confidence `0.5`,
`candidate: true` — the binding basis is name resolution and the answer says so. The fabricated
`createPackages` rows stay excluded, and the exclusion is now counted rather than silent.

### Gates

| gate | result |
|---|---|
| `validation/tools/bb_cross_language/verify-cross-language.ts` | **48/48**, 8/8 mutants — G13a–G13g seed two rows differing only in `metadata.line` |
| `script/m26/verify-cross-language-hover.ts` | **21/21**, 5/5 mutants |
| `script/m21/verify-i2-postprocessing.ts` | **27/28** (one environmental: missing corpus) |
| `script/bench/selftest.sh` | **50/50** |

Each gate was confirmed to fail with its fix reverted, for the right reason: `G13a` fails with
`factCount=0`; `I2` fails with `persisted=complete`.

---

## 2. Reverse dependency at scale

**Question put to both tools:** *which functions call the C macro `DBGERROR_HR`?*

| | answer |
|---|---|
| grep | **732 call lines across 22 files** — not one of them a function name |
| `bb_impact` | **48 named caller functions**, depth 5 declared, 178 known |

The difference is evidence versus an answer. To use grep's output a reader must recover the enclosing
function for each of 732 lines — in C++, where the signature is split (`HRESULT` on one line,
`GetServiceCurrentState(` on the next).

### The caller set is correct

All 48 verified against source: **44 call the macro directly**, and **4 are transitive** — they call
`ExecuteHttpListenerCA`, which calls it 9 times. bb declares `maxDepth: 5`, so transitive dependents
are expected and labelled.

Verifying this required care: a first pass assumed `name(` on one line (C++ splits it) and a second
used a 200-line scan window too short to reach the call body. Both attempts under-reported
correctness. The third pass read the source properly and confirmed all 48.

---

## Reproduce

```
bash validation/differentiator/census.sh      # repo scale, edge census, fact counts, index status
bash validation/differentiator/precision.sh   # 60-fact precision audit against source
bash validation/differentiator/utility.sh     # the grep-versus-bb_impact comparison
```

Raw evidence in `validation/differentiator/`: `cross-language-edges.txt` (941 rows),
`impact-callers.txt` (48 verified callers), `precision-sample.txt`.

---

## Limits

- **One repository, one language mix.** aspnetcore is C#-dominant with C/C++, JS/TS and Java. The
  JVM family (java↔scala↔kotlin), GraphQL codegen and objc↔swift bridges are declared pairs driven by
  the same mechanism but were **not measured here**.
- **C#↔JS was tested and nothing was stored** — `csharp ↔ javascript` is not in `P02_BRIDGE_PAIRS`,
  so bb refuses those bindings by policy. Declared limit, not a defect.
- **These two measurements are about answers, not outcomes.** Whether an agent reaches a better
  outcome using them is a separate question, measured in [`AGENT-UTILITY.md`](AGENT-UTILITY.md).
- **A large repository needs `bb index --post` after a failed derived phase.** Cross-language counts
  on a freshly indexed tree are meaningless until that phase succeeds.
