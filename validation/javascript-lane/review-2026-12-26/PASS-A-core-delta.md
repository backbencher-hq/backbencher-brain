# Pass A delta — post-wave-3 state

- **What this file is:** a short delta note for Pass A. `PASS-A-core.md` (Dec 28, baseline
  `96cae558a`, analyzer at 6,273 lines) is the historical review record and is **not** edited or
  superseded here. This note records what changed in `src/ast/real-javascript-analyzer.ts` after
  that baseline and which sentences of `PASS-A-core.md` no longer match HEAD.
- **State at this note:** analyzer `src/ast/real-javascript-analyzer.ts` is 7,003 lines
  (+679 / −91 since the Dec 28 baseline, commit range `6224498ed..HEAD`); the dead
  `src/ast/premerge-js-analyzer.ts` is deleted (JA-005); `validation/m14/fixtures/javascript/`
  holds 117 `.js` fixtures (was 110 at the PASS-A baseline).
- **Method:** diff `6224498ed..HEAD` on the analyzer, read of the current claim pass and receiver
  typing, and direct `analyze()` probes on current HEAD (scratch only, not committed).
- **Not modified:** `PASS-A-core.md`, `JAVASCRIPT-LEDGER.md`, any `src/` file.

## What changed since Dec 28

### 1. Claim pass (`markExternalClaims`, current line 6601)

- **JA-045 — site-scoped shadow test for host globals.** `boundAtSite(md, name)` (line 6620) reads
  the emission site's own `metadata.claimSiteStartIndex` and asks the lexical scope at that offset;
  it is used by the calls arms (bare `:6654`, receiver root `:6670`) and the uses arms (bare `:6728`,
  field root `:6737`). The runtime/test-runner vocabulary and `declaredHere` keep the FILE-WIDE
  refusal, deliberately. `claimSiteStartIndex` is written on emits at calls `:4177`, uses
  `callReceiver` `:5594`, chain root `:5681`, segment `receiverRoot` `:5759`, bare read `:5942`,
  template interpolation `:6013`.
- **JA-046 / JA-068 — `builtin-owner-member`.** The calls arm (`:6701-6719`) and the uses arm
  (`:6739-6757`) claim a member of a receiver whose `metadata.owner` is a cited builtin
  (`isJsBuiltin` + `jsBuiltinHasMember`), with `ownerEvidence` in
  `{new, factory-return, cast, jsdoc, assignment}` and the guard
  `!declaredHere.has(ownerName) && !bound.has(ownerName)` (a same-file `class Map {}` refuses it).
  The file-wide `bound` refusal is still used for the owner name here (only the host-global arms
  moved to site scope).
- **Vocabulary.** `HOST_GLOBALS` is now 126 cited entries (header comment at `:6575`), including the
  native Error constructors, `Function`, and the worker/WindowOrWorkerGlobalScope bare globals
  (`self`, `addEventListener`, `postMessage`, `importScripts`, …). The external-claim header at
  `:6575-6594` was updated; the module-namespace arm (`:6791`) and the `extends`/`references`/
  `instantiates` host-global arms (`:6798-6806`) are otherwise unchanged.

### 2. Receiver typing

- **New evidence values in the `ReceiverEvidence` union (`:1256`):** the union now has nine values:
  `new, assignment, this, jsdoc, class-static, this-alias, cast, factory-return, object-literal`.
  `factory-return` (`:3575-3732`, `:3786`) types `const a = makeThing()` from a same-file,
  program-scope, single-`return new X()` factory; `object-literal` (`:3792`) types a binding to an
  object literal and its `this.m()` (`enclosingThisClass` object-literal arm at `:3977-3988`).
  These are JA-029/JA-030 and are the two evidence values the old evidence block did not list.
- **JA-031** default-parameter `new` (`:3796-3808`), **JA-A17** static vs instance field slots
  (`isStaticSiteAt` `:3560`, `fieldKey(..., isStatic)` `:3911`, `fieldAt(..., isStatic)` `:3940`),
  **JA-A05** direct `@param` receiver (`receiverTypes.jsdocParamAt` at `:3948`, wired in both
  identifier-receiver arms `:4235` and `:5737`), **JA-A07** arrow/class-field `this`-alias.
- **JA-003 / JA-A02 — class-expression `this.m()`** is still left unowned/withdrawn BY THE
  ANALYZER, and the comment at `:3989-3998` records why: emitting `owner: <binding>` was measured to
  bind a call inside a rival same-name class. The PASS-A row's outcome is store-side (the identity
  channel in `member-owner-resolution.ts`), not an analyzer emission, and the analyzer deliberately
  refuses the binding-owner emission until the store can verify a binding identity.
- `classMemberOwnerAt` (line 800) now falls back to `bindingNameAbove` for a class expression, which
  is what makes class-expression fields reachable (JA-A03).
- `enclosingThisClass` (`:3966`) now stops at object-literal methods (returning the literal's
  binding) and at any class expression (returns null), and no longer gives a nested class the outer
  class's `this`.

### 3. Receiver references

- **JA-065** `new ns.Thing()` / `new this.Thing()` / `new Backbone.Model()`: the `instantiates` row
  (`:4345-4374`) carries `calleeExpression` + `javascriptUnresolvedReceiver: true` +
  `bindReason: "receiver-type-unknown"` for a member-expression constructor; a bare `new Thing()` is
  unchanged.
- **JA-066** `v instanceof ns.Thing`: the `references` row (`:5375-5392`) stamps the same
  unresolved-receiver evidence for a member-expression right operand.
- **JA-004** JSX member tags: the `renders` arm (`:4383-4422`) publishes the written tag for
  `<Foo.Bar/>` / `<A.B.C/>` (first segment capitalized); member-expression tags are no longer
  dropped to nothing.

### 4. Structure, perf and other changes

- `detectsJsx` was removed; JSX detection is folded into the main symbol walk (`:1385-1395`,
  JA-043). `JSX Components`/`React` metadata is still derived at `:3012`.
- `innermostScopeAt` (`:6434`) is a memoized sorted-scope index replacing the linear scan per
  `resolveBindingScope` lookup; `classBaseByName` (`:3874-3900`) memoizes the class→base walk.
- Object-literal function-property members `{ fetchUser: async () => 1 }` publish a `Method` owned
  by the literal binding (`:2116-2150`, JA-042); a `this.x =` inside a nested non-arrow function is
  no longer collected as a class member (JA-061, `:2211`); class-expression constructor-assigned
  members are published (JA-059).
- All other PASS-A findings that the ledger records as FIXED (JA-A01, JA-A04, JA-A07, JA-A08,
  JA-A09, JA-A10, JA-A11, JA-A13, JA-A14, JA-A15, JA-A16, JA-A17) were re-probed on current HEAD and
  behave as the ledger describes.

## Stale sentences in `PASS-A-core.md` (list only — not edited)

Line numbers below are lines of `PASS-A-core.md` as committed.

- **Line 4** — "`src/ast/real-javascript-analyzer.ts` (6,273 lines)" and every `:line` anchor in
  the findings table (e.g. JA-A01 `:3495-3507`, JA-A02 `:3495-3501`, JA-A03 `:765-784`/`:3453`,
  JA-A05 `:3319-3340`) address the old 6,273-line file. On HEAD the same functions sit at
  `enclosingThisClass :3966`, `extractCallRelationships :4012`, `extractExportRelationships :4435`,
  `extractDecoratorRelationships :4697`, `extractInstanceofRefs :5280`,
  `collectFieldAccessUses :5407`, `collectBindingModel :6050`, `markExternalClaims :6601`,
  `classMemberOwnerAt :800`. The row text also describes code that is now fixed, without a state
  column.
- **Lines 8-9** — baseline "`npx tsx script/m14/run-fixtures.ts --lang javascript` → `110 pass / 0
  fail`". Current `validation/m14/fixtures/javascript/` contains **117** `.js` fixtures (ledger
  records 117/0 after JA-068). The analyzer header at `:39` still says "110 fixtures", so both the
  review note and the code header are behind the fixture directory.
- **JA-A15 row (line 34)** — quotes the header as saying "`implements` is RULED OUT — JavaScript has
  no implements clause". The HEAD header (`:24-26`) now says `implements` has no CLAUSE but IS
  emitted from JSDoc `@implements` and the Flow `implements_clause`; the quoted sentence no longer
  exists.
- **JA-A16 row (line 35)** — "`ReceiverEvidence` is documented as 'the four forms …' but the type
  and emitters use seven values … `docs/analyzers/javascript.md:59` likewise lists only four". The
  type now has **nine** values (`:1256`); the evidence block at `:972` says "eight forms" and lists
  eight (missing `object-literal`); `docs/analyzers/javascript.md:59` lists seven
  (`new, assignment, this, jsdoc, class-static, this-alias, cast`) and omits `factory-return` and
  `object-literal`. The row's "four" and "seven" are both older than HEAD.
- **JA-A02 row (line 21) and the Notes section (lines 77-79)** — the row says `this.m()` in a class
  expression is "declared untypable and withdrawn … even though its members are already published
  with ownerName `K`" and recommends resolving the binding name in the analyzer; the Notes say "The
  fix should use that same binding identity." On HEAD the analyzer still refuses that emission by
  design (comment `:3989-3998`: the measured rival-class wrong edge), and the fix landed store-side
  via the identity channel. The row reads as an open analyzer defect and its suggested fix is not
  the fix that shipped.
- **JA-A06 row (line 25)** — presents `super.m()`/`super.x` as a P2 to add an analyzer owner arm;
  the ledger records WONTFIX — verified end-to-end that the store's `super.` channel resolves it.
- **JA-A12 row (line 30)** — presents `Object.create` prototype inheritance as a P2 to add an
  `extends` edge; the ledger records WONTFIX (design; no corpus shape — the one lodash occurrence
  is `Object.create(null)`).
- **JA-A13..JA-A17 rows (lines 32-36) and JA-A01/A04/A07/A08/A09/A10/A11 rows** — all are fixed
  per the ledger, but the table has no state column, so a reader of `PASS-A-core.md` alone sees them
  in present tense as open defects.
- **"Verified clean" list (lines 40-71)** — written against the old file; the probes still pass on
  HEAD, but the list does not mention the new evidence values (`factory-return`, `object-literal`),
  the site-scoped `claimSiteStartIndex` rule, or the member-expression receiver withdrawals.

## Current truth gaps worth a follow-up (not edited here)

- Analyzer header `:35` lists six `ownerEvidence` values; the type at `:1256` has nine.
  Evidence block `:972` says "eight forms"; type has nine (`object-literal` absent from the list).
  `docs/analyzers/javascript.md:59` lists seven. Three places, three different sets.
- Analyzer header `:39` says "110 fixtures"; the directory has 117 `.js` fixtures.
- `PASS-A-core.md` has no per-row state column, so without the ledger its table reads as current
  status.

## Candidate fixtures that pin the delta

- `host-global-claims` (ledger) pins JA-045 positive + shadow controls.
- `member-constructor-receiver` and `instanceof-member-receiver` pin JA-065/JA-066.
- `builtin-owner-jsdoc-claim` pins JA-068; `object-literal-receiver` / `factory-return-receiver`
  pin the `object-literal` / `factory-return` evidence values.
- Suggested for the remaining doc nits: no fixture needed; the evidence-set and fixture-count
  sentences are comment/doc checks.
