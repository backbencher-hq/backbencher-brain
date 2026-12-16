# C# — `decorates` ATTRIBUTE-SUFFIX REBIND: the 27 `JsonConstructor` GAP rows (2026-12-16 01:30)

**Status: APPLIED to the live store and re-measured.** 27 rows bound, GAP 1,930 → 1,903 symbol-level
(1,959 → 1,932 scoped), checker re-run 40,037 examined = 39,455 OK + **1** WRONG + 581 UNVER
(decided 39,456 = **0.003%**). No other bucket moved.

## 1. The defect

`real-csharp-analyzer.ts` emits a `decorates` edge whose `target_external` is the attribute's WRITTEN
name (`[JsonConstructor]` → `JsonConstructor`, 27 rows, all in `Src/Newtonsoft.Json.Tests/...`, e.g.
`JsonConvertTest.cs:1719`). The project declares the class `JsonConstructorAttribute`
(`Src/Newtonsoft.Json/JsonConstructorAttribute.cs:33`; `super_types = ["Attribute"]`). The generic
name-resolution path has no C# §23.2.1 attribute fallback (`written` → `written + "Attribute"`), so
all 27 stayed in the GAP. A second `JsonConstructorAttribute` exists at
`Src/Newtonsoft.Json.Tests/Documentation/Samples/Serializer/JsonConstructorAttribute.cs:41` with
`super_types = ["TestFixtureBase"]` — NOT an attribute class, and must never be a target.

## 2. The pass (`src/ast/csharp-attribute-suffix-rebind.ts` → `applyCSharpAttributeSuffixRebind`)

1. **Attribute classes** = project `class` symbols whose `super_types` chain reaches `Attribute`
   (direct `["Attribute"]`, or transitively through another attribute class). The Documentation
   sample class is excluded by this rule.
2. **Candidates** for an unbound C# `decorates` row (`bindingPolicy IS NULL`, `bindingBasis IS NULL`):
   - a `using` **alias** of the source file (`isUsingAlias=1`, `usingAlias=JsonConstructor` →
     `Newtonsoft.Json.JsonConstructorAttribute`) is honoured first; its simple name must be a unique
     attribute class;
   - otherwise the written name, then `written + "Attribute"`; exactly one must be a visible
     attribute class.
3. **Visibility** (C#): the target's namespace is the source file's own namespace or an ANCESTOR of
   it (`Newtonsoft.Json.Tests.Serialization` → `Newtonsoft.Json.Tests` → `Newtonsoft.Json`), or is
   named by a `using` directive of the source file; or the alias resolves it.
4. **Ambiguity**: if both `written` and `written + "Attribute"` resolve to visible attribute
   classes, the row is refused (`ambiguous`) — never picked by MIN(id).
5. Writes `target_symbol_id`, `is_cross_file` (derived from the file ids), `bindingBasis =
   'csharp-attribute-suffix-rebind'`, `reasonCode` with the proof. No `bindingPolicy` on a bound
   row; an unbound row keeps no policy (refused rows are counted, not dispositioned).

Runner: `script/m14/csharp-attribute-suffix-rebind.ts --db <store> [--apply] [--allow-live]`
(dry-run default; `--apply` refuses a `.index.lock` and the live `.tmp-csharp-lane/bb-head/` store
without `--allow-live`).

## 3. Measured on the live store (backup `.tmp-csharp-lane/pre-attr-suffix-backup.db`, 520 MB)

```
scanned 27 · bound 27 (via alias 1) · no-candidate 0 · ambiguous 0 · not-visible 0
csharp GAP 1,930 → 1,903
second run: scanned 0, bound 0 (idempotent)
```

All 27 bound to `Src/Newtonsoft.Json/JsonConstructorAttribute.cs:JsonConstructorAttribute:33`
(owner `Newtonsoft.Json`), 0 dangling. 26 via the ancestor-namespace / using rule, 1 via the
`using JsonConstructor = Newtonsoft.Json.JsonConstructorAttribute` alias.

Contract after the fix (scoped = csharp-symbol + 6,427 file-level): 108,258 = **44,193 resolved** +
12,924 external + 49,209 by_design + **1,932 GAP** (symbol 101,831 = 40,037 + 10,839 + 49,052 +
1,903; file 6,427 = 4,156 + 2,085 + 157 + 29). RAW 40.82% · NET 52.75% · internal 46.36%.

## 4. Falsifier — `script/m14/csharp-attribute-suffix-rebind-falsify.ts` (17/17 PASS)

Synthetic fixture: baseline every decorates row unbound; then
- written `JsonConstructor` + visible `JsonConstructorAttribute` (own/ancestor namespace) → BOUND;
- written name IS an attribute class (`JsonProperty`) → BOUND;
- `using` alias `JsonConstructor = Newtonsoft.Json.JsonConstructorAttribute` → BOUND via alias (1);
  (kept also in the live run: 1 row via alias);
- candidate whose super_types is `["TestFixtureBase"]` (not an attribute class) → NOT bound;
- `HiddenAttribute` exists but is not visible → NOT bound (`notVisible`);
- no attribute class anywhere → NOT bound (`noCandidate`);
- `Ambig` + `AmbigAttribute` both visible → AMBIGUOUS, NOT bound;
- second run: scanned 3, bound 0 (the 3 refusals are counted, not dispositioned).

## 5. Checker correction (same defect class, on the oracle side) and re-measure

The checker (`validation/csharp-lane/verify_csharp_whole_population.py`) judged every row by the
target's FULL name on the line; `[JsonConstructor]` does not contain `JsonConstructorAttribute`, so
after the fix it reported 27 WRONG for correct bindings. Added a `decorates` branch implementing
C# §23.2.1: a `decorates` row is OK when the target's class name OR (when the target ends in
`Attribute`) its suffix-stripped spelling occurs as an identifier on the row's line.
`verify_csharp_whole_population.py` on the fixed store:

```
examined C#-source rows 40,037
OK 39,455 · WRONG 1 · UNVERIFIABLE 581
decided 39,456 · wrong rate 0.003%
decorates 2,071 = 2,071 OK + 0 WRONG
```

The single WRONG is the pre-existing `Src/Newtonsoft.Json.Tests/FuzzRegressionTests.cs:123`
citation off-by-one (`calls`, target name absent from its line).

Falsifier re-run after the checker change: **PLANT-TARGET 300 planted → 198 caught-as-WRONG + 102
refused-as-UNVERIFIABLE, 0 STILL-OK (PASS); PLANT-TEXT 300 planted → 300 stopped reading OK, 0
false pass (PASS); PASS.** Outputs: `validation/csharp-lane/results-after-attr-suffix-2026-12-15.txt`
and `falsifier-after-attr-suffix-2026-12-15.txt`.

## 6. What this does NOT claim

- The 27 rows are the `decorates` attribute-suffix class only. The 1,902 `calls` GAP rows (receiver
  typing / unreadable arity), 1 `instantiates` and 29 file-level `uses` remain as the reconciliation
  page classified them.
- Criterion 5's 2 rows remain: the test-classification blind spot (`Newtonsoft.Json.Tests` is not a
  segment) was NOT touched (it changes the M57 `classifierEpoch` — a deliberate re-index decision).
- Criterion 2 literal per-row still fails (0 GAP rows carry `bindingPolicy`); store status is still
  `partial`.
- The checker's new `decorates` branch weakens the line test for attribute rows in the same way the
  language does; the plant falsifier re-run proves a planted wrong target still fails both spellings
  unless it is literally on the line.
