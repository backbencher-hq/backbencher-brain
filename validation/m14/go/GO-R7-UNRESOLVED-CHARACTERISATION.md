# GO — round 7: are the unresolved edges correctly CHARACTERISED?

Three bounded measurements. All on **whole-repository `caddy` (361 of 361 files)**, no whole-population
run. Instrument self-test **PASS**, parse failures **0**, degraded **0**. Analyzer digest
`70779863d249171a`, branch commit `734dc4333`.

Only `closure.unresolved` edges are asked about here (not `otherUnresolved`, per R124's counting
warning). On caddy the genuine non-resolved `uses` set is **3,628**; the declaration's
`closure.unresolved` is a **2026-10-26 whole-population figure of 1,012,590** — a claim about a tree
that no longer exists (round 5 established the staleness). Nothing below is extrapolated to it.

---

## (a) INTERNAL imports — is there a STATED outcome that is neither resolution nor wall?

**Answer: NO. The one channel that exists would assert a FALSE externality, so it is refused.**

caddy's `go.mod` module is `github.com/caddyserver/caddy/v2`. Measured over the real imports it
emits, **376** are `INTERNAL` (the path names a directory of this project — all 376 name a directory
that exists).

| outcome | rows |
| --- | --- |
| baseline `unresolved` | **376** |
| with a `moduleNamespace` claim | `externalVerified` **296** / `externalUnverified` **80** |
| **resolved** | **0** |

The claim does move all 376 out of `unresolved` — **into `externalVerified`**. That is the assertion
that a project-internal package is *external to the project*, which is the false claim that cost a
sibling lane its clause 4. `externalVerified` is a claim the project CONFIRMS; here the project
confirms the opposite. **Refused, not shipped.** It is the `imports` retarget in a second costume:
the table improves, the truth does not.

### The `cause` channel is expressible in principle and wrong in substance

`classifyEdge`'s `cause` kind (`CAUSE_CLAIM_KEY`) is the legitimate stated outcome: it returns
`causeDeclared` and never touches a resolution number. Its two checks are that the base is
identifier-shaped and equals `targetOwner(tgt)`. For a module path that base is the **host**
(`targetOwner("github.com/caddyserver/caddy/v2/internal/db") === "github"`), so a cause claim on these
rows would state *"the base `github` is beyond this run's scope"* — which is true but empty: it names
a host, not the reason the row failed. The real reason is **"the target is a module PATH, and this
gate's key space is a NAME space"** — a fact about the instrument, not about the code.

### What the 161 deserve, stated for clause 3 without being faked

A ruling is owed, but it belongs to the **gate's own vocabulary**, not to a claim the analyzer may
emit against the project's facts:

> **`imports·target-is-a-module-path`** — `go` publishes `target: imp.module`
> (`real-go-analyzer.ts:742`), a Go **module path**. This gate resolves target strings against a
> **name** key space, and no Go declaration may contain `/`, `.` or `-`. The row therefore cannot
> resolve **by construction**, in any project, whatever the analyzer does.
> **Count:** 376 of caddy's imports (whole-repo), 0 resolved by any name strategy.
> **Falsifier:** a run in which any `imports` row whose target contains `/` resolves would refute it;
> or an analyzer change that published a name-shaped, bindable target for internal imports without
> moving the walls between columns (the retarget measurement below shows the only such retarget moves
> 158 of 161 into `ambiguous`). **Price:** 37.7 % of import walls (round 5, stride), 376 on caddy.

This is **not written into `incoming-declaration.json`'s `causeRulings.__byKind`**, for the round-5
reason that stands: that block is compared only when the population fingerprint matches, and this
lane's arm is 51 disjoint slices. It is stated here, priced, with its falsifier — which is what the
161 lacked.

---

## (b) `part_of` — the GAP is NOT a gap, and R128's price was computed with the retracted proxy

R128 (and round 5) priced `part_of` as **11 would resolve / 350 would go ambiguous** on caddy. That
figure was produced by the **same count-only model round 6 retracted**. Re-measured against the gate's
real rule, emitting `part_of(source_file -> packageName)` for every file that declares a package
clause:

| model | resolved | non-resolved |
| --- | --- | --- |
| **REAL RULE** (own-file tie-break ON) | **361 of 361** | **0** |
| R128's proxy (tie-break OFF, count-only) | 10 | 351 (8 `ambBoth` + 343 `ambDeclOnly`) |

**All 361 resolve.** The reason is structural and it is the same fact round 6 established: a Go file
**declares its own package clause in itself**, so a `part_of` edge from that file to that name is
**own-file-declared by construction**. The tie-break binds it. The package name being declared once
per file in the project — the fact R128 read as the obstacle — is exactly what the tie-break
defeats.

### Controls (both discriminating, both executed)

| # | control | result |
| --- | --- | --- |
| D1 | tie-break **OFF** | **351 of 361 become non-resolved** — the rule is load-bearing, not incidental |
| D2 | **negative** control: retarget to `zzNoSuchPackageName`, absent from every file | **0 of 361 resolve**, 361 non-resolved |

D2 is the one that matters for a "yes to everything" probe: an absent name does **not** resolve, so
the 361 is a measurement.

### The repriced GAP

`part_of` is **not a priced GAP**: emitting it costs **0 walls** and buys **361 edges** (1 per admitted
file) on caddy. It remains a **GAP** in the sense that the analyzer does not emit it — but R128's
justification for leaving it unruled ("it is silent because emitting it is expensive") **does not
survive measurement**. It is cheap. It is simply not emitted.

**This does not overturn R128's grammar verdict.** `part_of` still cannot be declared
`notExpressible` (the refuter still finds `package`~`package_clause`, `file`~`source_file`). The two
statements are consistent and should both be recorded: *not expressible* is false, and *expensive* is
also false. What remains true is that Go **has** the relationship and the analyzer is silent on it —
an unmet coverage obligation, not a cost decision.

---

## (c) `crossFile` (1,885) and `nothingAnywhere` (1,743) — which channel, and would it resolve?

**Answer: a cross-file name channel would NOT resolve them. It would re-price 1,795 of 1,885 into
`ambiguous` — the same laundering shape as the `imports` retarget.**

Every genuine non-resolved `uses` row on caddy (3,628), asked what a channel able to bind a
declaration in **any** file of the project would produce:

| class | rows | would RESOLVE | would go AMBIGUOUS |
| --- | --- | --- | --- |
| `crossFile` — declared in another file | **1,885** | **90** | **1,795** |
| `nothingAnywhere` — declared nowhere in the project | **1,743** | 0 | 0 |
| **total** | **3,628** | **90** | **1,795** |

So a cross-file channel buys **90 rows** and moves **1,795 between two kinds of wall**. The honest
statement is that `crossFile` is **not** a cross-file-resolution problem: the candidate set is
genuinely multiple, and only 90 rows have exactly one candidate anywhere.

### The precise channel each class needs, and the precondition that is missing

| class | channel that would answer it | rows | precondition | measured |
| --- | --- | --- | --- | --- |
| `crossFile` | **directory/package-keyed resolution** — the target's owner is a type, and the declaration lives in a sibling file of the same package. Name-keying cannot express it. | 1,885 | receiver **type** on the row | **0 rows carry `metadata.owner`** |
| `nothingAnywhere` | **receiver-type inference** — `go_selector_use` reads `x.Field` where `x`'s type is not known per file | 1,743 (of which `go_selector_use` **3,169** of all 3,628 carry that marker) | same | **0 rows carry `metadata.owner`** |

**The measurement that settles it:** the gate already HAS an owner channel that binds member reads
(`owner-channel.ts`, `OWNER_FILTER_KINDS.uses`). It would apply to these rows — and it reaches
**zero** of them, because the Go analyzer publishes **no `metadata.owner` on any `uses` row** in this
population. So the blocker is not the gate's channel and not a missing resolution strategy: it is
that **Go's analyzer does not state the receiver's type**, and without it no channel — existing or
new — has an input.

That is a genuinely different finding from "needs a cross-file channel": the machinery is already
built and is idle for this lane for want of one metadata key.

---

## What could not be fixed, with a run falsifier

| item | why not | falsifier |
| --- | --- | --- |
| INTERNAL imports 376 | only available channel asserts a **false** externality (296 `externalVerified`) | any run where marking them external survives `extFAIL 0` |
| `part_of` not emitted | analyzer change not made this round; the cost objection is now **measured false** | emit it: 361 resolve, 0 walls (D1/D2 above) |
| `crossFile` 1,885 | cross-file channel buys 90 and re-prices 1,795 | a run showing >90 with exactly one candidate anywhere |
| `nothingAnywhere` 1,743 | no channel has an input: **0 rows carry `metadata.owner`** | a run where a `uses` row carries `owner` and the channel still declines |
| `causeRulings.__byKind` | needs ONE single-process ≥6 GB whole-population run; 0–4 GB available, load 12–17 | the gate's own fingerprint check at `incoming-gate.ts:3756` |

## Commands

```bash
export BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories
npx tsx validation/m14/go/go-r7-internal-imports.ts     # (a) moduleNamespace claim on 376 rows
npx tsx validation/m14/go/go-r7-partof.ts               # (b) part_of under the real rule
npx tsx validation/m14/go/go-r7-partof-control.ts       # (b) D1 + D2 controls
npx tsx validation/m14/go/go-r7-crossfile.ts            # (c) what a cross-file channel buys
```
