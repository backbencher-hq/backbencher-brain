# JS wave-6 unresolved census (2027-01-01)

Worktree `js-wave6-2027-01-01` (base `d6773242e`). Fresh lodash index: store
`w6-1798815748174` (55 files; rebuilt in this worktree from `.tmp-wave6/corpus/lodash`).
Report owner: js-probe-a (task-12). No src/ edits this round (lead owns
real-javascript-analyzer.ts + js-builtin-prototypes.ts).

## 1. Baseline (store `w6-1798815748174`)

| type | total | unresolved | bound |
|---|---|---|---|
| calls | 29,906 | 29,405 | 501 |
| uses | 22,073 | 21,970 | 103 |
| references | 93 | 89 | 4 |
| instantiates | 750 | 747 | 3 |
| imports | 109 | 108 | 1 |
| exports | 31 | 19 | 12 |
| contains | 2,193 | 0 | 2,193 |

Unresolved buckets (disjoint: `isExternalTarget` first, then `bindReason`, else NO-REASON):

- `calls|receiver-type-unknown` 21,776, `uses|terminal-local-binding` 17,536,
  `calls|terminal-local-binding` 4,214, `uses|receiver-type-unknown` 2,536,
  `calls|owner-member` 1,219, `calls|NO-REASON` 947, `calls|receiver-not-typable` 681,
  `uses|declared-external` 664, `instantiates|terminal-local-binding` 381,
  `uses|NO-REASON` 352, `instantiates|receiver-type-unknown` 338, `uses|owner-member` 287,
  `calls|EXT:host-global-bare` 256, `uses|EXT:host-global-bare` 240,
  `uses|EXT:host-global-member` 138, `calls|EXT:host-global-member` 132,
  `calls|EXT:builtin-prototype-member` 86, `uses|refused-cross-language-leaf` 63,
  `uses|declared-external-import` 56, `calls|refused-production-to-test-declaration` 52,
  `references|terminal-local-binding` 46, `imports|NO-REASON` 44,
  `imports|EXT:module-namespace` 44, `uses|EXT:node-runtime-global` 33,
  `instantiates|NO-REASON` 25, `references|NO-REASON` 25, `uses|host-global-receiver` 24,
  `imports|EXT:remote-action-ref` 20, `exports|NO-REASON` 19,
  `uses|EXT:test-runner-global` 17, `calls|EXT:builtin-owner-member` 16,
  `uses|refused-non-code-target-language` 14, `calls|declared-external-import` 12,
  `calls|host-global-receiver` 10, `references|receiver-type-unknown` 10,
  `references|EXT:host-global-type` 8, `uses|refused-field-access` 6,
  `calls|refused-cross-language-leaf` 4, `uses|EXT:builtin-owner-member` 4,
  `instantiates|EXT:host-global-type` 3.

## 2. Task 1 — JA-071 effect on the fresh store

- `uses` bound **103** (baseline 96 before JA-071; +7).
- The +7 are exactly the `import-require-member` rows on `util.pitch` →
  `pitch@lib/common/util.js` (lib/main/build-dist.js:28, lib/fp/build-doc.js:73,
  lib/main/build-site.js:236, lib/fp/build-modules.js:147, lib/fp/build-dist.js:53,
  lib/main/build-doc.js:80, lib/main/build-modules.js:31).
- `uses` withdrawn (`withdrawn-unproven-receiver`) **2,625** (was 2,137 before
  `receiverPath` — the difference is the receiverPath-carrying rows the planner
  now inspects and declines for non-import receivers).
- `uses` rows carrying `receiverPath` **2,518** (7 bound).
- Import-bound-root `uses` rows measured from the analyzer's own binding model on
  the corpus: 43 rows; on the store, the `util` root resolves (7 bound), while
  the `mapping` root (27 rows), `fs` (4), `webpack` (3), `pkg` (1), `test` (1),
  `result` (19) stay `withdrawn-unproven-receiver` / `owner-without-provable-member`.
- **Residual decidable-by-module gap**: `mapping` is `require('../common/mapping')`;
  `lib/common/mapping.js` is `module.exports = new Hash(_mapping)` — its export set in
  the binding index is EMPTY (`exports: []`), and `fp/_mapping.js` publishes 12 export
  names (`exports.aliasToReal = {...}` etc.) but ZERO symbols (`symbols: []`). So
  `mapping.aliasToReal` cannot resolve: the intermediate module has no static export
  and the leaf module has no declaration for the key. That is a store/planner limit
  (new-expression default export + object-literal property exports), not an analyzer
  defect — recorded, no speculative code.

## 3. Task 2 — decidable classes (analyzer claim pass as oracle)

### 3.1 JA-072 side (lead's fix, verified here)

NOTE ON TIMING: store `w6-1798815748174` was indexed BEFORE the JA-072 commit
(`0f42cef23`, 10:33) — it is the true baseline (builtin-owner claims **20**). The
analyzer-side probes (`verdict2.mts`, `suppress.mts`, `breakdown.mts`) run on the
current working tree, which HAS the JA-072 fix. The lead's re-index after the fix
records builtin-owner claims **20 → 33** (`+13`, all in lodash.js: Array.length,
Function.apply/call, Array.sort) — that is their measurement; the store here is still
at the 20 figure.

Class breakdown of the analyzer's builtin-owner candidates across the 55 files
(probe `verdict2.mts`, current working tree, post-JA-072):
- CLAIMED: 20 in this store (33 after a re-index with the JA-072 fix)
- owner-site-bound (correct refusal — owner is a lexical/bound VAR at the claim site): **218**
  (Array 148, Function 32, Map 20, Set 18)
- **target-declaredHere (claim suppressed although owner is NOT declared/bound at the site): 5**
  - `lodash.js:493` `calls apply -> apply` (owner `Function`, jsdoc) — `apply` is declared as
    `function apply` at L486 in the same file (outer function scope, not the site's scope;
    `resolveBindingScope(model, 20172, "apply")` is false) and supplies a same-file function
    that shadows nothing at the claim site.
  - `dist/lodash.js:493` same (store: row-not-found because dist/lodash.js is not one of the
    indexed store rows)
  - `vendor/firebug-lite/src/firebug-lite-debug.js:25457, 25466, 25471` `calls replace -> replace`
    (owner `String`, jsdoc) — `replace` is published as `Renderer.replace` at L15237 in a
    different function's scope; `resolveBindingScope` at the sites is false.
  **Verdict: decidable class — a file-wide `declaredHere.has(target)` refusal suppresses a
  builtin-owner claim whose target is declared elsewhere in the file (a different scope).**
  Per the same logic JA-045/JA-072 applied to `bound`, `declaredHere` should be made
  site-scoped for the builtin-owner arms too (or at least for the `uses`/`calls` member
  arms where the owner is a cited builtin). Safe small fix: replace
  `declaredHere.has(target)` at the top-of-loop guard only for builtin-* claims with a
  site-scoped check (`this.resolveBindingScope(model, claimSiteStartIndex, target)`), and
  keep it file-wide for the host-global/import claims. NOT applied here (lead owns the file;
  also the top-level `continue` guard is shared by all claims so the change must be local
  to the arm).

### 3.2 Bound rows carrying an external claim — NONE

`target_symbol_id IS NOT NULL AND isExternalTarget=1`: **0** rows. Good.

### 3.3 Bound rows carrying the withdrawal marker — 19 (metadata inconsistency)

`target_symbol_id IS NOT NULL AND javascriptUnresolvedReceiver=1`: **19** rows
(12 calls + 7 uses), ALL `import-require-member` on `file.copy/file.min/file.write/
file.globTemplate` (lib/common/file.js) and `util.pitch` (lib/common/util.js).
Cause: these rows are emitted by the analyzer with `javascriptUnresolvedReceiver: true`
+ `bindReason: receiver-type-unknown` (an `owner-member` receiver that the analyzer could
not type: `file.copy`, `util.pitch` …) and the store's **import-require-member** pass
belongs to `binding-resolution.ts`, which binds by import evidence and does NOT clear
the `javascriptUnresolvedReceiver` / `bindReason` markers. The owner pass WOULD withdraw
them (verified on a store copy: `resolveMemberTargetsByOwner(reconcile)` removes all 19),
and a following `resolveImportBoundTargets` re-attaches all 19 with `bindingPolicy`
cleared; in the shipped order (`runPostProcessing`: owner reconcile at 16585, import
binding at 16843) the same outcome holds — reconcile then rebind → 19 bound, markers
still stale. So this is a **metadata-hygiene** defect (a row that is bound claims its
receiver was unproven), not a wrong binding. Risk: any later owner reconcile run without
a subsequent binding pass leaves them unbound (a `--post` on a converged store hits the
early return at 9727: owner reconcile runs, binding does not — every one of the 19 would
become NULL on a no-op re-index). Recorded; fix would be in binding-resolution.ts
(owned by another lane) or in the owner pass (do not withdraw rows carrying a
`bindingBasis`), both out of scope.

### 3.4 Other owner-evidence classes (assignment / object-literal / this) — file-wide suppression?

Measured on the lodash analyzer output (`otherev.mts`, current working tree):
`owner-member` rows by ownerEvidence — jsdoc 452 (claimed 84, of which builtin-claimable 185
in the table's terms), assignment 248 (claimed 3), new 795 (claimed 13), object-literal 300
(claimed 0). The `boundAtSite` fix applies only to the builtin-owner arms. Checking the other
owner-evidence arms for the same `bound.has` defect:
- `ownerEvidence: assignment` — owner is a `this.field = …`/local assignment; the
  `owner` name is the field/type, and no claim class consumes it (owner-member rows are
  left to the owner channel). No file-wide claim suppression exists for these: the
  owner-member arm is the only one that claims them.
- `ownerEvidence: object-literal` (e.g. `obj.foo` where obj is an object literal) — not a
  builtin, no claim class; correctly left to the store's owner channel (owner symbol
  `obj` owns the member and the store resolves it; 294 rows remain as `owner-member`
  because the owner is not in the class-like population / the member is not published).
- `ownerEvidence: this` — not a claim class; resolved through the owner channel.
So **no other owner-evidence class has the file-wide-suppression defect** — the only two
claim arms with a file-wide test were host-global (fixed JA-045) and builtin-owner (fixed
JA-072); the remaining file-wide test is `declaredHere.has(target)` (§3.1) which suppresses
the 5 target-declared rows across `lodash.js`/`firebug`.

### 3.5 host-global-receiver (130 rows) — all settled except the JA-069 fix

- 61 uses + 30 calls claimed (host-global-member); 17 uses + 2 calls withdrawn
  (`withdrawn-unproven-receiver`, the JA-069 fix); 8+5+2+1 refused-* by other passes;
  4 uses claimed + refused-external-claim.
- **0 rows are bound while carrying host-global-receiver** (the JA-069 `require.resolve`
  wrong binding is gone: `calls` bound 502 → 501; all 130 host-global-receiver rows are
  either claimed or withdrawn/refused).

## 4. Task 3 — receiver-type-unknown and NO-REASON verdicts

### 4.1 receiver-type-unknown (disjoint: calls 21,776 + uses 2,536 + instantiates 338 + references 10 = 24,660; bindReason-only = 24,920, the extra 260 also carry `isExternalTarget`, counted as claimed in the disjoint table)
- Top roots (calls): `assert` 8,153, `_` 3,954, `QUnit` 2,932, `lodashStable` 1,481,
  `Firebug` 371, `Benchmark` 319, `Backbone` 292, `_(array)` 236, `this` 222, `FBTrace` 149,
  `slice` 123, `fp` 117, `suites` 107, `Math` 102.
- **Verdict: untypable — correct withdrawal.** These are QUnit/callback parameters
  (`assert` is the `QUnit.test(..., function(assert){})` parameter, `qunit.js` fixture
  runner), underscore/backbone test-suite locals (`_` 3,954), and test-harness globals with
  no in-file declaration stating a type. None names a declaration in the project.
- `this` 222: object-literal dynamic `this` (correctly withdrawn — `enclosingThisClass`
  refuses object-literal methods).
- `Math` 102 / `JSON` etc.: builtin receivers whose member is a static builtin method — a
  claim class for bare-builtin-member (`Math.max`) is a design extension, not a defect
  (no claim currently; left unclaimed).
- Import-bound receiver-type-unknown rows: **0** (the analyzer fills importedBinding only
  for explicit imported expressions, not for `_.x` locals).

### 4.2 NO-REASON 1,412 disjoint (calls 947, uses 352, imports 44, instantiates 25, references 25, exports 19)

Reconciliation with the task baseline's 1,415: the disjoint table puts
`isExternalTarget` first, so the 3 `instantiates|EXT:host-global-type` rows
(`new ReferenceError()` — JA-070) are counted as claimed; the baseline's 1,415
counts them by the no-reason-columns definition (instantiates 28 = 25 + 3).
So 1,412 + 3 = 1,415 — same rows, two definitions.
- `vendor/firebug-lite/src/firebug-lite-debug.js` = **1,182 rows** (calls 941, uses 193,
  instantiates 22, exports 1, references 25). Top callees: DIV 67, SPAN 59, domplate 53,
  hasClass 52, bindFixed 45, bind 43, $STR 41, getAncestorByClass 37, removeEvent 31,
  removeClass 28, TD 28, setClass 25, cancelEvent 24, dispatch 23, FOR 20,
  getChildByClass 20, instanceOf 18, openNewTab 17, TR/TABLE/TBODY 16–17, …
  **Verdict: vendor-local helpers — NOT platform globals; must NOT be claimed.**
- Remainder 230: `imports` 44 (relative `../common/*`, `../../fp/_mapping:*`, bare
  `lodash:*`/`underscore:*` — name nothing in the project), `uses` 159 (html-embedded
  resources `../node_modules/*`, `../lodash.js`, `./asset/test-ui.js` — htmlSpecific,
  outside indexed tree; `arguments` 22 — ES5 local binding; `_`/`ui`/`mapping`/`util`/`curl`
  in files where the name is a require/reference the store did not bind; `ActiveXObject` 2),
  `exports` 18 (CJS `module.exports` bindings in fp/_mapping.js, playwright.config.js —
  store-side export surface), `calls` 6 (`define` AMD ×3, `FM`, …), `instantiates` 3
  (`ActiveXObject` ×3 — legacy IE, not in any cited list; correctly unclaimed).
- **Verdict: no decidable platform claim remains** — no vocabulary entry was added.

## 5. Probes (all under `.tmp-wave6/`)

`count.mts` (store census), `buckets.mts` (disjoint buckets), `claims.mts` (bound+claim /
bound+marker), `bound19.mts` / `bound19b.mts` / `bound2/3/4.mts`, `recheck.mts` (JA-071
uses), `ja071*.mts` (receiverPath import roots), `rpstore.mts` (receiverPath store split),
`rtu.mts` / `rtu-import.mts` (receiver-type-unknown roots), `noreason.mts` (NO-REASON by
file/type/name), `om.mts` / `omfinal.mts` / `ommodel.mts` (owner-member by owner,
owner-present/missing), `hgr6.mts` / `imports2.mts` / `expnr.mts` / `nonfb.mts`
(host-global-receiver, imports, exports, non-firebug no-reason), `suppress.mts`,
`refusal.mts`, `breakdown.mts`, `verdict.mts`, `verdict2.mts`, `final-classes.mts`,
`targetwide.mts`, `targetsupp.mts` (builtin-owner suppression classes),
`reconcile2..5.mts` (owner reconcile vs import binding order on a store copy),
`mapping.mts` (binding-index exports of the mapping chain), `decidable.mts`,
`ownermissing.mts` (owner symbol presence), `hostinst*.mts` / `instbare*.mts`.

## 6. Gate results

- `bun run script/m14/run-fixtures.ts --lang javascript` → **120/0** (current HEAD)
- `bun run script/m14/verify-js-binding-resolution.ts` → **58/58** (0 failing)
- Worktree: only `.tmp-wave6/` created by this task; no src/ edits.
