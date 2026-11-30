# The two required measurements for the three remaining lanes — run by the Lead

Both were on each lane's "required" list and none of the three had reported them when their sessions died
together. They are mechanical, so they are measured once here rather than re-attempted per lane.

## 1. Grammar audit — ALL THREE PASS

```
scala        PASS  refs= 95  unknown=0  unknownFields=0
kotlin       PASS  refs= 76  unknown=0  unknownFields=0
swift        PASS  refs=116  unknown=0  unknownFields=0
groovy       PASS  refs= 79  unknown=0  unknownFields=0   (measured by the lane)
```

`audit-analyzer-grammar.ts --lang=<lane>`, run against the pinned node inventory.

**What this proves and what it does not.** `unknown=0` means every node TYPE literal the analyzer reads
exists in the grammar — no dead literals, which is the defect groovy's audit caught in itself
(`property_declaration`, a node its grammar does not have). `unknownFields=0` means every field name it
reads is a real field. **It does NOT prove the analyzers READ every node the grammar has** — the audit
checks the literals they use, not the ones they never mention. That is why `operator_declaration` and
`precedence_group_declaration` could be missing from swift while its audit read PASS: they are gaps by
OMISSION, which no audit of written literals can see.

⇒ **The audit's PASS is necessary and not sufficient.** A lane's completeness claim rests on the
symbol/relationship review, not on this line.

**Fleet note, measured the same day:** the repo-wide run reports
`dead-literal gate FAILED: 10 unregistered, 3 count regression(s)` — and **every finding is in a lane
outside this round** (elixir `defexception`; javascript `non_null_expression`, `as_expression`,
`type_assertion`, `satisfies_expression`, `type_identifier`, `implements_clause`; plus
`unknown refs 0 -> 8` on javascript and `0 -> 1` on typescript). Recorded here so a future reader does not
attribute those to scala/kotlin/swift/groovy: **all four of this round's lanes are clean.**

## 2. Fallback rate — ALL THREE ARE 0.000%, on three different languages

The contamination class: a file that fails to parse **returns a SUCCESSFUL fallback** with confidence
0.4/0.5 (`pool-worker.ts:458/:484`) while `filesFailed` still reads 0, so no gate can see it. Measured by
parsing files directly and counting `r.fallback`, tree `hasError`, and throws separately:

| lane | population | parsed | clean | ERROR nodes | **FALLBACK** | threw |
| --- | --- | --- | --- | --- | --- | --- |
| scala | cats-effect | 400 of 462 | 400 (100.00%) | 0 | **0** | 0 |
| kotlin | Exposed | 400 of 849 | 400 (100.00%) | 0 | **0** | 0 |
| swift | alamofire | 98 of 98 | 98 (100.00%) | 0 | **0** | 0 |
| *(groovy, by the lane)* | 8,078 corpus | 800 | 764 (95.50%) | 36 (4.50%) | **0** | 0 |

**⇒ ZERO fallback edges in all four lanes, and it is now measured rather than assumed.** The
`extractFallback` contamination that was found fleet-wide (§9.1 of the round ledger) does **not** reach
these four analyzers on these populations.

**One qualification that must travel with it:** kotlin separately found **17 files reporting 61 ERROR nodes
that do NOT fall back** — partial parses, where the tree is used and some constructs inside it are
necessarily missed. That is a *different* and smaller loss than fallback (the file's other edges are real),
and it is not counted in the table's "clean" column. **0.000% fallback is not 0.000% parse loss.**

## What this means for the BOOM declarations

Each of the three lanes can now close with:
- grammar audit: **PASS** (with the necessary-not-sufficient caveat above), and
- fallback rate: **0.000%** on the named population, with the partial-parse qualification.

Neither number needed lane time, and neither should be re-run per lane — the measurement is in this file
with its population label, which is the standard the round set for every figure it publishes.
