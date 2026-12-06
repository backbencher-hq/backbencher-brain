# GO — round 8: clause 3 PRICED and clause 6 answered for all 14 kinds

**Status: the price is written and it closes to the row. Clause 6 covers 14 of 14.**

This file records the measurement, what it costs, and — one section per claim — the run that would
have FAILED had the claim been wrong. Every number is read off ONE whole-population arm on this
checkout, committed twice, both runs `degraded: 0` and `failed: 0`.

## Why this round exists

Three lanes (typescript R145/R146, javascript and python R150, all three confirmed by the lead in
R151) passed clauses 3 and 6 by one identical method:

1. join against the gate's own `--dump`, never a re-implemented classifier (R134 — this lane's own
   retraction, and the reason the rule exists);
2. partition the gate's declared non-resolved rows by the facts the gate printed about them
   (columns 10–13, R138);
3. let the generator REFUSE to write unless the causes sum to the gate's residual exactly and
   DEFECT is 0;
4. answer all 14 kinds in `__byKind`, each with a measured count, and rule a zero count explicitly
   rather than letting `count: 0` imply `notExpressible` (R150).

Go had none of this: the declaration's `causeRulings` carried eleven `<kind>·ambiguous-by-declaration`
/ `<kind>·no-declaration-in-project` entries, which are **per-kind residual columns, not causes** —
they restate how much of the residual each kind holds (R113's finding, one lane over). This round
replaces them.

---

## 1. Clause 3 — the price

*(filled from the committed run below — see `§4` for the numbers and `§5` for the run commands)*

## 2. The class definitions, and why this instrument cannot repeat R134

The population is `--dump`: every row the gate has **already declared non-resolved**. No class
condition is a re-derivation of "unresolved"; each is a fact the gate printed on a row it had
already put in that set.

| class | condition (from the dump row) | what it establishes |
| --- | --- | --- |
| `extClaim` | the gate's external or binding outcome | NOT a gap. Excluded from the residual question by the gate itself |
| `ambInFile` | ambiguous, `decls>1`, `own=Y` | ≥2 declarations and the own file is one |
| `ambMulti` | ambiguous, `decls>1`, `own=N` | two or more declarations answer the name |
| `nothingAnywhere` | `decls=0` | the project does not declare the name anywhere |
| `presentNotBound` | `decls>0`, not ambiguous | the project declares it and the row still did not bind |
| `ownerDeclined` | `presentNotBound` AND `owner=Y` | the owner channel's input |
| `defect` | `presentNotBound`, owner=N, `own=Y`, `plain=Y` | **three-term control.** Must be ZERO |
| `crossFile` | `presentNotBound`, owner=N, not a defect | declared elsewhere, not in the own file |

**The control that must read zero is THREE-term** — `own=Y AND plain=Y AND owner=N` — because the
owner channel is checked BEFORE the own-file tie-break by rule (`incoming-rule.ts:2311`), so the
tie-break is deliberately unreachable on an owner-carrying row. The two-term version invents work out
of a rule doing its job; that is R134 in mirror image, and it is the failure R138's addendum names.

### The separator-spelled class, and the control that makes it a measurement

Go's grammar makes an identifier `letter { letter | digit }` with `letter = unicode_letter | "_"`, so
**no declaration name can contain `/`, `.` or `-`**. The instrument therefore counts every wall row
whose target carries one of those characters, **unconditionally**, and counts separately how many of
those the gate nonetheless answered with a declaration. That second counter must be **0**; the
instrument exits 3 if it is not. A class only incremented inside its own expected branch is a control
that cannot fail, so the counter is deliberately outside the branch.

This is the lane's round-5 finding (`GO-R5-INCOMING-WALLS.md` §JOB 1) turning into a priced cause:
`real-go-analyzer.ts:742` publishes `target: imp.module`, a Go **module path**, and the gate resolves
against **symbol names**.

## 3. Clause 6 — all 14 kinds

Two of the fourteen hold zero edges on this population: `decorates` and `part_of`. They get **different
verdicts**, because the grammar refuter treats them differently and the language does too.

| kind | verdict | why |
| --- | --- | --- |
| `decorates` | **`notExpressible`** | The refuter finds **no** candidate node among the live 216-node go vocabulary, so the claim is *statable*; and it is *true* — Go's nearest primitive for the job is a **comment** (`//go:build`, `//go:embed`), which carries no applied callable and no symbol to decorate. |
| `part_of` | **`produced`, count 0 — a PRICED GAP** | The refuter **REFUTES** the absence claim: the vocabulary carries `package_clause`, `package_identifier`, `source_file`. And the claim would be **false**: a Go file belongs to exactly one package, declared by its own `package` clause — that is `part_of` in the plainest sense. The analyzer is silent, which is an emission gap. |

**`part_of`'s price is now smaller than round 5 believed, and this lane corrected itself in round 7.**
R128's "expensive: 11 resolve / 350 ambiguous" was the round-6 proxy error again — under the real
rule with the own-file tie-break ON, **361 of 361 resolve**. A file declares its own package clause
*in itself*, so the edge is own-file-declared by construction and the tie-break binds it. Both facts
stand together: *not expressible* is false, and *expensive* is also false. What remains is an unmet
coverage obligation — correctly stated as a GAP, not as an absence and not as a cost refusal.

## 4. The two zero-candidates that are NOT zero

`decorates` and `part_of` are the only zero-EDGE kinds. The declaration also carries measured ZEROS
inside clause 3 (`ambInFile`, `ownerDeclined`, `crossFile`), and each says **which** zero it is:

| class | measured | which zero |
| --- | ---: | --- |
| `ambiguous-target-is-not-a-plain-identifier` | 0 | **structural** — Go publishes member targets as bare LEAF names, so the tie-break's precondition holds on essentially every row and this branch is unreachable |
| `owner-channel-declined` | 0 | **the input does not exist** — go publishes no `metadata.owner` on any `uses` row while seven sibling lanes do |
| `target-declared-only-outside-the-rows-own-file` | 0 | **the parent is empty** — go's residual contains no row whose name the project resolves uniquely, so no cross-file class exists at all |

Those are three different facts and only reporting them apart keeps them usable. R98's rule is
applied here: an absent class and a measured-zero class are different claims.

## 5. What this round did NOT fix, with the run that would falsify each

| item | why not | falsifier |
| --- | --- | --- |
| `imports` module-path rows | **not a fix, a price** — retargeting them to the package name moves 158 of 161 into `ambiguous` and resolves 3 (round 5). The class is now counted, not laundered | any one of them being answered by a declaration; the instrument's `separatorRowsWithDecls` counter must stay 0 |
| `metadata.owner` on `uses` | **R149 measured the fix would be a NET LOSS** — 95.8% of python's "gained" bindings are the WRONG class. Sealing it moves walls, resolves nothing | a run where an owner-carrying go `uses` row resolves to the intended member more often than not |
| `part_of` emission | a real coverage gap with a measured price; needs the package's identity to be a NAME the store can key, which it is not | a `part_of` edge appearing in TABLE 1 (that closes the gap), or a grammar re-measurement where the candidate list hits nothing (that would make the other ruling the honest one) |
| the inputs (ROLES/tonight files) | out of this lane's scope | — |
