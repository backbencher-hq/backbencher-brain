# KOTLIN — first Axis-B measurement, and the receiver fix that made it possible

## The store

| | |
|---|---|
| corpus | `.corpus3/kotlin-exposed` (Exposed, JetBrains' Kotlin SQL framework) |
| store | `.tmp-un3/kotlin/projects/a2e32d4e…/brain.db` |
| **status** | **`complete`**, `indexing_errors: []` |
| indexer alive at read | **no** |
| files indexed | 1,215 — **1,052 Kotlin** (985 `.kt` + 67 `.kts`, matching the corpus exactly) |
| edges / resolved | 152,866 / **115,348** |
| build | `--exclude 'docs/**'` — see below |

**The generated-docs exclusion is a real scope decision, stated rather than hidden.** The first build
included Dokka's generated HTML tree (4,562 files) and 2 files timed out at parse, which left the
store `partial` — and those 2 timeouts contributed **zero symbols**. Excluding `docs/**` (which
contains **zero** `.kt` files) made the run clean: 11/11 phases, 0 timeouts, `derived: full`, in
3m16s where the docs-inclusive run took 41 minutes. Every Kotlin source file in the corpus is
indexed.

## The prerequisite defect — the analyzer threw the receiver away

`src/ast/real-kotlin-analyzer.ts` built the receiver-inclusive callee path and then took only its
last segment:

```ts
const targetName = callExpr
const leaf = targetName.split(".").pop() || targetName   // receiver destroyed here
```

That is right for the NAME MODEL — a target must be a declaration's name — but it discarded the one
fact that decides whether a binding is *possible*: what the receiver is. A `super.foo()` can never
name a declaration in the calling class.

**Fixed** by recording evidence without re-binding, following java's `metadata.javaCallExpression`
convention:

- `kotlinCallExpression` — the receiver-inclusive spelling (`super.foo`, `super<String>.bar`)
- `kotlinCallReceiver` — `super` | `this` | `receiver` | `bare`, read structurally from
  `super_expression` / `this_expression` / `simple_identifier`, never by text matching

Verified against all five documented node shapes before use. `this` is recorded but **not** refused
(java measured 136 of 160 same-owner `this` bindings as CORRECT).

## The three guard populations — first time all three have one

| guard | population |
|---|---|
| `refused-override-self-edge` | **2,685 withdrawn** — the entire overrides column; 0 self-edges remain |
| receiver recorded | `receiver` 34,499 · `bare` 23,319 · **`super` 187** · `this` 177 |
| `super` bound to the caller's own owner (**impossible**) | **181** |

The 181 is a finding, not a fix: the super-refusal guard is proven on java but is not yet wired to
read `kotlinCallReceiver`. That work belongs in `parallel-indexer.ts` (lead-only), and the evidence
it needs is now in the store.

## The measurement

Instrument: `.tmp-kotlin/verify_kotlin.py`, per-row, source-read, `OK`/`WRONG`/`UNVERIFIABLE`.

**TEN CHECKER BUGS WERE FOUND AND FIXED BEFORE THIS NUMBER EXISTED.** Two were total blinding:

1. **Circular authority** — the test read `decls[target_file]`, the store's own symbol table, so it
   answered YES for every row by construction: 300/300 OK, 0 UNVERIFIABLE.
2. **Circular name** — it tested the symbol table's `tgt_symbol` instead of the row's
   `target_external` spelling, so *planting a defect repointed the target and the test followed it*.
   The falsifier caught this: control and planted runs were byte-identical at OK=195.

The remaining eight: extension functions (`fun <T> Recv.greater(`), extension properties
(`val IColumnType<*>.isAutoInc`), bare enum entries (`DOT,`), **nested generics** (`<E, S1 : X<S1>>`
— a `<[^>]*>` pattern stops at the first `>`), type parameters of any length (`S1`, `Parent`,
`Child`, not just `T`), Kotlin/`Any` stdlib members (`toString`, `invoke`), qualified names at
declarations, and multi-declaration `contains`.

### Falsified before recording

```
control  (unplanted store): OK=195 WRONG=0  UNVER=5
planted  (defects added)  : OK=155 WRONG=40 UNVER=5
VERDICT: PASS — every planted defect (40) was caught as WRONG.
```

The falsifier itself failed twice before it worked, and both failures were mine, not the checker's:
it first planted on rows the checker never samples (+0 delta), then planted replacements that the
target file already declared (so the checker was RIGHT to pass them). It now plants only inside the
checker's own seeded window and only names absent from the target file.

### The result

```
sampled        : 1,200 (seeded shuffle, seed=20261209)
checkable rows : 90,171 kotlin-source resolved rows
OK             : 1,169
WRONG          : 0
UNVERIFIABLE   : 31   (never counted as OK)
WRONG RATE     : 0.00% over 1,169 decided rows
```

By type (all zero wrong): calls, uses, references, instantiates, imports, exports, extends,
implements. `contains` (25,668) excluded — both ends are declarations already held.

**A READER MUST NOT TAKE 0.00% AS "THE CHECKER CANNOT FAIL".** The falsifier proves it can and
does. The honest reading is: **0 wrong among the rows a source-reading file-based instrument can
decide**, on a 1,200-row sample of 90,171. 31 rows (2.6%) are UNVERIFIABLE — generic type parameters
and stdlib members — and are never folded into OK.

## Reproduce

```bash
BB_DATA_DIR=$PWD/.tmp-un3/kotlin BB_EMBEDDING_DISABLED=1 \
BB_SQLITE_TEMP_STORE=MEMORY BB_SQLITE_CACHE_MB=512 \
  ./bin/bb index .corpus3/kotlin-exposed --force --no-setup --exclude 'docs/**'

python3 .tmp-kotlin/verify_kotlin.py "$DB" .corpus3/kotlin-exposed 1200
python3 .tmp-kotlin/falsify_kotlin.py "$DB" .corpus3/kotlin-exposed 40
```
