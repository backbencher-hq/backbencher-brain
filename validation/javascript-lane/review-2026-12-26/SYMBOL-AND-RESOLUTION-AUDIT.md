# SYMBOL-AND-RESOLUTION-AUDIT — JavaScript lane (task-6, 2026-12-27)

Worktree: `/home/ishaq2321/mcp/backbencher-brain/.agents/worktrees/javascript-review-2026-12-26`
(branch `javascript-review-2026-12-26`). Corpus: `.tmp-audit/corpus/lodash` (55 JS files, 6.0 MB,
lodash 4.x checkout incl. `dist/lodash.js` 546 KB and `vendor/` test assets); svelte corpus
(`/home/ishaq2321/bb_tests/repositories/svelte`, 3,382 JS files) used for the symbol-gap probe
counts only.

Tools/probes (all under `.tmp-probe/`, untracked): `symcensus.mts`, `symgap.mts`, `paircensus.mts`,
`pairsamples.mts`, `objprops.mts`, `pairfixture.mts`, `index-proj15.mts`, `audit-run.mts`,
`nodisp*.mts`, `siteclaim.mts`, `perf.mts`, `perf2.mts`, `perf-jsx.mts`, `pairprobe.mts`.

---

## 1. Symbol census (lodash, 55 files, direct `analyze()`)

Before this round: **2,137 symbols** — `function 2064, method 34, variable 5, constant 34`.
No class/enum/interface symbols: lodash is ES5 (no `class` declarations).

After the JA-042 pair fix: **3,372 symbols** — `function 2064, method 1269, variable 5,
constant 34` (+1,235 object-literal function properties).

Construct-by-construct census (probe `symgap.mts`; each line = the symbols the analyzer emits):

| construct | emitted? | note |
|---|---|---|
| module-scope `function` / `const` / `let` / `var` | ✅ | `function` kind for function values (arrow/expr/generator), constant/variable otherwise |
| module-scope destructuring `const { a, b: c, d = 4 }` / `const [e, ...rest]` | ✅ | 5 bindings published, each at its own name range |
| nested object-literal destructuring / local bindings | — | not symbols by contract (module-scope only; proven by `symgap.mts`) |
| object-literal shorthand method `{ run() {} }` | ✅ | Method, `ownerName` = literal's binding |
| **object-literal function property `{ fetchUser: async () => 1 }` / `{ save: function(){} }`** | **was ✗ → ✅ fixed (JA-042)** | +1,235 symbols on lodash; `api.fetchUser()` / `api.save()` now resolve (probe `index-proj15.mts`: all three bound, `basis: owner-member`) |
| object-literal data value `{ value: 42 }` | — | correctly not a symbol (no function member) |
| object-literal computed key `[k]: () => 1` / `[Symbol.iterator]: …` | ✅ when name-shaped | same `publishedKeyName` rule as the shorthand form; hyphenated/hyphenated string keys publish nothing |
| class fields (public/private `#x`) incl. arrow fields | ✅ | Property, `#` kept in the declared spelling (`#priv`), like the private-method contract |
| class get/set accessors | ✅ | Property + `metadata.isAccessor` + `accessorKind`; the pair is two symbols (accessor slots) |
| class computed method key `[Symbol.iterator]()` | ✅ | publishes `Symbol.iterator` (brackets dropped, documented) |
| class expression members (`const K = class { m(){} }`) | ✅ | ownerName = binding (`K`), bound by X11 via `containerOwnerName` |
| static block (`static { … }`) | ✅ (statement-level, not a symbol) | its calls are attributed to the enclosing class (`resolveCurrent` `class_declaration` arm) |
| JSX component functions `const App = () => …` | ✅ | Function symbol; JSX usage emits `renders` |
| default params / rest / catch params | — | parameters, not symbols (contract); default param receivers are typed (`assignment_pattern`, JA-031) |
| import bindings (`import { x }`, `import * as ns`) | — | imports, not symbols (documented CJS/ESM contract; `require` bindings also refused — JA-A13) |
| JSDoc `@typedef/@callback/@enum/@interface` | ✅ | 4 TypeAlias/Enum/Interface symbols from comments (`extractJsdocDeclarationSymbols`) |
| `exports.x = function(){}` / `module.exports = { baz, qux(){} }` | ✅ | exports rows + symbols (`baz` function, `qux` method) |
| assignment-bound function `let f; f = () => 1` | — | stays a Variable `f`; the arrow is not a symbol (not module-scope declarator) |
| `class`-expression own name (`const Named = class Inner`) | — | binding is the identity (`Named`) — X11/JD4, deliberate |
| catch-param-only file (`try {} catch (err) {}`) | — | no module-scope symbols if there is no declaration; catch param is not a symbol by contract |

**Finding JA-042 (fixed, committed as c4d6dae60).** The only symbol gap on the lodash corpus is the object-literal
property-form function member. ~1,244 function-valued `pair` members exist across the 55 lodash
files (1,235 publish; the rest are non-name keys, non-program-scope literals, or duplicate slots);
the svelte 3,382-file corpus has only 242, of which 59 are owner-bound. The fix publishes a
`pair` whose value is an arrow/function/generator as a `Method` owned by the literal's binding —
the same identity the shorthand `method_definition` uses — so the JA-030 `object-literal` receiver
channel (`owner: "api"`) has a member to bind. `metadata.isObjectLiteralPair` tells the form apart.
Key names go through the shared `publishedKeyName` (new helper; `publishedMemberName` now delegates
to it) so the three spellings cannot disagree. Non-function values and non-name keys publish nothing.
Fixture `javascript/object-literal-pair-members`; JS fixtures 114/0.

### 1.1 Differential consequence (oracle gap, recorded for the lead)

Running `bun run script/m14/differential.ts --lang javascript --repo lodash --sample 60 --no-batch`:

| | analyzer edges | unexplained |
|---|---|---|
| before JA-043 / pair change | 24,112 | **0** |
| after pair change (+1,235 methods, +~66 contains) | 24,179 | **66**, all `unexplained-by-label: contains` |

The differential's JS `contains` oracle (`deriveJavaScriptEdges`, `script/m14/differential.ts:7092`)
derives containment ONLY from `method_definition` / `field_definition`. It has no `pair` arm, so
the 66 new `pair`-member `contains` rows are truth-less. The oracle is master-owned
(`script/m14/differential.ts`) and outside this task's write scope, so it was NOT patched here.
Suggested one-line oracle addition (mirror of `7092`): a `pair` whose value is a
function_expression/arrow_function/generator_function and whose parent object is nameable
(`jsContainerIsNameable(n)`) pushes `contains` for its key text. Until then, a scoped differential
run on lodash reads unexplained 66 (0.3%). No other label moved (MISSING=0, heuristic=0).

---

## 2. Unresolved / ambiguous relationship census (lodash index, `indexProjectParallel`)

Measured on the rebuilt lodash project (55 files; `.tmp-probe/audit-run.mts` against
`.tmp-audit/home/.bb/projects/js-audit-lodash-*`) — matches the lead's numbers:

| type | total | bound | unbound |
|---|---|---|---|
| calls | 29,906 | 277 | 29,629 |
| uses | 22,073 | 93 | 21,980 |
| contains | 2,078 | 2,078 | 0 |
| instantiates | 750 | 8 | 742 |
| imports | 109 | 1 | 108 |
| references | 93 | 5 | 88 |
| exports | 31 | 12 | 19 |

Unbound `calls`/`uses` by metadata cause (`bindReason`/`externalReason`):

| cause | count |
|---|---|
| calls·receiver-type-unknown | 21,964 |
| uses·terminal-local-binding | 17,536 |
| calls·terminal-local-binding | 4,214 |
| uses·receiver-type-unknown | 2,615 |
| calls·owner-member | 1,235 |
| calls·(no disposition) | **1,172** |
| uses·claimed-key-promoted | 727 |
| calls·receiver-not-typable | 681 |
| uses·(no disposition) | 386 |
| instantiates·terminal-local-binding | 381 |
| instantiates·(no disposition) | 361 |
| uses·owner-member | 291 |
| calls·host-global-bare | 290 |
| uses·host-global-bare | 215 |
| uses·host-global-receiver | 90 |
| uses·imported-from-external-module | 56 |
| references·terminal-local-binding | 46 |
| imports·module-namespace / imports·(none) | 44 / 44 |
| calls·host-global-receiver | 39 |
| references·(none) | 36 |
| uses·node-runtime-global | 33 |
| calls·refused-production-to-test-declaration | 22 |
| imports·remote-action-ref | 20 |
| exports·(none) | 19 |

**Reading.**
- `receiver-type-unknown` (21,964 calls) is dominated by QUnit/assert/lodashStable test-suite
  globals (member-call receivers in test files) — the type is genuinely not stated; these stay
  withdrawn by design.
- `terminal-local-binding` (17,536 uses) is the store's collapse of local-binding reads that have
  no in-file declaration to bind — a store-side bucket, not an analyzer omission.
- `owner-member` (1,235 calls): Backbone `Model.on/set/get` etc. whose owners are the vendor
  corpus's classes (collections/views not in the index); the analyzer emitted correct owner
  metadata, the member declaration simply lives in a file not in the project scope.
- `(no disposition)` **1,172 calls** — this is the only bucket the analyzer can still improve.
  Shape breakdown (`.tmp-probe/nodisp4/5.mts`): **all 1,172 are bare callees with no claim and no
  withdrawal reason**. Top names: `$` 87, `DIV` 67, `SPAN` 59, `domplate` 53, `hasClass` 52,
  `setTimeout` 50, `bindFixed` 45, `bind` 43, `$STR` 41, `getAncestorByClass` 37, `removeEvent` 31,
  `removeClass` 28, `TD` 28, `$$` 27, `setClass` 25, `cancelEvent` 24, `dispatch` 23, `TAG` 22,
  `FOR` 20, `getChildByClass` 20, `instanceOf` 18, `openNewTab` 17, `TR` 17, `TABLE` 16,
  `TBODY` 16. Nearly all are the vendored `vendor/firebug-lite/` bundle's own project functions
  (they are declared inside the vendor file but the project scope dropped them at the file
  boundary — the file-level local-binding contract), plus 50 `setTimeout` in `test/test.js`
  (see below). Bare vendor DOM helpers (`DIV`, `SPAN`, `domplate`, `$STR`) are Firebug's own
  template objects, NOT platform names: **they are correctly unclaimed** — adding them to the
  closed citation list would violate the closed-list rule (they are not documented platform
  globals). `Object.create`/`Object.assign` etc. and `setTimeout` ARE in the cited lists.

  **What blocks the `setTimeout` claims:** `markExternalClaims` refuses a claim when the target
  name is in the FILE-WIDE bound-name set (`bindingModel.allNames`). `test/test.js` declares
  `setTimeout` in one QUnit test's `var setTimeout = root.setTimeout` (line ~4886); that one local
  binds the name for the whole 23,000-line file, so 50 `setTimeout(...)` calls elsewhere in it get
  no claim. Measured with a SITE-scoped test (`.tmp-probe/siteclaim.mts`): **96** currently
  unclaimed rows would be claimable if the refusal consulted the lexical site instead of the
  file-wide set (`setTimeout 51, RegExp 16, Array 10, window 6, module 3, Function 2, parseInt 2,
  Object 2, exports 2, self 1, location 1`). **This is a deliberate, documented design choice**
  (the `javascript/host-global-claims` fixture rationale states the bound-name set is file-wide
  and over-collecting "can only refuse a claim, never make one"); changing it would touch a pinned
  contract and widen the external-claim surface, so it is recorded here as a measured
  opportunity, not changed. `uses` no-disposition (386) is the same shape: `arguments` reads in the
  vendor bundle (`arguments` is intentionally not a cited host global) + vendor helpers.

**Also observed (not changed, already documented / fixed by others):** the cross-language bridge
fixes JA-037/38/39/40/41 landed in parallel in `cross-language-*.ts`; the analyzer-side claims
are unchanged by this audit.

---

## 3. Performance

### 3.1 `resolveBindingScope` scope index (JA-036 — fixed in commit 94b5e1548, re-verified)

`resolveBindingScope` used to linearly scan `model.scopes` (2,031 scopes on
`lodash/dist/lodash.js`) for every lookup (14,199 lookups/file ⇒ ~29M interval checks).
The fix (lazily built per-`BindingModel` sorted `startIndex` + prefix-max `endIndex` index with
binary search + back-walk, memoized per index) is in HEAD. Paired A/B on lodash.js, same process,
interleaved (`perf-ab.mts`, 3 runs): before 4,222/3,150/2,393 ms (median **3,150**), after
3,762/2,850/3,147 ms (median **3,147**) at the time of that tree state — the earlier 9.3s reading
was the cold linear scan; the current tree reads **~1.6–2.1 s** total for `analyze()` on
lodash/dist/lodash.js.

### 3.2 Method profile (current tree, `perf2.mts`)

| method | ms |
|---|---|
| collectFieldAccessUses | 431 |
| collectLocalReceiverTypes | 368 |
| extractCallRelationships | 318 |
| collectBindingModel | 83 |
| extractJsdocDeclarationSymbols | 60 |
| isJSBuiltinCall | 46 (1,707 calls) |
| extractInstanceofRefs | 45 |
| detectsJsx | 0 (removed — see JA-043) |
| override/decorator/export passes | ≤1 |

No O(n²) remains in the symbol/relationship passes: every pass is a stack walk of the tree;
`collectBindingModel` is linear + per-scope `Set` lookups; the only repeated-file scans are the
documented ones (e.g. `baseNameOf` now memoized once per file, JA-007).

### 3.3 JA-043 — `detectsJsx` second tree walk folded into the main symbol walk

`detectsJsx` walked the entire tree a second time after all passes just to set the React/JSX
metadata flags (~77 ms on lodash.js, 0.77s on the original cold measurement). It is a boolean the
main symbol walk already visits every node to compute. Now `sawJsxNode` is set inside the main
walk on `jsx_element` / `jsx_self_closing_element`, and the private `detectsJsx` helper is removed
(no other caller). Paired A/B (`perf-jsx.mts`, 4 interleaved runs of full parse+analyze):
HEAD **1,756 ms** median vs tree **1,636 ms** median (~7% off the whole run; ~77 ms was the
isolated helper). JSX detection still fires: `javascript/jsx-detection-depth` and
`javascript/jsx-usage` pass.

---

## 4. Gates (final state)

- `bun run script/m14/run-fixtures.ts --lang javascript` → **114 pass / 0 fail**
  (113 at audit start + new `object-literal-pair-members`; JA-043 changes no emission)
- `bun run script/m14/run-fixtures.ts --lang vue,svelte` → **vue 66/0, svelte 58/0**
- `npx tsc --noEmit` → **0**
- analyzer remains regex-free (diff contains no `RegExp`/`.match`/`.test`/`.replace`)
- Differential (scoped lodash): MISSING=0, heuristic=0; `unexplained=66 (0.3%)`, all
  `contains` from the JA-042 pair members, caused by the master-owned oracle gap in §1.1.

## 5. Findings summary

| ID | Sev | Area | What | State |
|---|---|---|---|---|
| JA-042 | P2 | analyzer / object-literal function properties | Function-valued `pair` members were not published (only shorthand `method_definition`), so `api.fetchUser()`/`api.save()` dead-ended on `owner: "api"`; now Method owned by the literal's binding (+1,235 symbols on lodash) | FIXED (`c4d6dae60`; fixture `object-literal-pair-members`) |
| JA-044 | P3 | differential oracle | JS `contains` oracle lacks the `pair` arm (unexplained 66 on lodash scope) — master-owned file, not patched here | OPEN (recorded, owner: lead) |
| JA-045 | P3 | external claims | File-wide bound-name refusal blocks 96 otherwise-claimable platform-global rows (setTimeout 51, RegExp 16, Array 10, …); measured, left as documented design | OPEN (design) |
| JA-043 | P3 perf | analyzer | `detectsJsx` second tree walk folded into main walk; helper removed | FIXED (uncommitted) |
| JA-036 | P1 perf | analyzer | `resolveBindingScope` O(scopes) → indexed lookup | FIXED (94b5e1548, re-verified) |

No new fixture for JA-043 (metadata-only change; existing `jsx-detection-depth` / `jsx-usage`
cover it).
