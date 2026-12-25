# External review — the three findings, repaired and verified (2026-12-25)

A fresh reviewer ran the shipped product on an untuned project and reported:

1. **Recall** — calls through an imported namespace or default-export object were not resolved
   (`utils.isFunction(x)` style: 1 of 161 in TypeScript; default / namespace / aliased imports missed).
2. **Wrong edges** — common method names bound by bare name to unrelated project classes
   (Java `list.add()`, `collection.get()`, `.getName()`, `.toString()`; Python `dict.get()`, `.items()`).
3. **Gaps still not declared** — `bb_impact` on `foo` returned "2 callers" with no mention of
   unresolved sites named `foo`.

All three are fixed in commit `4f20a5684`; the gate is `script/m14/verify-review-recall-and-gaps.ts`
(15/15 PASS). Everything was verified through the real pipeline and through the built `bin/bb`
binary (`npx tsup` was run; `dist/` is gitignored and rebuilt locally).

## 1. Recall — namespace / default / CommonJS member calls

**The defect.** The analyzers record an unknown-type receiver as `withdrawn-unproven-receiver`
(correct: the receiver's type is unknown), and the module-member planner that DOES have the proof —
`src/ast/binding-resolution.ts` — was never wired into any pipeline. On top of that, the TypeScript
import emitter carried no `declaredKind`, so the planner could not tell a namespace binding from a
named one.

**Fixes:**
- `src/ast/binding-resolution.ts` — new member routes `import-default-member` and
  `import-require-member` beside the existing `import-namespace` route; new `languages` scope;
  bind now records `bindingBasis` and clears the withdrawal policy.
- `src/ast/build-binding-index.ts` — classify a namespace binding from the whole-module target
  (`\0<module>:*` / `localBinding`), and a CommonJS `require` binding from `isRequire`.
- `src/ast/real-typescript-analyzer.ts` — import edges now emit `declaredKind` (`namespace` /
  `default` / `named`) and `declaredName`.
- `src/ast/parallel-indexer.ts` — `buildBindingIndex` + `resolveImportBoundTargets` wired into
  `runPostProcessing` (JavaScript/TypeScript scope).

**Before / after (fixture, built binary):**

| call | before | after |
|---|---|---|
| `ns.isFunction(x)` (TS namespace import) | unbound (`withdrawn-unproven-receiver`) | `utils.ts:isFunction`, basis `import-namespace` |
| `utils.isFunction(x)` (TS default export) | unbound | `utils.ts:isFunction`, basis `import-default-member` |
| `isFn(x)` (TS aliased named import) | unbound | `utils.ts:isFunction`, basis `import-alias` |
| `ns.isFunction(x)` / `utils.isFunction(x)` / `req.isFunction(x)` (JS) | unbound | `utils.js:isFunction` / `utils.js:isFunction` / `legacy.js:isFunction` |

## 2. Wrong edges — unknown-receiver member calls

**The fix:** `src/ast/member-call-name-only-refusal.ts` applied to Java and Python in the pipeline.
A `calls` row whose callee has a receiver chain (`javaCallExpression` / `qualified`) and whose
binding came from a name arm, with no proven `owner` / `receiverType` / `ownerIdentity`, is
downgraded to a candidate: `bindingBasis: "name-only"`, `nameOnlyCandidate: 1`, `evidenceClass:
"inferred"`, `confidence <= 0.5` (the declaration is kept — not deleted — so a later pass with
receiver evidence can upgrade it). Proven bases (`import-*`, `owner-member`, structural) are left
alone.

**After on the fixtures:** Python `x.add()` and Java `a.copy().add("x")` are `name-only` candidates
(conf 0.5, tier `inferred`); in `bb_impact` they count as `nameOnlyCandidates`, and the caller row
renders with `tier: "inferred"`, `confidence: 0.5`.

## 3. Unresolved inbound sites declared on every `bb_impact` answer

`computeImpact` now publishes `unresolvedIncoming: { unboundByName, nameOnlyCandidates, note }` on
EVERY answer (not only an empty one; `absenceDeclaration` still explains an empty set), and the
`bb_impact` handler forwards it; `docs/tools/bb_impact.md` documents it.

Measured through `bin/bb tool bb_impact --args '{"symbol":"foo"}'` on a fixture with 2 bound
callers and 2 unresolved sites named `foo`:

```
summary.shownCount: 2
summary.unresolvedIncoming: {
  unboundByName: 2,
  nameOnlyCandidates: 0,
  note: "the answer above counts BOUND dependents only. 2 stored relationship row(s) name \"foo\"
         as their target and are UNBOUND ... A caller count without these is a floor, not a total."
}
```

## Verification runs

- `npx tsx script/m14/verify-review-recall-and-gaps.ts` — **15 of 15 PASS**.
- `npx tsx script/m26/verify-impact-mode.ts` — W5 VERIFIED (30/30, 20/20 mutants).
- `npx tsx script/m28/verify-mcp-tools.ts` — T1 VERIFIED (28/28, 2/2 mutants).
- `npx tsx script/m48/verify-p1-impact-unity.ts` — PASS (67 passed, 6 negatives).
- `npx tsx script/m14/verify-js-binding-resolution.ts` — 43/46 (was 31/46 failing before the wire;
  the 3 remaining failures B6/B7/B16 are pre-existing and unrelated to these changes).
