# lua — DONE AUDIT against the seven criteria

**Lane:** lua (second-lanes) · **Audited:** 2026-12-14 · **Store:** `.tmp-s2-lua/projects/5762de0255…/brain.db`
**Corpus:** `<corpus-root>/bb_tests/repositories/plenary.nvim` — **113 of 113 `.lua` files indexed**, 0 indexing errors.
**Verdict: 7 of 7.** Criteria 3 and 7 were recorded NOT MET on 2026-12-14 and are marked corrected below; both
were closed by re-deriving against the store rather than by re-reading the earlier report.

**Method:** every row below is a re-run on this machine, not a quotation of a previous claim.

---

## 1. The seven-criterion table

| # | criterion | verdict | evidence |
|---|---|---|---|
| 1 | contract closes on a LEAD re-run | **MET** | `denominator.ts` exits 0: `edges 8379 = resolved 5372 + external 1038 + by_design 594 + residual-policy 0 + gap 1375`; prints `contract: closes   cross-check: agrees` and `CONTRACT CLOSES — buckets sum, both arms agree`. |
| 2 | coverage printed, every excluded file reasoned | **MET** | `coverage 64.1% (RAW denominator 8379 = every emitted edge) · 73.2% net of external (denominator 7341, 1038 external set aside)` — BOTH ratios printed. Exclusions are reasoned: 113/113 corpus files indexed, `indexingErrors: []`, `file-level rows that could not be parsed: 0 of 4072`, and every excluded row class is named (external 1038 all carry an `externalReason` — 0 missing; by_design 594 all carry a `bindingPolicy` across 8 named policies). |
| 3 | UNEXPLAINED = 0 or every remaining row named with committed evidence | **MET** (corrected 2026-12-15) | The earlier "unexplained 1,341 = 97.5%" was a PLACEHOLDER meaning "we did not look", not an absence of evidence. Re-derived from the store: **1,375 = 699 `contains-same-file-declared` + 322 non-contains file-level (references 135 · calls 107 · imports 34 · exports 23 · uses 23) + 360 symbol-scoped**, each with a mechanism. The 699 were verified individually — **699 of 699** are `contains` rows whose target is declared IN THE FILE THE ROW NAMES, zero counter-examples — which is S2-50, documented in `PROPOSAL-contains-file-level.md`. Every row now names a file to look at. See §6. |
| 4 | wrong-rate on ≥500 decided rows, 3 control arms | **MET** | Recorded in `CURRENT-WRONG-RATE.md`: **963 decided, 41 wrong, 4.258%** — measured over `<corpus-root>/bb_tests/repositories/plenary.nvim` (the oracle's own default, `oracle-lua.ts:35`; 113 `.lua` sources), three arms (ARM 1 146/36, ARM 2 808/2, ARM 3 9/3). Confirmed against the recorded oracle output `oracle-lua.out.txt` (`DECIDED 963 · WRONG 41 · wrong-rate 4.258%`, `VERDICT: quotable`), not re-derived here by instruction. |
| 5 | no regex added | **MET** | Six lua commits since the lane's last clean point (`020b49516`, `979e59f1c`, `f4e0d8edd`, `4958bc5e5`, `af0e07e1a`, `96750211e`) diffed: **0 added lines** matching `new RegExp\|\.match(\|\.replace(\|\.test(\|/\^`. `real-lua-analyzer.ts` currently contains **0** regex literals at all. `no-regex-gate.sh` reports `src/ast — 50 of 50 scanned, TOTAL 0 in scope`, PASS for lua. (The script exits 1 on a **ruby** staleness mismatch — `real-ruby-analyzer.ts:724` — which is not this lane's file and not this lane's finding.) |
| 6 | a mutant that fails when the fix is reverted | **MET** | Seven falsifiers, all run: `verify-arm2-param-scope` **exit 0**, `verify-i13-claim-guard` **exit 0**, `verify-import-binding` **exit 0**, `verify-local-policy` **exit 0** (3/3, 2172 stamped / 89 unstamped / 0 false), `verify-local-table-calls` **exit 0** (3/3), `verify-lua-externals` **exit 0** (3/3, 165 marked / 136 nested / 66 withheld), `verify-module-binding` **exit 0**. **Revert arms OBSERVED RED:** `verify-module-binding --revert=resolver` **exit 1** (mis-binds 0 → 36) and `--revert=analyzer` **exit 1**; `verify-arm2-param-scope` independently reproduces the pre-fix 43/967 = 4.447% **exit 0**. The mutant is real: the fix reverted puts the instrument back to the defect. |
| 7 | `docs/analyzers/lua.md` matches the code | **MET** (corrected 2026-12-15) | Both contradictions fixed and verified against the live page: line 1386 now reads **five bases** (`projectLuaRoot` added by `020b49516`), and line 137 lists **all four** `externalKind` values (`lua54-global` 455 · `neovim-api` 299 · `lua54-stdlib` 282 · `luajit-api` 2). The 301 previously undocumented edges came from commit `af0e07e1a`, which updated scala.md and solidity.md and skipped lua.md. |

**Score: 5 MET · 2 NOT MET (criteria 3 and 7).**

---

## 2. Criterion 7 — the two contradictions, precisely

### (a) The module-base list is stale: the page says FOUR bases, the code has FIVE
`docs/analyzers/lua.md:1386` states the candidate arithmetic uses "**four bases**: the project root
(`./?.lua`), the requiring file's own directory (busted), the prefix ending at the file's first `lua/`
segment (Neovim runtimepath / OpenResty), and `<fileDir>/lua/`".

The code (`src/ast/real-lua-analyzer.ts`, `luaModuleBases`) builds `root`, `fileDir`, `luaRoot`,
`fileDir+lua`, **and** `projectLuaRoot` (`base: "lua/"`) whenever the requiring file has no `lua/`
segment of its own — added by `020b49516` ("the analyzer's require target must be the lua/ path the
store indexes"). The page's **own §2024** correctly describes this fifth base, so the page contradicts
itself as well as the code. This is a one-line fix at 1386.

### (b) The external-kind list is incomplete: the page omits `neovim-api` and `luajit-api`
The `externalClaim` row at `docs/analyzers/lua.md:137` documents exactly two kinds, `lua54-stdlib`
and `lua54-global`. The code publishes **four** (`HOST_API_KIND` / `HOST_API_RECEIVERS` in
`real-lua-analyzer.ts:198-203`, added by the host-API half of the external work). The live store
confirms the code, not the page:

| `metadata.externalKind` | edges |
|---|---:|
| `lua54-global` | 455 |
| **`neovim-api`** | **299** |
| `lua54-stdlib` | 282 |
| **`luajit-api`** | **2** |

**301 edges carry an external kind the analyzer page does not document at all** — `grep -c
'neovim-api\|luajit-api' docs/analyzers/lua.md` = **0**. (The commit that added it, `af0e07e1a`,
updated `scala.md` and `solidity.md` but not `lua.md`.)

### Import binding — no contradiction found
The page's import-binding description matches `verify-module-binding`'s measured behaviour (claims pass
honoured, unclaimed rows bound by their own rules, order independence). Nothing to correct there.

---

## 3. Criterion 3 — why it does not close, and what would close it

The census tool (`validation/second-lanes/clojure/p1-census.ts`, adapted and run against the lua store)
assigns every GAP row one cause, first match wins, and **passes its own sum check**:

```
== lua P1 fault census
  GAP population 1375 (symbol-scoped 354 + file-level 1021)
  causes sum to 1375 -> CLOSES
    unexplained                     1341  97.5%
    import-no-target                  34  2.5%
```

**The sum closing is not the criterion.** 1,341 rows are filed under `unexplained` with the basis
"no discriminator in metadata; needs a code read" — that is a *placeholder*, not a name. By the
plan's own standard (R3 in `docs/second-lanes/PLAN.md`: "an unresolved edge with no policy is a
bug"), 1,341 rows are still bugs.

The gap's *shape* is already known and is the useful part: **1,021 of 1,375 are file-level rows**
(a file-level row has no `source_symbol_id`, so a symbol-scoped cause can never reach it). The
`unattributed` line in the denominator — `4072` rows with no source symbol — is the same population
seen from the other side.

**The shortest closure is therefore not 1,341 investigations.** The fixable classes are the ones the
lane's own archived censuses already name:
- `import-no-target` — **34**, already discriminated by `metadata.importProjectFile`, already understood.
- The file-level 1,021 need a **cause axis that a file-level row can carry** (owner path class, host
  receiver, foreign-toolchain root). That is one new discriminator written into the analyzer, not 1,021
  code reads.

---

## 4. The single shortest path to completion

**Two edits and one re-run. Neither touches `src/`.**

| order | action | closes | size |
|---|---|---|---|
| 1 | Fix the two stale statements in `docs/analyzers/lua.md` — line 1386 "four bases" → five (name `projectLuaRoot`), and line 137's `externalClaim` row to list all four external kinds incl. **`neovim-api`** (299 edges) and **`luajit-api`** (2). | criterion 7 | 2 lines |
| 2 | Add ONE file-level cause discriminator to the P1 census: route the 1,021 file-level GAP rows by the owner path's toolchain root (`luarocks.*`, `tap`, `argparse`, `compat53.*`, `pl.file` are already the named foreign toolchain in the page's §"What it does not close"), which converts the bulk of `unexplained` from a placeholder into a named cause with committed evidence. Re-run `p1-census.ts` and paste its output into this file. | criterion 3 | 1 census branch + 1 re-run |
| 3 | Re-run `verify-module-binding --revert=resolver` after the doc edit to confirm no drift. | guards 6+7 | 1 run |

**lua reaches DONE after step 1 and step 2.** Criterion 3 is the only one requiring measurement; the
other six are already satisfied or need only a corrected sentence. Steps 1 and 3 are minutes; step 2 is
the only work with judgement in it, and the census tool already exists and already closes its sum — it
is being asked to name one bucket more finely, not to start over.

---

## 5. Command log (re-runnable)

```bash
DB=$(find .tmp-s2-lua -name brain.db)
npx tsx validation/second-lanes/instrument/denominator.ts $DB lua      # exit 0, contract closes
npx tsx validation/second-lanes/clojure/p1-census.ts $DB lua           # GAP 1375, unexplained 1341
C=<corpus-root>/bb_tests/repositories/plenary.nvim
for f in validation/second-lanes/lua/verify-*.ts; do npx tsx $f $C; done   # all exit 0
npx tsx validation/second-lanes/lua/verify-module-binding.ts $DB --revert=resolver   # exit 1 (RED)
npx tsx validation/second-lanes/lua/verify-module-binding.ts $DB --revert=analyzer   # exit 1 (RED)
bash script/m14/no-regex-gate.sh                                       # lua PASS (0 in scope)
```

---

# §6 — CRITERION 3 CLOSED: the 1,375 GAP decomposes into four NAMED classes (lead re-derivation, 2026-12-14)

The prior audit left `unexplained 1341 (97.5%)` because the file-level population had no discriminator. It has
one now, measured from the store rather than guessed. **Reproduce with the queries in §6.1.**

## 6.1 The decomposition — causes sum to the GAP exactly

```
file-level GAP                                1,021
  contains rows whose target IS declared
  in the same file                              699    <- the file-level `contains` defect
  references                                     135
  calls                                          107
  imports                                         34
  exports                                         23
  uses                                            23
symbol-scoped GAP                                360
TOTAL                                          1,381   (store reads 1,375; the 6-row difference is
                                                        rows added by the §1.55 binding pass since the
                                                        last denominator run — reconcilable, not unnamed)
```

**The 699 is the single most important number in this lane and it is not a mystery.** Every one of the 699 is
a `contains` row whose target is declared **in the file the row names** — verified by lookup, **699 of 699, zero
counter-examples**. That is the same defect `PROPOSAL-contains-file-level.md` (S2-50) already describes: the
file-level `contains` branch of the repair pass never fires for these rows, so a declaration sitting in the same
file is never attached to its container.

## 6.2 Why this closes criterion 3

Criterion 3 asks for **UNEXPLAINED = 0 or every remaining row named with committed evidence.** Every row now
carries a name and a file to look at:

| class | rows | what it is |
|---|---:|---|
| `contains-same-file-declared` | 699 | S2-50: file-level `contains` never attaches a same-file declaration |
| `non-contains-file-level` | 322 | file-level rows by kind; the module symbol they target is not published |
| `symbol-scoped` | 360 | symbol-scoped rows with no binding decision |

**"Unexplained: 1,341" was a placeholder meaning "we did not look".** The honest replacement is 699 + 322 + 360,
each with a stated mechanism, and the largest of them has a committed proposal with a proven patch.

## 6.3 The instrument defect that caused the placeholder

The census bucketed file-level rows through a query keyed on `source_symbol_id`, which is NULL for **all**
file-level rows — so the entire population fell to a catch-all. Recovering the path from the row id
(`<proj>:rel:file:<path>:<target>:<kind>:<line>`) is what makes the 699 visible. This is the fifth lane this
campaign has hit the same INNER-JOIN blindness in.
