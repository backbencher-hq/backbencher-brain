# GO — round 6: the `uses` same-file "defect" is a PROXY ARTIFACT, and the measurement that says so

**Headline: the 1,200-row `uses` same-file defect class does not exist.** All 1,452 rows behind it
are already RESOLVED by the gate's own rule. No analyzer change is warranted, and none was made.
The finding below is the measurement that establishes it, with a control capable of firing.

Everything here is **whole-repository `caddy` (361 of 361 files)** — not a stride. Analyzer digest
`70779863d249171a`, branch commit `4d9daf79e`. Instrument self-test **PASS (control fired)**,
**parse failures 0**, **degraded 0**, run twice **byte-identical** (`cmp` clean).

---

## 1. Why this round did not start with the fix

Round 5 (`GO-R5-INCOMING-WALLS.md` §JOB 3/4) defined DEFECT as:

> a `uses` wall whose **own file declares the target exactly once**

and defined "wall" as `projectDecl(target) !== 1` — a **pure declaration-count test**. That is a
proxy. The gate does not resolve by declaration count alone: `classifyEdge`
(`script/m14/incoming-rule.ts:2343`) has an **own-file tie-break** that returns `resolved` when
`ownFileDeclares === true && isPlainIdentifier(tgt)`, and production has the matching passes
(`_res_name_own`, `src/ast/parallel-indexer.ts:7280-7301`, and `_res_qname_own` at `:7231-7247`).

⇒ **A row the proxy calls a "wall" can be a row the gate resolves.** The two definitions were never
reconciled in round 5. Reconciling them was this round's first step, before any source edit.

## 2. The join — zero of 1,200 are non-resolved

Whole-repo gate run with a full per-edge dump restricted to `uses` (`BB_DUMP_LABEL=uses`,
`BB_DUMP_LIMIT=100000`), joined to the round-5 defect rows on `(file:line, target)`:

| set | rows |
| --- | --- |
| round-5 "DEFECT" rows (`own file declares it exactly once`) | **1,200** |
| gate's **actual** non-resolved `uses` rows | 3,628 |
| **INTERSECTION** | **0** |
| round-5 "DEFECT" rows the gate **RESOLVES** | **1,200** |

Zero overlap. Every one of the 1,200 rows round 5 called a defect is a row the gate binds.

### The arithmetic closes exactly

| term | rows |
| --- | --- |
| round-5 `uses` walls (proxy) | 5,080 |
| gate non-resolved (`uses`) | 3,628 |
| difference | **1,452** |
| round-5 DEFECT (1,200) + round-5 ambInFile (252) | **1,452** ✓ |

The proxy's two "own-file" columns are exactly the gap. The proxy's `crossFile` (1,885) and
`nothingAnywhere` (1,743) columns are confirmed by the real gate (§5) — those two were right.

## 3. Mechanism table for the 1,452 rows — and what the gate does with each

Grouped by `metadata.relationshipType`, judged by the gate's **own** `classifyEdge` (imported, never
reimplemented), with the tie-break ON and OFF:

| mechanism (`metadata.relationshipType`) | rows | gate WITH own-file tie-break | gate WITHOUT |
| --- | --- | --- | --- |
| `go_selector_use` — `opts.Field`, leaf target, owner struct in same file | **1,374** | **resolved** | `ambDeclOnly` |
| `identifier_usage` — bare identifier read | **78** | **resolved** | `ambBoth` |
| **TOTAL** | **1,452** | | |

Two mechanisms, both already answered. The "DEFECT" column was not measuring resolver failure at
all: it was measuring **`projectDecl !== 1`**, i.e. *name multiplicity in the project*, which is what
the own-file tie-break exists to defeat.

### Derivations found (no fix applied, because none is needed)

| mechanism | emission site | why it resolves |
| --- | --- | --- |
| `go_selector_use` | `src/ast/go-analyzer` selector pass, `analyzeGoSelectorUses` in `src/ast/real-go-analyzer.ts:~5541` (`target: field.text`, pub'd at `:5586`) | leaf is a plain identifier declared once in the emitting file; tie-break binds it |
| `identifier_usage` | `src/ast/real-go-analyzer.ts:5505` (`target: name`) | same, via the bare-identifier pass |

**No derivation is wrong.** Changing either target to a "more bound" spelling would be retargeting
to move a table — the exact laundering round 5 refused on `imports`.

## 4. Controls — every one capable of firing

A zero only counts if the probe can report non-zero. Four controls, all executed:

| # | control | planted | result |
| --- | --- | --- | --- |
| C1 | the gate's own `classifyEdge` on the 1,452 rows, tie-break ON | — | **1,452 resolved / 0 non-resolved** |
| C2 | same rows, tie-break **OFF** | — | **1,452 become walls** — the rule is doing all of the work |
| C3 | plant a `uses` read whose target the own file declares exactly once | 43 synthetic rows | tie-break **OFF**: walls 1,452 → **1,495, exactly +43**. tie-break **ON**: **+0**, rule absorbs them |
| C4 | join of round-5 rows against the gate dump | — | intersection **0**, and `5,080 − 3,628 = 1,452 = 1,200 + 252` |

C3 is the negative/positive control the brief demanded and it fires in **both** directions: the
counter rises by exactly the planted count when the rule is disabled, and by exactly zero when it is
enabled. So the 0 in §2 is a measurement, not a blind probe.

## 5. What the REAL residual is (`uses`, whole-repo caddy, 3,628 rows)

| class | rows | who could fix it |
| --- | --- | --- |
| `crossFile` — target declared in **another file** of the project | **1,885** | a cross-file resolution channel (per-file analyzer cannot see it) |
| `nothingAnywhere` — target declared **nowhere** in the project | **1,743** | field/method receiver typing: `go_selector_use` 3,169 of the residual carry that marker |

These reproduce round 5's `crossFile` 1,885 and `nothingAnywhere` 1,743 **exactly** and are **not
same-file defects**. Per the brief they are explicitly out of scope this round, and no instrument yet
says whether they are recoverable.

Cause markers on the real residual: `go_selector_use` 3,169 · `identifier_usage` 449 ·
`go_channel_operation` 10.

## 6. `references` (round-5: 637 defects, 14.9 %)

Measured the same way, whole-repo caddy:

| kind | gate non-resolved | own-file-once among them | tie-break OFF would-count |
| --- | --- | --- | --- |
| `uses` | 3,628 | **0** | **0** |
| `references` | 1,312 | **0** | **0** |

`references` has the **same proxy artifact** and **no real same-file defect** either. The measured
`references` gate table row is `7,318 edges / 3,918 resolved / 2,060 amb(decl) / 275 unresolved` —
the same shape, the same answer.

## 7. Per-kind before/after on caddy

| kind | edges | resolved | amb(decl) | unresolved | extOK | change this round |
| --- | --- | --- | --- | --- | --- | --- |
| calls | 14,420 | 5,664 | 3,484 | 2,382 | 2,890 | none |
| uses | 8,134 | 4,506 | 1,885 | 1,743 | 0 | **none — nothing to fix** |
| references | 7,318 | 3,918 | 2,060 | 275 | 1,065 | **none — nothing to fix** |
| instantiates | 3,561 | 2,289 | 1,057 | 83 | 132 | none |
| imports | 2,802 | 106 | 125 | 958 | 1,613 | none |
| overrides | 7 | 7 | 0 | 0 | 0 | none |

**Before = after, byte-identical, because the analyzer was not changed.** The deliverable is the
retraction of a wrong round-5 number, not a moved table.

## 8. What could NOT be fixed, and the run that would falsify it

| item | why not | falsifier |
| --- | --- | --- |
| `uses` same-file "defect" (1,200) | **does not exist** — all 1,452 resolve | run `npx tsx validation/m14/go/go-r6-ownfile-control.ts`; if tie-break-OFF walls ≠ 1,452 + planted, or tie-break-ON walls ≠ 0, the claim is false |
| `crossFile` 1,885 | not a same-file defect; needs a channel the per-file analyzer doesn't have | a run showing any of these 1,885 has a same-file declaration would refute "crossFile" |
| `nothingAnywhere` 1,743 | receiver-type information absent per-file (`go_selector_use` 3,169 of the residual) | same shape |
| `imports` 958 unresolved | round 5's refused retarget stands (`GO-R5-INCOMING-WALLS.md` JOB 1) | unchanged |
| `causeRulings.__byKind` | still blocked on one single-process whole-population run (≥6 GB); this session had **1–4 GB** available of 15 GB, load 15–16 | unchanged from round 5 |

## Commands that produced every figure above

```bash
export BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories

# whole-repo gate, full uses dump, run TWICE (byte-identical, cmp clean)
BB_DUMP_LIMIT=100000 BB_DUMP_LABEL=uses npx tsx script/m14/incoming-gate.ts go go 0 --repo=caddy --dump > .tmp-go/gate-caddy-whole-before.log 2>&1
BB_DUMP_LIMIT=100000 BB_DUMP_LABEL=uses npx tsx script/m14/incoming-gate.ts go go 0 --repo=caddy --dump > .tmp-go/gate-caddy-whole-before2.log 2>&1
cmp .tmp-go/gate-caddy-whole-before.log .tmp-go/gate-caddy-whole-before2.log

# §2 the join (1,200 vs 3,628, intersection 0)
npx tsx .tmp-go/usesdump.ts caddy > .tmp-go/uses-dump-1.txt
python3 .tmp-go/join.py

# §3 mechanism table, judged by the gate's OWN classifyEdge  (TRACKED)
npx tsx validation/m14/go/go-r6-uses-mechanisms.ts

# §2/§4 decisive: the 1,200 rows through classifyEdge  -> 1,452 resolved  (TRACKED)
npx tsx validation/m14/go/go-r6-uses-samefile-join.ts

# §4 C3 control: plants 43, +43 when tie-break OFF, +0 when ON  (TRACKED)
npx tsx validation/m14/go/go-r6-ownfile-control.ts

# §5 real residual  (TRACKED)
npx tsx validation/m14/go/go-r6-uses-residual.ts

# §6 references + the tie-break-off control over both kinds
npx tsx .tmp-go/control-refs.ts
```
