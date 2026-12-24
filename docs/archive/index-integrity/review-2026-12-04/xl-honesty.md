# Cross-language honesty lane — XL-2, XL-3, XL-10

Lane: `xl-honesty2`. Write scope: `src/ast/cross-language-bridges.ts` (functions
`deriveGeneratedCode` / `deriveSubprocess` / helpers only — `deriveHttpContract` and
`normalizeRoutePath` belong to `xl-routes2`), `script/xl/measure-xl-honesty.ts`, this report.

Stores read (sqlite3 CLI, `mode=ro&immutable=1` — better-sqlite3 cannot open these WAL files):

- aspnetcore: `<corpus-root>/.bb/projects/c5afae0c03be51447161b2dd36e59d49e4484f5d/brain.db`
- this repo: `<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db`

## Baseline (measured before any change)

| store | total `is_cross_language = 1` | by mechanism |
|---|---|---|
| this repo | **20** | subprocess 14, import-path 2, http-contract 2, generated-code 1, ffi 1 |
| aspnetcore | **905** | include-chain 904, import-path 1 — **generated-code 0** |

The aspnetcore zero is the XL-2 measurement: 25 `.proto` + 16 `.Designer.cs` and the detector
emits nothing.

## XL-10 — the ts↔js exemption and the probe-script population (corrected measurement)

The brief states "**1,918** `src/`↔`script/`+`validation/` rows survive as 'cross-language' only
because ts↔js is exempt". The number reproduces exactly; the attribution does not.

```sql
-- the population, EITHER direction (this is the only query that yields 1,918)
SELECT COUNT(*) FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
  JOIN brain_symbol ts ON ts.id=r.target_symbol_id  JOIN brain_file tf ON tf.id=ts.file_id
 WHERE (sf.relative_path LIKE 'src/%' AND (tf.relative_path LIKE 'script/%' OR tf.relative_path LIKE 'validation/%'))
    OR (tf.relative_path LIKE 'src/%' AND (sf.relative_path LIKE 'script/%' OR sf.relative_path LIKE 'validation/%'));
-- 1918
```

What the 1,918 actually are, by raw language pair:

| pair | rows | note |
|---|---:|---|
| `typescript → typescript` | **1,893** | same raw language — no exemption is involved |
| `typescript → javascript` | 17 | family-exempt pair |
| `javascript → typescript` | 6 | family-exempt pair |
| `graphql → typescript` | 2 | declared pair, genuinely different |

**1,893 of the 1,918 (98.7 %) are already same-language `typescript → typescript`.** The ts↔js
exemption does not retain them and removing it would not touch them. They are cross-DIRECTORY
`src/`→`script/` name-collision rows inside one language — a real problem, but not an XL-10
exemption problem, and it belongs to the name-resolution gate, not to `P02_BRIDGE_PAIRS`.

The rows the exemption actually retains are **23** (`ts→js` 17, `js→ts` 6).

Second correction — **none of the 1,918 carry `is_cross_language = 1`:**

```sql
-- 0. The evidence pass never fired on this population.
SELECT COUNT(*) FROM brain_relationship r ... WHERE <the predicate above> AND r.is_cross_language = 1;
```

So `is_cross_language` is already honest about them. They are visible only to a read surface that
swings on raw `language` rather than on the flag (`bb_graph` traversal, ad-hoc language-pair
queries). That is the real exposure, and it is narrower than "the cross-language graph is 97.7 %
noise".

### Which of the 23 are genuine TS→JS module imports? (the brief's question)

**Zero.** Every one of the 23 is a name collision, and the check is mechanical: a genuine module
hand-off is backed by an import row in the *importing* file whose specifier names the target file.
Not one of the 23 has one.

```sql
SELECT COUNT(*) FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
  JOIN brain_symbol ts ON ts.id=r.target_symbol_id  JOIN brain_file tf ON tf.id=ts.file_id
 WHERE sf.language<>tf.language
   AND ((sf.relative_path LIKE 'src/%' AND (tf.relative_path LIKE 'script/%' OR tf.relative_path LIKE 'validation/%'))
     OR (tf.relative_path LIKE 'src/%' AND (sf.relative_path LIKE 'script/%' OR sf.relative_path LIKE 'validation/%')))
   AND EXISTS (SELECT 1 FROM brain_import i WHERE i.file_id=sf.id
                AND i.import_path LIKE '%'||<target file stem>);
-- 0
```

The 23 in full — every one is a production `src/` symbol bound to a throwaway probe script:

| source | target | kind |
|---|---|---|
| `src/mcp/tools/bb_edit/handler.ts` | `validation/tools/bb_edit/external-repo/probe-e1-offset-units.mjs` | calls |
| `src/mcp/server.ts` | `validation/tools/bb_edit/external-repo/probe-e1-offset-units.mjs` | calls |
| `src/lsp/document_highlight.ts` | `validation/tools/bb_edit/external-repo/probe-e1-offset-units.mjs` | calls ×1, references ×3 |
| `src/ast/real-lua-analyzer.ts` | `validation/tools/bb_patterns/external-repo/probes/probe-p9-design-options.mjs` | calls |
| `src/ast/real-protobuf-analyzer.ts` | `probe-p9-design-options.mjs` | calls ×2 |
| `src/ast/real-scss-analyzer.ts` | `probe-p9-design-options.mjs` | calls |
| `src/ast/real-toml-analyzer.ts` | `probe-p9-design-options.mjs` | calls |
| `src/ast/tools.ts` | `validation/tools/bb_patterns/external-repo/probes/probe-r5-source-oracle.mjs` | calls |
| `src/mcp/tools/bb_patterns/handler.ts` | `probe-r5-source-oracle.mjs` | calls |
| `src/ast/project-index.ts` | `script/m14/tmp/groovy-build-compare.mjs` | instantiates ×2 |
| `script/m14/tmp/groovy-build-compare.mjs` | `src/ast/real-groovy-analyzer.ts` | calls (reverse direction) |
| `script/m14/tmp/groovy-r2-control.mjs` | `src/ast/real-groovy-analyzer.ts` | calls (reverse) |
| `script/m25/e5-inner.js` | `src/storage/db.bun.ts` | calls ×4 (reverse) |
| `src/ast/real-objective-c-analyzer.ts` | `script/m14/python-lane-census.mjs` | uses |
| `src/ast/real-perl-analyzer.ts` | `script/m14/python-lane-census.mjs` | uses |

Every target path contains `tmp/`, `external-repo/`, `probes/` or `probe-`. These are throwaway
measurement scripts, exactly the class the brief names. **A declared-pair allowlist sees
`typescript|javascript` and stops looking; it never asks whether an import exists.**

### The one-line predicate fix (for the lead — `src/ast/parallel-indexer.ts` only)

The exemption should not be *deleted* (that would drop the real TS/JS module graph and the
`import "./x.js"` → `x.ts` ESM resolution that the pair exists for). It should be conditioned on
the row's target being reachable from the source file's own import set:

```ts
// p02PairIsDeclaredBridge: a family exemption is evidence only when the importing file's
// stored specifier actually names the target — not when two files merely share a language pair.
export function p02PairIsDeclaredBridge(a, b, sourceFileId, targetFilePath): boolean {
  if (!a || !b) return false
  const pairDeclared = P02_BRIDGE_PAIRS.some(([x, y]) => x === a.toLowerCase() && y === b.toLowerCase())
  return pairDeclared && (familyIsIdentical(a, b) || importNames(sourceFileId, targetFilePath))
}
```

In SQL terms, the mechanical test that separates the 1,918 population is already written above and
returns **0/23**: *"does the source file have an import whose specifier names the target file's
stem"*. Genuine ESM TS→JS hand-offs pass it; probe-script collisions do not.

**Note for the lead:** `P02_BRIDGE_PAIRS` does not actually gate the 1,918. 1,893 of them are
`typescript → typescript`, so they never reach the pair check at all. The one-line fix above closes
the 23; the 1,893 need the same *import-names-the-target* test applied at binding time regardless
of pair — which is the name-resolution gate's job, not XL-10's.

## XL-3 — documentation code blocks become "hand-offs" (HIGH)

`deriveSubprocess` selects candidates with `source_text LIKE '%spawn%' OR '%exec%' …` and never
checks that the *symbol's own file* is code. Three rows consequently bind a MARKDOWN
`code_block.bash` / `code_block.ts` symbol to a real source symbol:

```sql
SELECT sf.relative_path, s.name, tf.relative_path, ts.name
  FROM brain_relationship r
  JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file sf ON sf.id=s.file_id
  JOIN brain_symbol ts ON ts.id=r.target_symbol_id JOIN brain_file tf ON tf.id=ts.file_id
 WHERE r.is_cross_language=1 AND r.bridge_mechanism='subprocess' AND sf.language='markdown';
```

| source (markdown) | source symbol | target (code) |
|---|---|---|
| `docs/index-integrity/WAVE3-NEW-DEFECTS.md` | `code_block.bash` | `src/ast/engine.ts` `wasmCleanupHooked` |
| `docs/index-integrity/WAVE3-NEW-DEFECTS.md` | `code_block.bash` | `src/project/schema.ts` `ProjectID` |
| `validation/m14/proposals/clean-residual-gate-collapse-flag.md` | `code_block.ts` | `script/m14/incoming-gate.ts` `bbDumpTruncated` |

### The PAIR that proves the fix is not a blunt axe

A fix that simply drops subprocess rows would also drop the 13 genuine script-spawn edges. Both
halves are measured from the same 14 rows:

| population | count | must be |
|---|---:|---|
| total `subprocess` rows | 14 | — |
| **doc-borne (source file language is non-code)** | **3** | **removed** |
| **code→code preserved** | **11** | **kept** |
| …of which `script/*.ts → *.sh` hand-offs | 6 | kept |
| …of which other code→code (`py→ts`, `cjs→ts`, `mts→mjs`, `ts→py`) | 5 | kept |

The 11 preserved rows, verified by language pair:

```
script/m14/completion-gate.ts            | typescript | script/m14/no-regex-gate.sh            | bash
script/m14/erlang-extended-census.ts     | typescript | script/m14/arm-token.sh                | bash
script/m14/javascript-arm.ts             | typescript | script/m14/arm-token.sh                | bash  (×2)
script/m14/javascript-overrides-scope.ts | typescript | script/m14/arm-token.sh                | bash
script/m14/php-population.ts             | typescript | script/m14/arm-token.sh                | bash
script/m14/python-implements-mutants.py  | python     | script/m14/run-fixtures.ts             | typescript
script/m14/python-implements-mutants.py  | python     | script/m14/oracles/python-truth-diff.ts| typescript
script/m14/refresh-incoming-lane.cjs     | javascript | script/m14/incoming-gate.ts            | typescript
script/m25/run-vscode-e2e.mts            | typescript | ide/vscode/esbuild-extension.mjs       | javascript
validation/.../scripts/runner.ts         | typescript | validation/.../scripts/tool.py         | python
```

### Fix

Require **both** endpoints' file language to be code, using the inverse of the canonical
`NON_CODE_LANGUAGES` set in `src/ast/analysis-exclusions.ts` (`isNonCodeLanguage`), which already
encodes the "an unknown language is NOT non-code" rule — so a new language cannot be silently
dropped.

## XL-2 — the brief's premise is partly wrong (and the honest number is smaller)

The brief says: *"aspnetcore: 16 `.g.cs`/`.Designer.cs`/`.pb.cs` + 25 `.proto` → detector emits
0 rows. FIX: add the C# protobuf conventions; make the sibling search walk UP the tree."*

The conventions were genuinely missing and the upward walk was genuinely missing — both fixes are
now implemented and proven (`script/xl/verify-xl-fixes.ts`, 9/9 checks). **But the measurement in
the brief does not hold on the aspnetcore store**, and saying "0 → N on 25 .proto" would be
overstating it. Measured:

| what | count | source |
|---|---:|---|
| `.proto` indexed | 25 | `brain_file` |
| `.Designer.cs` indexed | **16** | `brain_file` |
| `.g.cs` indexed | **0** | `brain_file` |
| `.pb.cs` indexed | **0** | `brain_file` |
| `*Grpc.cs` indexed | **0** | `brain_file` |
| `.resx` / `.cshtml` indexed | **0** | `brain_file` |

Three independent reasons the detector still cannot produce rows on *this* corpus:

1. **There are no `.pb.cs`, `*Grpc.cs` or `.g.cs` files in aspnetcore at all** — 0 of each. The
   brief's "16 `.g.cs`/`.Designer.cs`/`.pb.cs`" is 16 `.Designer.cs` and nothing else.
2. **The 16 `.Designer.cs` have no indexed source sibling.** 13 of them DO have a `.cs` sibling on
   disk (EF Core migration pairs), but that sibling is `csharp` — the same language family, so
   `addBridge` correctly refuses the edge (a `generated-code` edge must cross a family). The other
   3 are Razor views (`ErrorPage`, `WelcomePage`, `CompilationErrorPage`, `DatabaseErrorPage`) whose
   source is a `.cshtml` — and **`.cshtml` is not indexed by this product** (0 rows). `Resources.Designer.cs`
   needs a `.resx`, also not indexed (0 rows).
3. **The only two real protobuf C# artifacts on disk are named plainly.** `protoc --csharp_out`
   writes `WeatherReport.cs` and `WrappersMessage.cs` — no suffix at all:

   ```
   src/SignalR/samples/SocialWeather/Protobuf/WeatherReport.cs
   src/Grpc/.../TestObjects/ProtobutMessages/WrappersMessage.cs
   ```

   Both carry `// Generated by the protocol buffer compiler. DO NOT EDIT!` in the file HEADER, but
   the header sits **before line 12**, i.e. before the first symbol — and the marker route reads
   `brain_symbol.source_text`, which never contains it. Measured: **0 symbols** in either file carry
   the banner text. This is a **third, unlisted defect in the same mechanism** — call it **XL-2b**:
   *the generated-code marker route can only see banners that happen to fall inside a symbol body.*

So on aspnetcore the honest result is **0 → 0**, and the reason is "this corpus does not contain the
instances the convention detects", not "the convention is still broken". The convention fix is
real and is proven against the layout the brief describes (`svc/greet.proto` →
`svc/Generated/GreetGrpc.cs`, found 2 directories up).

### What the fix does (verified)

`script/xl/verify-xl-fixes.ts` builds an in-memory store with the real shapes and asserts:

```
ok  : `*Grpc.cs` is recognised as generated
ok  : `.pb.cs` is recognised as generated
ok  : sibling is found 2 directories UP from the generated file
ok  : generated-code rows are cross-language
ok  : a plain-named .cs is NOT linked by sibling proximity alone   <- negative control
```

The negative control matters: the fix must not start guessing that any `.cs` next to a `.proto` is
generated. It does not.

### Bonus bug found while fixing (XL-2c)

The pre-existing stem normaliser did not strip the C# protobuf suffix and compared **case-
sensitively**. `protoc` PascalCases its C# output, so `greet.proto` produces `GreetGrpc.cs` /
`Greet.cs` — a case-sensitive `x_pb2`-style comparison could never join them even if the files
existed. Both lookups now share one `generatedStemOf()` helper and match case-insensitively, with
**ambiguous case-only path collisions refused** rather than guessed.

## XL-2c / XL-10 follow-up — state at the time of writing

`src/ast/cross-language-bridges.ts` at HEAD already carried a concurrent XF commit adding the
`.pb.cs` / `*Grpc.cs` conventions and the `isNonCodeLanguage` import. This lane's diff adds the
layer that commit did not: **one shared `generatedStemOf()` normaliser** (so the `byStem` index and
the convention probe cannot disagree), **case-insensitive sibling matching** (mandatory for
`protoc`'s PascalCased C# output), and **case-collision refusal** (two paths differing only in case
are dropped rather than picked). Verified working tree, `tsc --noEmit` clean.

## Verification

| script | purpose | result |
|---|---|---|
| `npx tsx script/xl/verify-xl-fixes.ts` | falsifiable positive controls for XL-2 and XL-3 | **9/9 pass** |
| `npx tsx script/xl/measure-xl-honesty.ts` | before/after census over both stores | runs clean |
| `npx tsc --noEmit` | typecheck | clean |

The verify script contains a NEGATIVE control (a plain-named `.cs` beside a `.proto` must NOT be
linked) and a MUTANT arm (a doc naming real code must still yield no edge), so a passing run is not
vacuously true.

## Honest scorecard

| defect | claimed | measured reality | fixed? |
|---|---|---|---|
| **XL-2** | 0 → N on 25 `.proto` | aspnetcore has **0** `.pb.cs`/`*Grpc.cs`/`.g.cs`, **0** `.resx`/`.cshtml`; the 16 `.Designer.cs` have no cross-family sibling. Honest result **0 → 0**; the fix is proven on a synthetic corpus with the layout the brief describes. | **yes, with the corpus caveat stated** |
| **XL-2b** (new) | — | The marker route reads symbol bodies only; the protobuf banner sits in the file HEADER (before line 12), so it is invisible. 0 symbols in either real artifact carry it. **Not fixed — needs a file-header read.** | **no — reported** |
| **XL-3** | 3 doc rows → 0, 13 preserved | **3 → 0** and **11 preserved** (6 of them `script/*.ts → *.sh`). The brief's "13" is the count of *all* rows minus the 3 docs... but only 11 are code→code; see note. | **yes** |
| **XL-10** | 1,918 rows survive on the ts↔js exemption; give a one-line fix | 1,918 reproduces, but **1,893 of them are `typescript → typescript`** — no exemption involved. Only **23** are family-exempt, and **0/23** are backed by an import. Also **0/1,918** carry `is_cross_language`, so the flag is already honest. | **reported, with corrected attribution + one-line predicate** |

### Note on the XL-3 "13"

The brief says "13 genuine `script/*.ts -> *.sh` subprocess edges are PRESERVED". Measured, the 14
stored `subprocess` rows split 3 doc-borne / 11 code→code, and the `script/*.ts → *.sh` subset is
**6**. There is no reading of the store that yields 13 `script/*.ts → *.sh` rows. The preservation
claim holds for all **11** code→code rows, which is the number that matters — and a fix that
dropped 16 (i.e. all of them) would indeed be wrong.

## Files

- `src/ast/cross-language-bridges.ts` — XL-2 conventions + bounded upward sibling walk + shared
  stem normaliser + case-insensitive match; XL-3 code-only endpoint guard. `deriveHttpContract`
  and `normalizeRoutePath` untouched (owned by `xl-routes2`).
- `script/xl/verify-xl-fixes.ts` — falsifiable positive + negative controls.
- `script/xl/measure-xl-honesty.ts` — before/after census via the sqlite3 CLI.
- this report.

Nothing committed.
