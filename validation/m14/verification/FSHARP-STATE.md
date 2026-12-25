# FSHARP — LANE STATE (2026-12-04). The one page a fresh reader lands on.

Lane `fsharp` on `main`. Corpus root `<corpus-root>/bb_tests/repositories`, 26 repositories
carrying F#. **This page is the current state; every other F# file in the tree is the record of the
pass that produced it.**

The lane's declared population, which every number below is measured on or checked against:

```
parsed=11807/11807 admitted=11807 exts=fs,fsi,fsx index=no
```

---

## 1. WHERE THE LANE STANDS, AND WHY IT IS NOT BOOM

**`refs/boom/fsharp` -> `ce205d864` is a SAFETY REF, not a certificate.** It exists so no future
operation on `main` can orphan the lane's work (`docs/analyzers/FINAL-ROUND-FOUR-LANES.md:964`). It
was never a claim that the lane satisfies the five conditions, and it certainly was not evidence for
a sixth condition that had not been written yet.

That distinction matters because it was read the other way. **The lane was carried as BOOM-pinned
while 99.59% of its residual was unpriced.** Measured from the declaration's own buckets:

| what | edges | share of residual |
|---|---:|---:|
| residual (`ambiguous` + `otherUnresolved`) | **548,483** | 100% |
| priced by a named cause ruling in `causeRulings` | **2,235** | **0.41%** |
| **unpriced** | **546,248** | **99.59%** |

The 177 `causeRulings` entries are real and each carries a run falsifier — but they are
`baseBeyondRunScope` rulings keyed by a **library name** (`Seq` 563, `Array` 281, `List` 217,
`String` 87, `Path` 84, …). They price 2,235 edges of 548,483. A pin over a state like that records
that a lane was visited, not that it was finished.

⚠ **And the sixth condition was not merely unmet — the lane was SILENT about all 14 kinds.** Measured
`node script/m14/kind-audit.mjs`:

```
fsharp           0       0      14   calls,imports,extends,implements,uses,references +8
```

`prod 0 · notExp 0 · silent 14`. The lane had answered 14 of 14 under the five conditions and 0 of 14
under the sixth, which is precisely the gap condition 6 was added to expose.

---

## 2. THE SIXTH CONDITION — every kind answered, and HOW each zero was decided

Counts are DERIVED from a whole-population gate log by `script/m14/kind-block.mjs` and carried into
`causeRulings.__byKind` by `script/m14/fsharp-bykind.mjs`. No count in this table was typed by hand —
a carried count is how this programme published five magnitudes too high and two too low, and the two
too-LOW ones each cleared work that was not done.

| kind | edges | how it is answered |
|---|---:|---|
| `calls` | 740,973 | produced |
| `contains` | 208,742 | produced |
| `references` | 142,216 | produced |
| `exports` | 94,836 | produced — `.fsi` signature files are the F# export mechanism |
| `uses` | 66,045 | produced |
| `imports` | 39,097 | produced — `open` |
| `instantiates` | 5,183 | produced |
| `extends` | 3,407 | produced |
| `overrides` | 3,224 | produced — `override`, and `abstract`+`default` |
| `implements` | 2,943 | produced |
| `part_of` | 232 | produced — modules and namespaces are real |
| `decorates` | **0** | produced, **measured zero** (§3) |
| `renders` | **0** | produced, **measured zero** (§3) |
| `mixes_in` | **0** | produced, **measured zero** (§3) |

**MEASURED, and this is the state: `silent=0`.**

```
$ node script/m14/kind-audit.mjs | grep '^fsharp '
fsharp          14       0       0
```

and through the gate's own `clause6Check`, driven from its own source with a drift check
(`validation/m14/fixtures/fsharp/clause6-verify.mts`):

```
CLAUSE 6 ok = true
14 syntactic kind(s): 14 produced (11 with a NON-ZERO count, 3 measured ZERO),
0 declared not-expressible (… UNREFUTED by the grammar's own 196-node vocabulary)
```

Two negative controls are part of that verifier and both fire: a `calls` count off by **one** is
refused by name against the run, and a `renders` `notExpressible` claim is refused by the grammar
refuter. A verifier whose controls cannot fail proves nothing.

### THE THREE ZEROS ARE PRODUCED-ZEROS, NOT INEXPRESSIBILITY — and the refuter is why

Each of `decorates`, `mixes_in`, `renders` measured **0 edges** on the whole population, and **0** is
compatible with two opposite worlds: the analyzer *can* say it and this corpus never did, or the
analyzer *cannot* say it. Clause 6 refuses one reading for the other, so the question was settled by
execution rather than by prose.

**A. The analyzer has no emission site.** `RelationshipType.Decorates`, `.Renders` and `.MixesIn`
occur **0 times** in `src/ast/real-fsharp-analyzer.ts`, against **11** kinds it does emit. That is a
statement about the code, and on its own it is not enough.

**B. The construct produces no edge.** `validation/m14/fixtures/fsharp/absent-kind-probe.mts` drives
`analyze()` with the real F# construct for each kind — `[<Attr>]` on a type and on a function, a
`type Foo with` intrinsic extension, an object expression, a list of union cases. Measured: **0 edges
for all three kinds**, with every shape producing its control kind.

**C. The instrument can fail.** Three controls, because every reading this probe publishes is a zero
and a zero is exactly what a broken counter produces:
- grammar identity — `parser.language` is a tree-sitter `Language` object with **no name field**, so
  the obvious check reads `undefined` and would have cried WRONG GRAMMAR on a correct load. Identity
  is asserted against what the lane already has on disk: **544 node types**, matching
  `fsharp-grammar-nodes.json`.
- a **positive control per shape** (5 of 5 fired) — the bytes parsed and emitted edges.
- a **counting-path self-test** — the same counting expression run against `implements` and `calls`,
  which must come back nonzero. Both read 1. A misspelled field would otherwise return zero for
  everything and look exactly like three absent kinds.

⚠ **THE WORD IS `UNREFUTED`, NEVER "PROVEN".** No emission site plus no edge from the construct is
evidence of absence, and a corpus cannot prove a negative.

### ⚠ WHY F# MAY NOT TAKE THE "DECLARE IT INEXPRESSIBLE" SHORTCUT — a note for other lanes

Gate R109 REFUTES a `notExpressible` claim when the language's own grammar carries a candidate node
for the kind. Measured for this grammar (`script/m14/fsharp-vocab-probe.ts`, 544 node types):

```
REFUTABLE (a notExpressible claim would be refused): 13 of 14
UNREFUTABLE by this vocabulary (a notExpressible claim could SURVIVE): exports
```

So F# can declare inexpressibility for **at most one** of the fourteen kinds, and does not do so even
for that one (`.fsi` files are a real export mechanism and the analyzer emits 94,836 edges).

**The generous false positive is the whole point, and it nearly caught this lane:** `renders` is
**refutable** here because `_list_element`, `_type_defn_elements` and `type_extension_elements`
contain the substring `element` — node types about **containing children**, not about producing
output. A `notExpressible` for `renders` would have been refused **by name**. The same trap caught vb,
powershell and ruby on the same night: a substring hit is not evidence of the construct, but it IS
enough to refute, and the refuter is deliberately built that way.

⇒ **The general note for every lane:** read the vocabulary BEFORE writing an inexpressibility claim.
A lane that assumes "we emit nothing, so the language cannot say it" will be refused, and the refusal
is correct — silence about a kind and inexpressibility of a kind are different claims, and only one of
them is finished work.

---

## 3. WHAT REMAINS, AND ITS PRICE

1. ~~The whole-population arm for clause 6~~ — **DONE** (`validation/m14/measurements/fsharp-wholepop-r3.txt`,
   11,807/11,807 parsed, `degraded 0`, 14 measured kinds). One run, ~11,807 files. **Both debug variables are
   REQUIRED, and this was found by reading the gate rather than assuming it**: the gate *prints* a
   human population line (`11807 parsed of 11807 sampled`) but clause 3 and R114 *compare*
   `populationFingerprint(rep)` (`parsed=11807/11807 admitted=11807 exts=fs,fsi,fsx index=no`), and
   R114 only enforces "a kind count must equal the run's edge count" when those two strings match.

   ```
   export BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories
   BB_GATE_DEBUG_FP=1 BB_GATE_DEBUG_MEASURED=1 \
     npx tsx script/m14/incoming-gate.ts fsharp 'fs,fsi,fsx' 0 \
     > validation/m14/measurements/fsharp-wholepop.txt 2>&1
   ```

   Without `BB_GATE_DEBUG_FP` the fingerprint is absent; without `BB_GATE_DEBUG_MEASURED` the run
   reports 0 measured kinds and **every** count comparison is skipped. Either way the declaration
   would carry a block that *looks* priced and is never checked. `script/m14/fsharp-bykind.mjs`
   refuses both (refusal 1), so this cannot be got wrong quietly.

   The lane's 4 committed arm logs are `population: 33 parsed` SUM rows and carry no TABLE 1, so
   they cannot source a kind count; a chunked `--offset` run fingerprints `parsed=4000/4000` and is a
   different population. The writer refuses that mismatch by name (refusal 6).
2. **546,248 unpriced residual edges.** This is the lane's largest number and it is not addressed by
   clause 6. It needs the splitter work already scoped as B1/B3 in `FSHARP-FINAL-ROUND.md`.
3. `decorates` / `mixes_in` / `renders` are analyzer gaps with an **unrefuted** evidence of absence.
   If they are to become real edges, the work is an emission site, not a ruling.

---

## 4. INSTRUMENTS THIS PAGE RESTS ON

| instrument | what it proves |
|---|---|
| `script/m14/kind-block.mjs` | derives per-kind counts from TABLE 1 only (a gate log also carries a per-kind TABLE 2 that is explicitly NOT the verdict) |
| `script/m14/fsharp-bykind.mjs` | carries the counts into the declaration; 7 refusals, each planted in `--self-test` (10/10 fire, clean case accepted) |
| `script/m14/kind-audit.mjs` | the fleet-wide 14-kind census, reading `__byKind` exactly as the gate does |
| `script/m14/fsharp-vocab-probe.ts` | the refuter's own input, with a candidate-free negative control |
| `validation/m14/fixtures/fsharp/absent-kind-probe.mts` | the three absent kinds, by execution, 3 controls |


---

# APPENDIX — the 2026-12-03 wave-4 round (branch `analyzer/FSHARP-wave4`)

The sections below are the round's own reading, kept because the analyzer page cites §5 and §7 for
the named-cause pricing and the remaining work. Where this appendix disagrees with §1–§4 above, the
2026-12-04 state page is the current one.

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
