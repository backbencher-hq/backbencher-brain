# TS review round 4 — workstream A (analyzer differential + fix wave)

Date: 2026-12-29. Owner: ts-review-a (task-9). Worktree:
`.agents/worktrees/typescript-round4-clean` (branch `typescript-round4-clean-2026-12-29`, from
`8f2ed262d` / main). Scope: `src/ast/real-typescript-analyzer.ts` and
`validation/m14/fixtures/typescript/**`.

Baseline at round-4 start (lead `LEAD-BASELINE.md`, 30-file differential on sample hashes
`c3c40e5566eccc91` / `7253a40d48a3c178`): vue-core MISSING 55 / unexplained 41; element-plus
MISSING 17 / unexplained 41; fixtures 147/0. After the lead's oracle fixes and this pass:
vue-core **MISSING 95 / unexplained 31**; element-plus **MISSING 19 / unexplained 19** on the
current rotation (hashes `8c62a1e668bed11f` / `7b877922881cce01`, tree truth 2039 / 905 — a
different rotation than the lead's pinned sample, so the two baselines are not directly
comparable; the same-sample A/B is the lead's `119f1dc1b`). Fixtures **150 pass / 0 fail**;
`npx tsc --noEmit` clean; `ts-no-regex-count` 0.

| ID | Sev | Area | Issue | Evidence (probe / measurement) | Commit |
|---|---|---|---|---|---|
| TS-A4-002 | P2 | uses / dedupe | **A class/interface field annotation's type mention landed TWICE as `uses`.** `class C { field: Id }` emitted two `uses C -> Id` rows: the main pass's `isTypeReference` row and the declared-type pass's `declaredTypeRole` row, because `alreadyPublished` tracked only `references` targets. Oracle: one `uses C -> Id`. | Probe `scratch/r4-dupclass2.ts` / `r4-dupclass3.ts`: pre-fix `uses:C->Id[TR], uses:C->Id{DTR}`; post-fix `uses:C->Id[TR]` only. Interface member / type alias / module-level annotation keep BOTH labels per the ruling. New fixture `declared-type-uses-dedupe` (exact-count pin + controls). | `82bc9bbb4` |
| TS-A4-001 | P2 | ruling (WONTFIX) | **One-label rule for the declaration-owned surface — RULED NOT A DEFECT.** My probe confirmed the analyzer emits both `references` and `uses` for declaration-owned in-file type mentions and the oracle's old `oneLabelPublishedAsUses` suppressed `references`; the pre-authored fixtures (`type-reference-uses-surfaces`, `type-alias-mentions-own-alias`, `type-alias-refs`, `unnamed-signature-members`) pin the BOTH-rows contract, and `docs/analyzers/typescript.md` scopes the one-label ruling to the function-scoped surface. Lead fixed the oracle (`d04ee326b`: `declarationOwnedTypeSurface`) and reverted the analyzer WIP (`8a79ca1a2`). | Oracle: `script/m14/oracles/typescript-references.ts` `declarationOwnedTypeSurface`; fixtures unchanged; `r4-dup3.ts` after fix: oracle == analyzer (ref+use for interface member / type-alias RHS). | ruled (lead `d04ee326b`); no analyzer change |
| TS-A4-003 | P2 | containment | **Callback-bound object literal lost its `contains` row (TS-R-050).** `it("x", () => { const App = { setup(){ return 1 } } })` derives `contains App -> setup` in the containment oracle (`ctx === "callback"`) and in the JS twin; the TS analyzer dropped it because its containment pass needs the owner to be a published symbol and callback locals are not symbols (round-3 TS-A3-003). The callback-bound binding name is now recorded (`_callbackBoundObjectOwners`) and the containment pass emits its member rows; a plain function-local literal stays edge-less (the oracle derives no edge there). | Probe `scratch/r4-cbobj-oracle.ts` (7 shapes, oracle == analyzer on all); `r4-cbobj-check.ts`. New fixture `callback-bound-literal-containment` (callback arrow + function-expression + function-local control forbid). | `d9415a641` |
| TS-A4-004 | P2 | type references / heritage | **Heritage bases were not type mentions (TS-R-048).** `interface A extends B` published the `extends` edge and no type rows although the oracle derives `references A -> B` AND `uses A -> B` for an in-file base (declaration-owned surface) and `references A -> B` for an imported base; `class C implements I` with IMPORTED `I` derived `references C -> I` while the analyzer emitted nothing (`symbolNames` gates the usage pass). `extractDeclaredTypeRefs` now handles `extends_type_clause` (via `emit`, so the in-file pair + imported reference reproduce the oracle) and `implements_clause` (a `references` row for non-declared bases; in-file bases keep their existing `uses` row only). | Probe `scratch/r4-her6.ts` / `r4-her10.ts`: all four shapes oracle == analyzer after the fix; before, `analyz R: -` for interface extends and imported implements. New fixture `heritage-type-references` pins in-file pair, imported extends ref, imported implements ref, and the in-file-implements forbid. | `ba2046c47` |

## Checked and found NOT analyzer defects (recorded so the residual is not re-filed)

- **TS-R-049 (`useKeydown -> el$`, `treeItems -> el$`)**: oracle artifact. `useKeydown->el$` is
  produced by `declaredNames` including the interface PROPERTY `el$` (`UseKeydownOption`), and the
  destructured parameter `{ el$ }` reads are not a reference to a file declaration; `treeItems -> el$`
  is an expression read of a local parameter. The analyzer emits no row and is right to. Probe
  `scratch/r4-r049c.ts` / `r4-r049f.ts` (`el$` in declaredNames = true, `treeItems` = false).
- **TS-R-051 (`uses setup -> label/style` from destructured props)**: same oracle artifact class —
  the truth resolves the prop NAME through `declaredNames` (interface properties of the props
  interface), not a declaration the expression actually names.
- **Remaining MISSING type rows (`TreeOptionProps -> key`, `AnchorContext -> href`,
  `isValidDatePickType -> datePickTypes`, `rAF -> setTimeout`, `setup -> ref/onMounted/h/...`)**:
  oracle artifacts — `key` is an index-signature NAME (`interface Foo { [key: string]: boolean }`,
  oracle derives `Foo -> key:type`), `href` is a parameter name, `datePickTypes` is an
  `as`-cast left operand (`[...datePickTypes] as string[]`), `rAF -> setTimeout` is a DOM
  GLOBAL read the references oracle puts in a type position, and `setup -> ref/onMounted/...` are
  JSX/imported runtime helper names. Probes `r4-miss1.ts` – `r4-miss4.ts`.
- **`class C extends B` (in-file)** already matched (`references C -> B`); **`extends_clause`**
  is deliberately not given an `emit` case (its base is an expression identifier the main pass
  already mentions, and the oracle derives no `uses` row there).
- **TS-A3-O1 (`new Ns.W().run()` chain)**: still open P3 — `new Ns.W()` local and `extends Ns.W`
  are fixed (round 3), the direct chained call keeps its unresolved receiver; not re-attempted
  this round.
- **TS-A3-O3 (declared-type refs in callback bodies attributed to the callback-local name)**:
  still open P3 (the declared-type pass attributes to the name the source wrote; the oracle cannot
  model a non-symbol local).
- **Performance**: the analyzer's hot paths were not re-profiled this round; the lead's fresh-store
  measurement (element-plus 2,583 files, index 33m22s) is recorded in `LEAD-BASELINE.md`; the
  analyzer's per-file pass structure is unchanged from round 3 (indexed `_symbolIndex`, no O(n²)
  loops added; the `alreadyPublished` scan is one linear pass over this file's own relationships).

## What was checked and found already correct

- Receiver typing / owner channel: enum receiver (round 3), callback element typing, method
  chains, `satisfies` unwrap, qualified type names, static private, type-parameter constraints,
  accessor actor and override pairing — all round-3 fixes remain green (148 fixtures before this
  round's additions).
- Symbol extraction, decorators, JSX/TSX, namespaces, overloads, mapped/conditional types,
  `export =`, `import x = require()`, `satisfies`, `as const` — no new defect found beyond the
  above (probed in `scratch/r4-*.ts`).
- No-regex gate: `bun run script/m14/ts-no-regex-count.ts` → analyzer 0 patterns after every
  commit (a regex literal was introduced once mid-edit and removed before the commit; the gate
  read 0 at each commit).

## Fixtures added this pass (4 new fixtures, each positive + forbid)

| Fixture | Pins |
|---|---|
| `declared-type-uses-dedupe` | one `uses` row per class/interface field type mention; exact-count pin; interface/type-alias controls |
| `callback-bound-literal-containment` | `contains` for callback-bound object literal; function-local control forbidden |
| `heritage-type-references` | interface extends in-file pair + imported reference; imported implements reference; in-file implements forbid |
| (existing fixtures unchanged) | the ruling's both-label pins stay as authored |

## Verification

```
bun run script/m14/run-fixtures.ts --lang typescript   # 150 pass / 0 fail
npx tsc --noEmit                                       # clean
bun run script/m14/ts-no-regex-count.ts                # analyzer 0
bun run script/m14/differential.ts --lang typescript --sample 30 --no-batch
  # vue-core MISSING 95 / unexplained 31 (2.0%)
  # element-plus MISSING 19 / unexplained 19 (2.4%)
```

Commits on `typescript-round4-clean-2026-12-29`: `82bc9bbb4` (TS-A4-002 / TS-R-050 dedupe),
`d9415a641` (TS-A4-003 / TS-R-050 containment), `ba2046c47` (TS-A4-004 / TS-R-048 heritage).
No commits on the old `typescript-round4` branch.
