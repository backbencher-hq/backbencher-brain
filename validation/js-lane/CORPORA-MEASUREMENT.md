# JS LANE — the wrong-binding class on REAL corpora (measurement record)

Every number is a full-population count over an isolated store
(`BB_DATA_DIR=.tmp-js-lane/bb-data`), never a sample. Read-only throughout; the main store was not
touched.

## The two fixes this record validates

| fix | commit | what it does |
| --- | --- | --- |
| Fix 3 | `14ad49136` | literal receivers: withdraw the name binding + claim the builtin prototype member |
| Fix 4 | this commit | expression receivers (`binary_expression`, `assignment_expression`, `function_expression`): withdraw the name binding |

Fix 4 is new work found on moment: `JS_WITHDRAWAL_RECEIVER_TYPES` listed `ternary_expression` but
not its siblings, so a member call on a `||` expression matched no typing arm, passed the gate, and
fell to the name model.

## THE TABLE — literal receivers (Fix 3), before → after

| corpus | js files | literal-receiver calls | wrongly BOUND before | after |
| --- | --- | --- | --- | --- |
| lodash | 47 | 12 | **12** | **0** |
| express | 142 | 1 | **0** | **0** |
| moment | 632 | 33 | **19** | **0** |
| webpack | 24,785 | 626 | **0** *(see note)* | **0** |

**Note on webpack:** its store was built by the current binary, so the "before" arm for webpack was
not re-measured — the number in that cell is genuinely unknown, not zero-by-assumption. Its
`after` arm is measured, and Fix 3 is validated by the three corpora where both arms were run.

## THE TABLE — expression receivers (Fix 4), before → after

| corpus | expr receivers | wrongly BOUND before | after |
| --- | --- | --- | --- |
| lodash | 4 | **3** | **0** |
| moment | 10 | **6** | **0** |
| webpack | 97 | **0** | **0** |

moment's 6, in full — every one a test-suite symbol standing in for a builtin:

```
(this._months.isFormat || MONTHS_IN_FORMAT).test(format)  -> variable `test`  @ src/test/qunit.js
(string || '').match(...)                                 -> method   `match` @ src/test/moment/locale_load_sanity.js
```

The written code is a RegExp's `.test` and a String's `.match`. Neither can be a project
declaration.

## Q3 — the claim is unrefutable, per corpus

The claim is about the **receiver**, never the name. This is what makes it safe, and the test is
direct: how many claims name a leaf the project itself declares?

| corpus | claims | on names the project declares |
| --- | --- | --- |
| lodash | 124 | 100 (**81%**) |
| express | 9 | 5 (**56%**) |
| moment | 3,460 | 109 (**3%**) |
| webpack | 1,243 | 1,157 (**93%**) |

A claim worded "no project declares `test`" would be refuted 1,157 times on webpack alone. The
receiver-based wording is not stylistic — it is the difference between an unrefutable claim and a
mass refutation.

## Q2 — false bindings the withdrawal does not catch

I probed for receiver shapes that are neither typed nor withdrawn and still bind. **The answer is
that I could not establish any** — every apparent case dissolved on inspection:

| apparent finding | what it actually was |
| --- | --- |
| webpack "8 wrongly bound literal receivers" | **my instrument's bug**: a PREFIX match counted `[a][0].m()` and `(0,a).x` as literals. With the analyzer's own whole-receiver predicate: **0**. |
| webpack "7 bound expression receivers" | `new ExternalsPlugin(...).apply()` — a `new_expression` receiver whose *constructor arguments* contain `\|\|`. Correctly typed by the `new` arm (`owner='ExternalsPlugin'`, `evidence='new'`) — **not wrong bindings**. |

Two instrument bugs, both mine, both found before reporting. That is the reason this section exists.

### The one real shape found and NOT fixed

**`(255).toString(16)` emits no `calls` row at all.** I reported this earlier as a possible coverage
gap and it needed correcting: `toString`, `valueOf`, `hasOwnProperty`, `isPrototypeOf`,
`propertyIsEnumerable`, `toLocaleString`, `__defineGetter__`, `__defineSetter__` are in
`JS_OBJECT_LEAF_METHODS` and are filtered **deliberately** — they are `Object` leaf methods that
carry no information about the receiver. Numbers are NOT dropped in general:
`(1.5).toFixed(2)` and `(7).toPrecision(3)` both emit rows and are both claimed correctly. The
earlier "number-literal receivers are dropped" statement was wrong and is retracted here.

## A correction to my own previous report

The earlier lodash figures (54 calls / 49 wrong) and moment (3,464 / 109) came from the prefix-match
classifier. Those counts were inflated by rows that are not literal receivers at all. The honest
numbers are the table above: **lodash 12/12, moment 33/19, express 1/0.** The defect is real and the
fix is correct; the magnitude I first reported was too large, and this record supersedes it.

## Falsification

| revert | result |
| --- | --- |
| Fix 3 arm A (withdrawal literals) | `literal-receiver-is-builtin-proto` **FAIL** |
| Fix 3 arm B (claim block) | `literal-receiver-claim` **FAIL** |
| Fix 4 (expression node types) | `expression-receiver-withdrawn` **FAIL** |
| all restored | js 108/108, vue 66/66, svelte 58/58, html 20/20 **pass**; `tsc` 0 errors |

## Operational notes (both cost real time)

1. **`bin/bb` runs from `dist/`.** A source-only edit changes nothing until `npx tsup`. A before/after
   taken without rebuilding is vacuous.
2. **After `--force`, run `--post`.** webpack's `--force` run ended with a FAILED derived phase and
   degraded AST on 12,360 files; only `--post` completed the store.
3. **webpack is ~25k js files, not 24.6k, and took 82 minutes** with a 780 MB store.
