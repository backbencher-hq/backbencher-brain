# THE BOOM ROUND — final pass on scala, kotlin, swift, groovy

**Owner's instruction, 2026-11-29, verbatim in effect:** *"this is the last time we are working on these
languages, we will never work on them again until someone reports issues — so we either do all the work
now or never, all the doable work."*

**There is no next round.** No lane may defer work to a later pass, because there will not be one. What is
left undone on the day a lane says BOOM is undone permanently, until a community issue reopens it.

## The word

**BOOM = this analyzer and its docs are done.** Saying it means: I have reviewed the whole analyzer, I know
every residual class by name and count, I have exhausted every doable remedy, everything I could not do is
written down with the instrument it would need, and this language is closed. Saying it is a commitment, not
a status. Do not say it to end a turn; say it when the work is genuinely finished.

## The audit — nothing is lost (read this first, it is a fact not a reassurance)

`validation/m14/verification/WORK-LOSS-AUDIT-2026-11-29.md`, run by the Lead before this round:

- **All 57 of the four lanes' commits are on `main`.** No side branch, no worktree, no stash holds lane
  work; the other branches' diffs are *older* copies (deletions), not divergent work.
- **Zero uncommitted work** in the four lanes.
- Instruments, docs, fixtures, review pages and the round ledger are all tracked in HEAD.
- Verified **functionally from HEAD**: fixtures scala 87/87 · kotlin 72/72 · swift 25/25 · groovy 85/85;
  sign-off 11/11 ×4, 0 dead citations, 0 duplicate headings, 0 stale digests.
- One known **attribution** defect (kotlin's type-parameter work sits in an elixir commit) — content
  verified by grep, nothing missing.

⇒ **Commit-to-lane attribution is advisory on this checkout; file contents are the only authority.** Prove
your work by running it from HEAD, never by finding your commit message.

## THIS CHECKOUT IS SHARED WITH 10+ LIVE AGENTS

Rules that exist because other lanes' work must not be lost:

1. **Explicit paths only.** `git add <path> <path>`. **Never** `git add -A`, `git add .`, `git commit -a`.
2. **Never** `git stash`, `git checkout`, `git restore`, `git reset`, `git clean` — not even on your own
   files. To undo your own edit, re-edit the file or use the commit id explicitly.
3. **Never touch** `stash@{0}` (c/dart/rust work, not ours), `.agents/worktrees/*`, `.tools/wt-*`.
4. **A commit may be swept into another lane's message** by a concurrent commit of the shared index. If it
   happens: record it, verify by grep, move on. Do not rewrite history.
5. **Commit after every green unit.** You have been killed 4–6 times each this round; everything that
   survived survived because it was in git.

## Memory discipline (this box is the binding constraint, measured)

15.8 GB total; four whole-population arms took MemAvailable to 370 MB and killed four sessions.

- Bounded arms only: contiguous **≤500-file** chunks, or `--repo=<repo>`. Never a whole-corpus stride.
- **≤2 lanes measuring at once.**
- `2>&1 | tee validation/m14/measurements/<lane>-<what>-2026-11-29.txt`
- Run fixtures/mutants when other lanes are NOT measuring.

## What this round asks of you — the whole analyzer, not just the residual

Every lane already has a residual census for the biggest block. **This round is different: review the
analyzer ENTIRELY.** That means, in this order:

### 1. Component completeness review (do this before touching anything)
Walk the analyzer's own surface and check each thing it *should* publish actually is published, with a
number for each:

- **symbols** — every declaration form the grammar has: top-level, nested, local, anonymous, lambdas,
  destructuring, type aliases, enums (incl. members), sealed/abstract, properties with custom accessors,
  extension declarations, operator forms, companion/static shapes, `init`/`constructor` shapes, parameter
  and type-parameter declarations, imports/exports/reexports.
- **relationships** — every one of the 15 vocabulary values your language can express:
  `calls · uses · contains · imports · exports · references · extends · implements · overrides ·
  instantiates · decorates · renders · mixes_in · part_of · depends`. For each: does your analyzer emit it?
  **How many edges, how many resolved, and is `0 edges` a real absence or a missing emitter?**
  That last question is the one that finds work: a language with `0 decorates` might have no decorators, or
  might have a dead emitter. **Prove which.**
- **metadata** the engine consumes: owner/ownerName, receiver types, `declaredOn`, ranges (line AND
  column), visibility, complexity, generic parameters, modifiers, annotations, doc comments, qualified
  names, `targetExternal`/claims.
- **grammar coverage** — run the grammar audit; every `refs` / `unknown` / `unknownFields` with `unknown>0`
  or `unknownFields>0` is a node shape you are not reading. Name each one and decide: read it, or record
  why not.
- **error recovery** — parse failures on the population. A file that fails to parse and falls back emits
  *successful* fallback edges with confidence 0.4/0.5 (`pool-worker.ts:458/:484`) and `filesFailed: 0`.
  **Measure your fallback rate.** Any lane measuring through `parseFile` over a corpus has this
  contamination and no gate can see it.

### 2. For every gap the review finds: measure, then fix if doable
Order by **rows recoverable × correctness confidence**, cheapest-safe first:

- A **defect** (something the store should hold and does not; a spelling no gate could ever answer; a
  fabricated row) → fix it. These are unambiguous.
- A **claim** (a closed vocabulary the corpus cannot declare) → only with `strict-absent`, a census
  proving the corpus declares none of the names, `extFAIL 0`, edges+resolved **invariant** as the
  acceptance test, a fixture each way, and a mutant proving the list cannot swallow a declared name.
- A **collision** (declared N ways) → only a receiver/owner channel can separate it. **Price it before
  building it**, and check the proof case first (groovy's was 1 of 804 — see below).
- A **floor** (separating information does not exist in a per-file model) → **name it, count it, price the
  instrument that would move it, and stop.** A named floor is a deliverable.

### 3. Re-run every gate and make the docs tell the truth
fixtures · mutants (full suite) · sign-off (11 sections, dead citations, duplicate headings, digest) ·
grammar audit · docs-vs-instrument truth pass. The doc must agree with a fresh run, not with the last
report. Fix the doc when they disagree.

## What four lanes already proved — do not re-derive these

1. **A 100% `overrides` rate is not health.** kotlin: 368 ancestor (15.3%) / 2,037 self-bound (84.7%).
   groovy: **100% self-bound by mechanism** — a resolved bare-leaf row *requires* exactly one declaration
   of that leaf, and that one is the source. scala: 78.4% ancestor because its `exact-in-file` tier matches
   on the SIGNATURE. **Never quote a `resolved` total without saying how much is ancestor-verified.**
2. **`calls` has no analyzer-defect class** in kotlin (Exposed) or scala (cats-effect):
   "declared, single declaration, bind failed" = **ZERO**; 79.6% / 71.95% is *true ambiguity*, and the
   ambiguity is the domain's shape (a fluent DSL / tagless-final library where every call is an extension
   on a common receiver). The separating information is the receiver's **inferred** type, which a per-file
   model cannot supply. That is a floor.
3. **The receiver channel is a measured negative for groovy.** Proof case
   `RestfulResourceMappingSpec.groovy`: **1 of 804** calls edges claimable; the 486 `matchAll` rows are
   bound to a cross-module call with no written type. 62.9% of the residual is not even single-segment
   receivers. **The 65.9% "corpus-declared" figure was never a receiver-typing deficit.** 300 reachable
   rows were refused because a wrong attribution is a false binding.
4. **The owner channel is authoritative in BOTH directions** and can be net-negative: swift measured it
   turning **1,583 resolved rows into unresolved**. A claim is safe because of its STRUCTURE — *it can only
   replace an unresolved row with a verified external one, so it has no direction in which it can displace
   a resolution* — not because of its motivation.
5. **A justification can be correct when written and silently wrong about its branch.** scala's comment
   justified omitting `*` because "`def *` is declared in Char.scala" — true of the METHOD, wrong about the
   POSITION. 230 fabricated rows resulted.
6. **`grep` on a name is not evidence of a declaration** — groovy's hits were file names
   (`SchemaTraverserTest.groovy`), not declarations.
7. **Type parameters.** All four published none until this round. **Probe your own grammar before porting
   another lane's reader:** swift's `type_parameter.childForFieldName("name")` returns THE BOUND (truthy and
   wrong); kotlin's returns null and the bound is a child; groovy's variable is always `child[0]`. A copied
   reader is not a ported one.
8. **"Inert" means no NUMBER changed** — proven by re-measuring and comparing rows, not by asserting it.

## Known fleet-level hazards (recorded, not yours to fix — but do check your exposure)

- `OWNER_CLASS_LIKE = {class, interface, trait, enum}` (`member-owner-resolution.ts:69`) cannot see
  `struct`/`actor`/`extension`. Widening it is a **fleet decision** that re-prices php/dart/python —
  **report your exposure, do not edit the shared file.** Falsifier: `script/m14/tmp/swift-owner-probe.ts`.
- A grammar with an optional keyword before type parameters can lose the whole generic-method path
  **silently**: groovy's `def <T> T id(T x)` mis-parses as a `field_declaration` with **ZERO ERROR nodes**.
  An error-count check cannot catch it — only a structural assert on the node type.
- Fallback contamination: see §1 above.

## The bar for every claim you make

**Not accepted:** "resolved went up" without edges-invariant; a claim without `extFAIL 0`; a fix without a
fixture that fails without it; a mutant whose filter matches nothing (it SURVIVES and proves nothing — this
trap cost three lanes today); a number projected instead of measured; a class called "unclassified".

**Accepted:** a named class with a count; a floor with the instrument it would need; a refused remedy with
the arithmetic that refused it; an honest negative with its A/B; a measured limit where an aggregate number
used to be.

## Closing

When the analyzer is reviewed, every doable remedy is landed, every remaining class is named and counted,
and the docs match a fresh run — say **BOOM** and say what is left, in one line, so the owner knows exactly
what "done" means for this language. Then stop.
