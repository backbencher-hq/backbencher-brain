# C — WHOLE-POPULATION EMISSION (closing measurement)

This page is the artifact behind the `docs/analyzers/c.md` D1–D6 claim that the C lane's emissions are
counted at the POPULATION, not at a stride. Every number below comes from one run whose output is
committed beside it.

## The run

```
export BB_CORPUS_ROOT=$HOME/bb_tests/repositories
bun run script/m14/c-emission-census.ts --cap=0 \
  > validation/m14/fixtures/c/measurements/c-emission-census-whole-population.txt
```

- **5,002 parsed of 5,002 admitted `.c` files** (38 repositories), **0 parse failures** — the crash
  guarantee, measured at the population the claim is about.
- 755 tracked-but-absent files and 1 over the 1 MB cap, both counted rather than hidden.
- The instrument's own control **PASSES** against the frozen whole-population baseline it is checked
  against: `instantiates` **182** edges in 84 files. That reading is unchanged, which is what makes this
  run comparable with the record instead of merely newer.

## What was emitted

| relationship | edges | files |
| --- | --- | --- |
| `calls` | 353,369 | 3,991 |
| `uses` | 162,225 | 3,009 |
| `references` | 106,614 | 3,499 |
| `contains` | 15,230 | 922 |
| `imports` | 9,381 | 2,938 |
| `part_of` | 8,315 | 3,628 |
| `overrides` | 860 | 269 |
| `instantiates` | 182 | 84 |
| `exports` | 146 | 14 |
| `extends`, `implements`, `decorates`, `renders`, `mixes_in` | **0** | 0 |

## What the payload says, per site marker

| `metadata.relationshipType` | edges | files |
| --- | --- | --- |
| `c_function_call` | 353,369 | 3,991 |
| `field_access` | 122,174 | 2,326 |
| `type_reference` | 106,614 | 3,499 |
| `identifier_usage` | 40,051 | 2,087 |
| `include_dependency` | 9,381 | 2,938 |
| `include_part_of` | 8,315 | 3,628 |
| `c_redefinition` | 860 | 269 |
| `c_allocation` | 182 | 84 |
| `module_export` | 146 | 14 |

`overrides` splits into `conditional-redefinition` 492 (213 files) and `undef-redefine` 368 (68 files);
`exports` splits into `linkage` markers, `attribute` markers (`__declspec(dllexport)`,
`__attribute__((visibility("default")))`) and `attribute_macro` (a macro this file defines to an export
attribute); `instantiates` names its allocator (`sqlite3_malloc64` 66, `sqlite3_malloc` 50, `calloc` 28,
`malloc` 19, `sqlite3_realloc64` 18, `realloc` 1).

## The two checks that make these numbers mean something

1. **`instantiates` at the same population** — `tmp/c-audit/instantiates-mechanical-check.ts`: **182 of
   182 rows** name a line carrying BOTH the type and the allocator their own metadata records (0 missing
   allocator, 0 missing type). A consistency check, and it says so.
2. **Resolution in production's key space** — `c-resolution-census.ts --control` (10 checks PASS on each
   corpus), whose closing artifacts are the `c-resolution-census-<repo>-closing.json` files beside this
   one.

## What this page does NOT claim

- The population is **this box's**; the previously published baseline was taken on a box with one more
  repository (5,022 files / 39 repos). The difference is the corpus, and the frozen reading the control
  checks (`instantiates` 182) still matches, which is why the comparison is valid.
- It counts what the analyzer EMITTED. Whether each edge resolves is
  `c-resolution-census.ts`'s question, and whether it is RIGHT is `differential.ts`'s.
