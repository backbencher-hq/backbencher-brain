# UNIT 2 — WOULD RECEIVER TYPING BE WORTH BUILDING? THE NUMBER

## The question and the answer

> Of the 4,229 qualified `x.foo()` wrong rows, how many have a **statically inferable receiver**?

**2,172 of 4,460 (48.7%) — just under half. That is enough to build, not enough to dissolve.**

Denominator note: 4,460 is the total wrong population on the enlarged 2.21% oracle sample; 4,229 of
those are qualified calls, 231 are unqualified. The receiver analysis below runs over all 4,460 and
names the unqualified rows as their own bucket rather than silently folding them in.

## The receiver, classified from the source line

Each wrong row was joined back to its source line and its receiver expression classified. Fluent
continuations (`builder.foo().bar()\n    .baz()`) carry their receiver on an EARLIER line, so the
extractor walks back up to 15 lines to find the start of the expression — an earlier version of this
script did not, which put 743 fluent rows into an "other" bucket and would have overstated the
not-inferable side. Fixed before reporting.

| receiver form | rows | share | statically inferable? |
| --- | --: | --: | --- |
| **static type name `Foo.bar()`** | **1,492** | 33.5% | **yes** |
| method-call chain `a.b()` | 1,148 | 25.7% | no |
| fluent chain, receiver on an earlier line | 603 | 13.5% | no |
| **`super`** | **401** | 9.0% | **yes (and already refused by a shipped guard)** |
| **simple local / param / field name** | **267** | 6.0% | **yes** |
| unqualified `foo()` — no receiver | 231 | 5.2% | n/a (correct as bound) |
| dotted chain `a.b` | 155 | 3.5% | no |
| receiver not recoverable | 125 | 2.8% | no |
| `this` | 12 | 0.3% | yes |
| array/collection index | 11 | 0.2% | no |
| other (string/anon-class receivers) | 15 | 0.3% | yes (literal) |
| **TOTAL** | **4,460** | | |

**Statically inferable: 2,172 (48.7%). Not inferable: 2,288 (51.3%).**

## What the inferable half actually costs

| bucket | rows | what the resolver must do |
| --- | --: | --- |
| `Foo.bar()` — static type name | **1,492** | **cheapest by far.** The receiver is literally a capitalised type name; resolve the member against THAT type only. No symbol table, no flow analysis. |
| `super` | **401** | **already shipped.** `java-super-self-binding-refusal.ts` refuses these. Counted here for completeness, not as new work. |
| simple local / param / field | 267 | needs a per-file symbol table of declared types |
| `this` + literals | 27 | trivial |

So the genuinely new, genuinely cheap population is **1,492 static-type receivers** — a third of all
wrong rows, resolvable by *using the type name the source already wrote*. That is not inference at
all; it is refusing to discard a fact the analyzer had in hand.

Within the 267 simple-name receivers I checked how many are declared **with an explicit type in the
same file**: **129 do, 138 do not** (they are inferred from an expression, a lambda parameter, or a
method return). So even the "local variable" bucket is roughly half recoverable from a single file's
own declarations.

## The direct answer to the framing

**Receiver typing is worth building, but it will not dissolve the wound.** The ceiling is 48.7% of the
wrong rows, and the realistic single-change win is the 1,492 static-type rows (33.5%) — with the 401
`super` rows already handled. The other half needs real expression typing: method-call chains
(`a.b().c()`), fluent builders, and dotted paths, whose receiver type is the RETURN TYPE of another
call. That is a type-inference problem, not a resolver plumbing problem, and no amount of AST walking
recovers it without a type checker.

**Recommendation, in cost order:**
1. **Resolve `Foo.bar()` against `Foo`** — 1,492 rows, no type inference, and it is a bug that the
   resolver discards a written type name. **This is the change I would make.**
2. Leave the 51.3% as a **declared limit**, not an open wound: state that half the residual needs a
   type checker the campaign does not have.
3. The 231 unqualified rows must stay bound as they are — `foo()` inside a method really does mean
   `this.foo()`, and they were never the defect.

## Why this is not a guard

I did not write a guard for these, as instructed. A post-hoc guard would have to re-parse each line to
recover a receiver the resolver already had and discarded — the same information, recovered later and
more expensively. The fix belongs where the receiver is still in hand: at resolution time, when the
callee's `field_expression` is being walked.

## Measurement provenance

| | |
| --- | --- |
| store | `.tmp-java-lane/bb-head/projects/4b7814a7…/brain.db` |
| store-building commit | `72cb62492a5eacb5689b0eccf911de49acb73100` |
| resolved java rows | 289,019 |
| oracle coverage | **2.21%** (6,383 compared, 1,923 ok, 4,460 wrong) |
| corpus | `.corpus2/guava` |

The receiver classification reads source lines from the corpus for the 4,460 oracle-wrong rows only.
It introduces no new measurement of `resolved` and changes no guard.
