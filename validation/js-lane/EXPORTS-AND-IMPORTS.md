# JS LANE — `exports default` and `imports`, SPECIFIED (both measured, neither fixed)

Two of the four tasks: measure `export default` against `defaultExportLocalName` (task 1), and
specify why `imports` rows are unresolved (task 2). Every count carries a receipt.

**Neither is fixed here.** Task 1's population is small and its binding rule needs a decision that is
the lead's (see "why this is not a one-line fix"); task 2 is specification only, as instructed.

---

## TASK 1 — `export default X` emits target `'default'` while carrying the real name

### The defect, exactly

`export default moment.defineLocale(...)` emits an `exports` row whose **target is the placeholder
`'default'`** — a spelling no declaration in the project can ever answer — while the same row's
metadata **already carries** `defaultExportLocalName: "moment"`. The information needed to bind is in
the row; the target ignores it.

### Candidates, per corpus (receipt beside the store's own totals)

| corpus | exports total | unresolved | **same-file local name (unrefutable)** | other-file only (REFUSED) | declared nowhere |
| --- | --- | --- | --- | --- | --- |
| moment | 504 | 201 | **31** | 1 | 0 |
| lodash | 31 | 19 | **0** | 0 | 0 |
| express | 63 | 37 | **0** | 0 | 0 |

Of the 31 moment candidates, **all 31 name a UNIQUE declaration in their own file** (0 ambiguous), so
the same-file test is decisive without a tie-break:

```
src/lib/create/parsing-flags.js   target='default'  local='getParsingFlags'
src/lib/duration/valid.js         target='default'  local='isDurationValid'
src/lib/moment/prototype.js       target='default'  local='proto'
src/lib/create/check-overflow.js  target='default'  local='checkOverflow'
src/lib/utils/abs-ceil.js         target='default'  local='absCeil'
```

### The remaining 169 moment rows are NOT this defect — and my earlier report overstated it

I previously wrote that `'default'` was "171 of 201" unresolved exports and implied the local name
would answer them. **That was wrong**, and the receipt is the reason I caught it: of moment's 201
unresolved exports, **169 carry NO local name at all**, and they are two legitimate shapes:

- **139 `form=anonymous`** — `export default moment.defineLocale('am-et', {...})`. The default export
  is an anonymous expression; there is genuinely no local name to bind. Correctly unresolved.
- **28 `form=module-exports-object`** — `module.exports = { name: 'set', tests: tests }`. The target
  `'name'` here is the exported KEY, not a declaration; `benchmarks/set.js` declares no `name` symbol.
  Also correctly unresolved.

So the real, bindable population is **31 rows on moment, 0 on lodash, 0 on express** — not 171.

### Why this is not a one-line fix (and why I stopped)

Binding `defaultExportLocalName` is unrefutable **only** under the same-file rule, which is a
resolver decision:
1. the local name must be declared in the row's OWN FILE (proven above: all 31 are unique there);
2. a name declared only in another file must be REFUSED as an arbitrary twin (1 such row exists).

That rule lives in `parallel-indexer.ts`, which is **lead-owned**. The analyzer half — emitting the
local name as the target, or as a separate verified claim key — is mine, but changing the emitted
target is a claim-shape change that the resolver must agree with or the rows will simply be
recounted as unresolved under a new spelling. **I am not shipping half of a two-sided contract.**

---

## TASK 2 — `imports`: what the 388 unresolved rows were looking for

Every unresolved `imports` row carries `unresolved: true` and **no reason**. Measured shapes:

### moment (imports total 1,584, unresolved 566)

| count | shape | module in project? | example |
| --- | --- | --- | --- |
| 392 | relative, item | **NOT found by prefix match** | `./lib/moment/moment`, target `momentPrototype` |
| 146 | relative, namespace | **NOT found by prefix match** | `../moment:*` |
| 14 | bare package, namespace | found | `moment:*` → `moment.js` |
| 14 | relative, namespace | found | `./../moment.js:*` → `moment.js` |

### express (imports total 425, unresolved 165)

| count | shape | module in project? | example |
| --- | --- | --- | --- |
| 119 | relative, namespace | not found | `../:*` (the PARENT DIRECTORY as a module) |
| 22 | bare, namespace | not found | `..:*` |
| 18 | relative, namespace | found | `../../examples/auth:*` |
| 6 | bare, namespace | found | `online:*` → `examples/online/index.js` |

### THE MEASURED DEFECT — 258 unresolved `imports` rows resolve by PURE PATH ARITHMETIC

Resolving a relative specifier is not inference; it is path arithmetic (join against the importing
file's directory, then try `.js`/`.mjs`/`.cjs`/`/index.js`). Doing exactly that:

| corpus | relative unresolved imports | **resolvable by path arithmetic** | genuinely absent |
| --- | --- | --- | --- |
| moment | 548 | **258** | 290 |
| express | 132 | 3 | 129 |
| lodash | 26 | 1 | 25 |

The canonical example, verified against the tree:

```
importing file : src/moment.js
specifier      : './lib/moment/moment'
project HAS    : src/lib/moment/moment.js        <- join(src/, './lib/moment/moment') + '.js'
target emitted : './lib/moment/moment:*'          <- unresolved, no reason
```

**So the resolver is not resolving relative specifiers against the importing file's own directory.**
That is a statement about the resolver (lead-owned), and it is the single largest identified
`imports` gap: **258 of moment's 388 unresolved `imports` rows.**

### What I did NOT conclude

- The 290 genuinely-absent relative imports are correct to be unresolved (a `../moment` written from
  a `benchmarks/` subdirectory whose target is not in the tree), and must not be claimed external —
  they are not external, they are dangling.
- I have not specified the `imports` rows whose module IS in the project (14+14 on moment, 18+6 on
  express). Those need the ITEM (`module:item`) resolved inside the module, which is a different
  question from the module's existence.

---

## Receipts

Both scripts assert their counts against the store's own totals before reporting:
- `exports_default.py` — prints `exports total` beside `unresolved` and the candidate split.
- `imports_spec.py` — prints `imports total` beside `unresolved`, then groups by target shape.
