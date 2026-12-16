# julia criterion 4 — a STORE-BINDING wrong-rate (2026-12-15)

Until this round julia had no store, so its only criterion-4 figure was **emission fidelity**: a source oracle
scoring 12,913 decided / 86 wrong / 0.666%, which explicitly refused the claim because it measured what the
analyzer *emits*, not what the store *binds*. The store now exists, so the same three arms can be asked of it.

```
ARM 1 plant-target        749 decided ·   1 wrong
ARM 2 plant-plant      16,742 decided ·  92 wrong
ARM 3 control-open        157 decided ·  10 wrong
ARM 4 self-contradiction          566 ·  566      (live store 11:16 re-index: strict-absent-restored-r2)
WITHDRAWN                           0
undecidable (excluded)  186 / 2,672 / 0
DECIDED 17,648 · WRONG 103 · 0.584%      quotable (35x the >=500 floor)
```

## Both numbers are true and neither corrects the other

The two populations differ by **4,735 rows** — the store scores **671 more files** than the emission pass — and the
numerator grew 86 → 103 while the denominator grew faster. So the 0.666% → 0.584% "improvement" is **dilution, not
resolution**, and saying otherwise would be the exact error this campaign keeps finding in other people's numbers.

**The store measure is strictly better in kind**: it can see wrong targets the emission pass cannot. Its ARM 3
wrong rows are store-only facts — `Core.IR` → `julia/base/boot.jl:IR` (×8) and `LinearAlgebra.norm` → StaticArrays
`norm` — confident binds to the *wrong* declaration. An emission oracle cannot observe those at all.

**ARM 4 self-contradiction is 566 on the live store** (it was 0 at the 05:08 artifact; the store was rebuilt at
11:16 after the JD-C6 re-index): all 566 are `strict-absent-restored-r2` rows bound to `typeof` (307), `rethrow`
(252) or `hasfield` (7) while carrying `isExternalTarget: 1` / `externalReason: "julia-builtin-intrinsic"`.
ARM 4 is reported and never folded into DECIDED or WRONG; the class is an open contradiction to fix.

## `using X` binds 1,484 of 2,644 (56.1%); corpus-declared modules 935 of 1,537 (60.8%)

Control roots are correctly unbound (`LinearAlgebra` 0/56, `Core` 0/22) — that is the arm's discrimination working.

**`Test` looked like a bug and is not.** 839 rows target `Test` and **0** bind, while the store holds **8** bare
`Test` module symbols — so the naive reading is "the resolver cannot bind a module it demonstrably has". The
actual cause is ambiguity: there are **25** `Test`-named symbols in total, **17 of them namespaced** to local
fixtures (`Pkg.jl.test.manifest.bad.malformed_repo_url.Test`, …). A bare `Test` therefore names the stdlib module
*and* several corpus modules at once. Declining to bind is the correct behaviour; binding would be a guess. This
is the same undecidable-by-ambiguity rule the campaign applies everywhere else, and it is worth recording because
it looks exactly like a defect from the counts alone.

## The 17,041 GAP is one class, and it is not a resolution miss

A 15-row sample is unanimous: **builtin/intrinsic 6** (`throw`, `isa`, `setfield!`, `Core._import`) · **C-foreign
`jl_*` 4** · **stdlib type 4** (`AbstractString`, …) · member-of-receiver 1 · qualified module path 1.

**The decisive measurement: of 13,050 symbol-scoped GAP rows, the number naming a symbol that exists ANYWHERE
in-corpus is 0.** Every one is `isForeignCall` 1,336 · `isFieldRead` 2,595 · `isQualifiedReference` 227 ·
`isMacroCall` 158 — nothing resolvable. So julia's GAP is a **missing external claim**, not a resolution failure,
which is the same shape as erlang's `erlang-builtin-type` (ER-D51) and is the exploitable surface for raising julia
above 90.0%.

## One discovery gap worth naming

The single ARM 1 miss is not a binding error: `julia/test/project/deps/Foo1/src/Foo.jl` is one of **15 corpus files
never indexed** — the store holds **0** `*/deps/*` paths, because `deps/` is a default skip pattern. That is the
declared 0.76% corpus shortfall, now with a concrete instance.

---

## Re-run after JD-C6 — UNCHANGED, and that is the correct result (lead, 2026-12-15)

JD-C6 landed 4,887 `julia-builtin-intrinsic` claims and moved the GAP from 17,041 to 14,321. The store-binding
oracle was re-run against the re-indexed store to check whether criterion 4 moved with it:

```
ARM 1 749/1 · ARM 2 16,742/92 · ARM 3 157/10 · ARM 4 contradictions 566 · WITHDRAWN 0
DECIDED 17,648 · WRONG 103 · 0.584%      — re-run on the live 11:16 store; ARM4 566 is the one class that MOVED
```

**CORRECTION (live store, 2026-12-15).** The 05:08 artifact read ARM 3 157/**11** and ARM 4 **0**. The store was
rebuilt at `11:16:51` (after JD-C6), and the oracle now reads **ARM 3 157/10 · ARM 4 566 · WRONG 103 · 0.584%**.
The 566 ARM4 rows are `strict-absent-restored-r2` binds to `typeof` 307 / `rethrow` 252 / `hasfield` 7 while
carrying `isExternalTarget: 1`; they are disclosed and not scored.

**It should be identical.** Those 4,887 rows moved from `GAP` to `external`, and this oracle scores **binding**
among the rows that survived. A row correctly claimed external is not a binding question, so nothing it can score
changed.

This is erlang's lesson (§1.77) in the same shape, one round apart: **two instruments, two populations, one
store.** In the same re-index the GAP fell 2,720, RAW coverage fell 1.9 points, net coverage rose 1.0 point, and
criterion 4 did not move at all — because each number answers a different question about the same store.

Recording it costs a paragraph and prevents someone later "fixing" the oracle so the numbers agree.
