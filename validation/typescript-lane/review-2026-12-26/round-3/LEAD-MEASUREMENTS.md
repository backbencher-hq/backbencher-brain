# Round 3 — lead measurements on a real TS store

Store: `.ts-store/projects/839b8bf3567d6d209e59b0a0555b0d7f82eaa0e9/brain.db` (element-plus corpus,
2,583 files, 11 languages, all 11 derived phases ok). Scripts: `.ts-store/measure*.mjs`.

## TS-source (typescript/tsx) relationship buckets

| kind | edges | resolved | unbound | policy | unmarked GAP |
|---|---:|---:|---:|---:|---:|
| calls | 7,797 | 961 | 6,836 | 6,600 | 108 |
| references | 5,187 | 2,669 | 2,518 | 1,687 | 142 |
| contains | 2,855 | 2,853 | 2 | 2 | 0 |
| uses | 1,695 | 1,358 | 337 | 327 | 10 |
| renders | 84 | 16 | 68 | 35 | 33 |
| extends | 52 | 24 | 28 | 9 | 2 |
| instantiates | 23 | 16 | 7 | 6 | 1 |

Unbound policy histogram (TS sources): `declared-external-import` 3,887 · `withdrawn-unproven-receiver`
2,767 · `terminal-local-binding` 1,394 · (none) 1,130 · `declared-external` 232 ·
`withdrawn-owner-without-provable-member` 216 · `refused-non-code-target-language` 162 ·
`refused-external-claim` 7 · `refused-cross-language-leaf` 1.

## Concrete observations handed to the reviewers

1. **`renders` gap/refusal on component imports.** `packages/components/tour/__tests__/tour.test.tsx`
   has `import TourStep from '../src/step.vue'` and `<TourStep/>`; the store has no `TourStep` symbol
   (the `.vue` SFC symbol is `ElTourStep`, not the imported default name), so the `renders` row is
   a GAP (13 on TourStep). Same for `CarouselItem` (7), `UploadDragger` (1), `TableCell` (1). The
   import binds a **default** export under the local name; the store has no default-alias record for
   `.vue` SFCs, so a render of a default-imported local name never resolves. This is a
   cross-language (TS/TSX -> vue) resolution gap, not an analyzer emission defect.
2. **Gap calls are declared-nowhere lib names** (`tint`, `startOf`, `isArray`, `camelize`, `toDate`,
   `isObject`, `hasOwn`, `minute`, ...). Several come from `@vue/shared`, `dayjs`, `lodash-unified`
   — packages not in the corpus (external), so a **gap** without a policy is an honesty issue: the
   analyzer could mark them via the lib vocabulary (stdlib) or leave them as declared external.
   Wait: `isArray` is imported from `./types` in `packages/utils/arrays.ts` but `./types` in the
   SFC corpus resolves to an index file that re-exports from `@vue/shared` (external) — so it is
   external, not a gap.
3. **`renders` `refused-non-code-target-language`** (162 TS sources) are rows that bound to a
   markdown doc heading (`docs/.../tour.md` type `Tour`) rather than a component symbol; the gate
   refused them correctly. The refused row could instead be left a GAP or bound through the import.
4. Cross-language bridges derived on this store: `import-path` references 413 / calls 228 /
   instantiates 4 / imports 3 / renders 3, `include-chain` calls 33. No `http-contract`,
   `subprocess`, `ffi`, or `generated-code` mechanism fired (no matching routes/scripts in this corpus).

## Addendum — TS-B3-008 root cause (barrel -> external re-export chain)

`packages/utils/arrays.ts` has `import { isArray } from './types'` and calls `isArray(x)`.
`packages/utils/types.ts` re-exports `isArray` from `@vue/shared` (an EXTERNAL package). The call row
is a GAP: no policy, no external mark. The import row for `./types` is project-local, so the analyzer
correctly does not stamp `isExternalTarget` on the import; but the name-resolution chain that would
prove `./types` re-exports from an external package and therefore dispose the call as
`declared-external-import` does not run. That is a binding-resolution depth gap (follow a
project-local barrel's re-export to an external specifier). Populated targets of this class on
element-plus: `isArray`, `isObject`, `isString`, `isFunction`, `isDate`, `isPromise` (all from
`@vue/shared` through `./types`), plus dayjs/`tint`-style names from other external packages.
Owner: ts-review-b (binding-resolution / build-binding-index) — recorded, not yet fixed.

## Addendum 2 — cross-language coverage on the element-plus store (2026-12-27)

`brain_relationship` rows with `is_cross_language = 1` (whole store, 719 rows):

- by declared mechanism: `import-path` 685, `include-chain` 34.
- by (source language, target language): vue→typescript 718, typescript→vue 1.
- NO row for any other pair, and no `http-contract`, `subprocess`, `ffi`, `generated-code`
  mechanism. That is the honest state: the TypeScript lane's cross-language output is real
  only for the JS/TS/Vue family on this corpus.

Remaining cross-language work (in `plans/M11-REAL-REPOSITORY-CORRECTNESS.md` and the M14
typescript issue): per-pair expectations for the ~50 supported languages, truth check per pair,
and declared n/a where no evidence exists. No false claim may pass (round-3 TS-B3-001 fixed one:
a client `api.get('/path')` was being registered as a route definition).
