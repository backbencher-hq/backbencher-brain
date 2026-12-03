# FSHARP-STATE — the lane's current state, re-derived (2026-12-03)

Lane: `fsharp` · branch `analyzer/FSHARP-wave4` · worktree `.agents/worktrees/fsharp` ·
corpus root `<corpus-root>/bb_tests/repositories` (exported for every run below).

**A fresh reader re-derives this file from tracked files alone.** Every number names the command that
produced it and the population it was measured over. Nothing here is a transcript summary.

---

## 1. What this round changed, in one line each

1. **The population is WHOLE — 26 of 26 repositories, not the 25 the brief's premise assumed.**
   `fsharp` itself (6,626 files, 486,616 edges) is IN the ledger. The "one repository remains"
   item from `FSHARP-FINAL-ROUND.md` §0 is **CLOSED by the committed ledger**, and §5 below
   prices what remains instead.
2. **The headline `711,698` is REFUTED as the lane's residual — it overstates by 148,566 edges
   (26.4%).** Measured under the gate's own definition (`ambDeclOnly + unresolved`) the whole
   population reads **563,132**. `711,698` is reproducible only by a signed mix that no column of
   the gate means (see §4).
3. **The declaration's 177 `causeRulings` are measured over population `index=no`, and a run over
   the production population (`index=yes`) is a DIFFERENT population by the gate's own rule.**
   The `--index` arm is the one this lane must quote for production, and it is running.

---

## 2. Gates at HEAD

| gate | command | result |
|---|---|---|
| fixtures | `npx tsx script/m14/run-fixtures.ts --lang fsharp` | **21 / 21 PASS**, 0 fail |
| mutants | `BB_MUTANT_ONLY="fsharp/" npx tsx script/m14/mutate-analyzer.ts` | **41 / 41 CAUGHT**, 0 survived, exit 0 |
| typecheck | `npx tsc --noEmit -p tsconfig.json` | **clean**, 0 errors |
| census self-test | `python3 validation/m14/instruments/fsharp/residual-census.py --self-test` | **PASS** (control fires) |

The mutant filter is real, not a no-op: `BB_MUTANT_ONLY="fsharp/"` filtered **2,278 → 41**.

---

## 3. The whole-population reading — 26 of 26 repositories

Command (the lane's own chunked instrument, `validation/m14/instruments/fsharp/residual-dump.sh`):
`BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories BB_DUMP_LIMIT=2000000 npx tsx script/m14/incoming-gate.ts fsharp fs,fsi,fsx 0 --repo=<r> --dump`

| | count |
|---|---:|
| repositories carrying F# in the corpus | **26** (`git -C <repo> ls-files`) |
| admitted files (lane) | **11,809** |
| parsed by this arm | **11,807 (99.98%)** — the 2 files above the 1 MiB cap, both named in `FSHARP-GATE-ARM-2026-11-29.md` §"Population" |
| **edges** | **1,306,882** |
| **resolved** | **583,226 (44.6%)** |
| `amb(decl)` — `ambDeclOnly` | 345,224 |
| `amb(kind)` — **sub-count, not a residual term** | 160,063 |
| `unresolved` | 217,908 |
| **RESIDUAL (`ambDeclOnly + unresolved`)** | **563,132** |
| `collRes` · `bindOK` · `extOK` · `ext?` | 77,899 · 26,711 · 10,027 · 278 |
| **`extFAIL` · `bindFAIL` · `causeFAIL`** | **0 · 0 · 0** |
| `causeOK` (named causes emitted) | 123,508 |

**THE PARTITION CLOSES**, checked per project in `FSHARP-GATE-ARM-2026-11-29.md`:
`583,226 resolved + 345,224 ambDeclOnly + 217,908 unresolved = 1,146,358` of **1,146,358 edges
outside the external/binding dispositions**; the remaining 160,524 edges are the 10,027 `extOK`
+ 26,711 `bindOK` + 278 `ext?` + 123,508 `causeOK` dispositions, which are NOT residual terms.

**Where the residual sits, by repository** (per-repo ledger, same file):

| repo | edges | residual | repo | edges | residual |
|---|---:|---:|---|---:|---:|
| **fsharp** | 486,616 | **238,442** | Grace | 172,772 | 97,024 |
| dark | 73,415 | 36,967 | core | 93,450 | 52,980 |
| fantomas | 48,819 | 36,621 | Fake | 53,454 | 24,800 |
| Fabulous | 61,335 | 34,604 | Paket | 47,200 | 27,409 |
| FsAutoComplete | 40,157 | 26,634 | Deedle | 33,359 | 17,283 |

`fsharp` alone is **42.3% of the lane's residual** (238,442 of 563,132) — which is why its absence
from a ledger was the defect worth closing, and why the 25-of-26 reading could not be quoted as the
lane's number. It is now IN the ledger: the 25-repo ledger at `HEAD` sums to 324,690 residual and
the 26-repo worktree ledger to 563,132, a delta of exactly the `fsharp` row.

---

## 4. The `711,698` headline, REFUTED WITH ITS ARITHMETIC

`docs/analyzers/FINAL-ROUND-FOUR-LANES.md:3743` records this lane as
**"711,698 residual / 2,235 ruled (0.3%)"**. Re-derived from the committed ledger:

```
edges 1,306,882 · resolved 583,226 · coll 77,899 · ambDeclOnly 345,224 · ambKind 160,063
unresolved 217,908 · extOK 10,027 · ext? 278 · extFAIL 0 · bindOK 26,711 · bind? 0 · bindFAIL 0
causeOK 123,508 · causeFAIL 0
```

| candidate definition | value | matches 711,698 |
|---|---:|---|
| `ambDeclOnly + unresolved` — **the gate's own residual** | **563,132** | no (−148,566) |
| `ambDeclOnly + ambKind + unresolved` | 723,195 | no (+11,497) |
| `edges − resolved` (all non-resolved) | 723,656 | no (+11,958) |
| `edges − resolved − coll` | 645,757 | no |
| **signed mix, no column meaning** | 711,698 | *reproducible only as `edges − resolved − coll + ambKind − unresolved + ext? + causeOK`* |

**That last row is the finding.** No definition the gate computes produces `711,698`; it is only
reachable by a combination that adds `ambKind` while subtracting `unresolved`, i.e. it counts a
sub-count as a term and double-corrects another. It is the same shape the programme has already
recorded four times this round: **a magnitude never re-derived from the artifact.**

**What the two open magnitudes actually are, under the gate's definition:**

- residual **563,132 of 1,306,882 edges = 43.1%** (the doc's implied 54.5% is wrong because its
  numerator is wrong, not because its denominator is).
- **defined-ruled 2,235 of 563,132 = 0.4%** — the ratio rounds to the same 0.3%–0.4% band the
  headline claimed, so **the ratio was right by accident and the numerator was wrong by 148,566**.
  That is exactly why a ratio alone is not evidence.

---

## 5. The residual, by NAMED cause — priced, with a run falsifier

The analyzer emits a cause on 123,508 edges. Its 8,916 distinct specifiers are qualified call paths
(`Assert.That`, `Seq.map`, `Path.Combine`); the declaration keys its rulings on **2,221 distinct
BASE segments** (`Array` 7,627 rows, `Seq` 6,688, `List` 6,573, `Option` 3,803, `String` 3,155 …).
Matching the two by base:

| class | rows | ruled? | falsifier |
|---|---:|---|---|
| **cause claimed, base NOT in the declaration** | **54,480** over 2,057 bases | **NO** | `python3 validation/m14/instruments/fsharp/residual-census.py <dump>` and compare the base set to `causeRulings` |
| cause claimed, base IS in the declaration | 69,027 over 164 bases | count printed, **population string mismatched** (see §6) | same run — the gate's clause 3 reports 248 problems over 248 causes |

The declaration's own 177 rulings total **2,235 edges**. The analyzer emits **123,507** cause rows.
So **2,235 of 123,507 (1.8%) of the lane's own declared causes carry a ruling**, and 54,480 cause
rows name a base with **no ruling at all**.

**FULL-LIST FALSIFIER for the whole table** (the run that would have FAILED had the ruling been
wrong):

```
BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories BB_DUMP_LIMIT=2000000 \
  npx tsx script/m14/incoming-gate.ts fsharp fs,fsi,fsx 0 --dump > <dump>
python3 validation/m14/instruments/fsharp/residual-census.py <dump>
```

This run FAILS the table if any base counted above changes its bucket, or if the residual total
does not reconcile to `563,132`.

---

## 6. WHAT THE DUMP'S CLAIM COLUMNS ACTUALLY CARRY — measured, and the overclaim I retracted

**FIRST, THE CORRECTION.** I briefly wrote here that the dump's claim-KIND column was empty for the
whole file. **That was false and it was mine, not the dump's.** A malformed column index (`$6` where
the kind is `$5`) read the SPECIFIER column and I generalised from it. Re-measured per column:

| column | distinct values | top |
|---|---:|---|
| claim-kind (5) | **5** | `-` 515,198 · `cause` 159,200 · `binding` 26,711 · `importPath` 22,496 · `namespace` 50 |
| claim-spec (6) | **1** | `-` 723,655 |
| bindReason (7) | **1** | `-` 723,655 |
| reasonCode (8) | **1** | `-` 723,655 |

So the **kind** column is populated and honest. The three columns beside it are empty for a
STRUCTURAL reason rather than a lost one: an F# cause claim is
`{ kind: "cause"; base: string | null; conflict: boolean }` (`script/m14/incoming-rule.ts:196`) and
carries no `specifier`; `incoming-gate.ts:2229` reads exactly that field name. Nothing is truncated —
the dump has 723,655 complete newline-terminated rows and 0 non-DUMP lines.

**THE REMAINING FACT, and it is a gap rather than a defect:** a reader of the dump cannot see the
cause's BASE in the column BUILT FOR IT. It is recoverable — the base is
`target.slice(0, target.lastIndexOf("."))`, and **all 123,507 `causeDeclared` rows carry a dotted
target (0 without one)** — which is why §5's ranking is derivable at all. But that derivation lives
in this file, not in the instrument.

**The one-line fix + its control, NOT DONE this round** (priced in §7):

```ts
// incoming-gate.ts:2229 — fall through to `base` when the claim has no `specifier`
const spec = e.claim?.specifier ?? e.claim?.base
```

```
# control: after the fix, causeDeclared rows must NOT print '-' in column 6
awk -F'\t' '$1=="DUMP" && $3=="causeDeclared" && $6=="-"' <dump> | wc -l   # must be 0
# and the columns must still separate: binding rows keep their own spelling, not a base
```

---

## 7. What remains, and its price

| open item | price | why it is open |
|---|---:|---|
| `causeRulings` population is `index=no` while production builds an index for `.fs` | **whole `--index` arm** | ruling measured over a population the lane does not ship; the `--index` arm is running and the declaration must be re-pinned to whichever the lead chooses as the lane's population |
| 54,480 cause rows over 2,057 unreviewed bases | **2,057 ruling entries**, or a class ruling that names them | "external" is a claim about the PROJECT; each base needs either a declaration or a priced external class |
| 538,652 non-cause residual rows (ambiguous/unresolved with no cause at all) | **NOT PRICED** | these carry no `baseBeyondRunScope`; splitting them needs the per-file ambiguity classes, which this round did not measure |
| dump claim column empty for `base`-shaped claims | **1 line + a control** | §6 |

**NOT CLAIMED:** that the 2,235 ruling count is current. It matches the frozen
`script/m14/instruments/fsharp/incoming-declaration.json` (dated `generated: 2026-10-22`); it does
NOT match this run's base counts (125 of 164 covered bases differ, e.g. `ASCII` ruling 1 vs 126
emitted, `Array` ruling 281 vs 7,627 emitted). **The declaration is stale against HEAD and must not
be quoted as a current count.**

---

## 8. The commands, verbatim

```
GB=<corpus-root>/mcp/backbencher-brain/.agents/worktrees/fsharp
cd $GB && export BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories

npx tsx script/m14/run-fixtures.ts --lang fsharp
BB_MUTANT_ONLY="fsharp/" npx tsx script/m14/mutate-analyzer.ts
npx tsc --noEmit -p tsconfig.json
python3 validation/m14/instruments/fsharp/residual-census.py --self-test
python3 validation/m14/instruments/fsharp/residual-census.py validation/m14/measurements/fsharp-residual-dump-2026-12-02.ndjson
bash validation/m14/instruments/fsharp/residual-dump.sh      # per repo, resumable
npx tsx script/m14/incoming-gate.ts fsharp fs,fsi,fsx 0 --index --dump   # production population
```
