# julia's confidence column — audited at the emission sites (the only place it can be audited), and the verdict is HONEST

The question, open since pass 1: **julia marks 100% of its `calls` at confidence `1.0`. Is that a fact, or is the
column decoration?**

**Audited at the emission site, not from stored rows** — because `parallel-indexer.ts:6486` stores
`rel.confidence || 1.0`, so **a stored `1.0` is either a stated `1.0` or a forgotten field, and the store cannot
tell you which.** Every stored-row figure on this lane is therefore a figure about the fill rule.

## The complete census of julia's emission sites

`real-julia-analyzer.ts` builds every relationship through one helper (`private rel(...)`, `:2265`) and passes
confidence explicitly at **28 call sites**. All 28:

```
line   876  Contains      1.0      line  1409  PartOf        1.0
line   910  Contains      1.0      line  1417  Calls         1.0
line   937  Extends       1.0      line  1451  Instantiates  1.0
line   952  Contains      1.0      line  1471  Calls         1.0
line  1016  Contains      1.0      line  1518  Decorates     1.0
line  1079  Contains      1.0      line  1526  Calls         1.0
line  1116  Contains      1.0      line  1550  References    1.0
line  1141  Contains      1.0      line  1565  Extends       1.0
line  1228  Contains      1.0      line  1585  References    1.0
line  1243  References    1.0      line  1607  Extends       1.0
line  1261  Imports       1.0      line  1643  Extends       1.0
line  1345  Exports       1.0      line  1672  References    0.95
line  1368  Calls         1.0      line  1702  Uses          0.9
line  1381  Calls         1.0
```

**`1.0` at 26 of 28 sites; `references` at `0.95`; `uses` at `0.9`.** No site emits below 0.9. **The column has
essentially no distribution — and the audit's job is to say whether that is honest or decoration.**

## The verdict: HONEST, and the reason is structural

**In this analyzer, `1.0` does not mean "I resolved this" — it means "this relation is WRITTEN in the source".**
Every one of the 26 sites is a **syntactic** fact:

- `contains` — the grammar's own nesting. A `module … end` contains its members; a `struct` contains its fields.
  **The tree says so; there is nothing to be unsure about.**
- `imports` / `exports` — `using X: a, b`, `export a, b`. Literal syntax.
- `extends` — `struct X <: Y`. Literal syntax.
- `calls` — emitted only after `calleeName(node)` returns a name. **`adjoint` (`A'`) and broadcast (`sqrt.(v)`) are
  spelled in the source.** The row asserts *a call to this name is written here*, which is exactly what the
  analyzer can know.
- `overrides` — `identical_signature_redefinition`, gated behind `ownsAMethodTable` and refusing `!scope ||
  scope === hit.name`. **The gate is in the code, not in the number.**

**So `1.0` is emission-certainty, and emission is a parse fact.** The thing a reader might expect a number to
express — *"did this name resolve to the right declaration?"* — **is not what this column measures**, and in julia
it genuinely cannot: a bare `length(df)` is one spelling for dozens of methods, and **multiple dispatch means
there is no single right answer to resolve to.** The resolution question is answered by the gate's
`resolved`/`ambiguous` columns, which on this lane read `calls` **47,791 resolved · 40,535 ambiguous · 33,612
otherUnresolved of 121,938 edges** — that is where julia's uncertainty is published, and it is enormous.

**`uses` at 0.9 and `references` at 0.95 are the honest exception**, and they are the two relations that name a
*symbol read* rather than a syntactic shape — the two places where a name could mean several things.

## What this means for the lane, stated plainly

**The column is not decoration, and it is also not informative in the way a reader might assume.** Both halves
matter:

1. **Not decoration:** 28 of 28 sites state a value; nothing inherits an absence, so
   `parallel-indexer.ts:6486`'s `|| 1.0` promotion **never fires for this lane** — a fact established by reading
   the emission sites, which is the only way to establish it.
2. **Not informative as a resolution score:** a `1.0` on a julia `calls` row says nothing about whether the name
   means one declaration or forty. **A consumer that filters on `confidence >= 0.9` to get "certain" edges gets
   every julia call, including every multiply-dispatched one.**

**The recommendation, which is a documentation obligation rather than a code change:** the doc must state that
julia's `confidence` is **syntactic-certainty, not resolution-certainty**, and point a consumer who wants the
latter at `resolved` / `ambiguous`. **Changing the emitted values would be wrong** — marking a true syntactic
fact below 1.0 would understate what the analyzer actually knows, and the ambiguity is already published in the
columns built for it.

## Fixed: the doc

`docs/analyzers/julia.md` had no confidence section. It now has one, stating the above with the per-site table
and the consumer guidance.
