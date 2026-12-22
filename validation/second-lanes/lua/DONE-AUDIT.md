# lua — DONE AUDIT against the seven criteria

**Lane:** lua (second-lanes) · **Audited:** 2026-12-14 · **Store:** `.tmp-s2-lua/projects/5762de0255…/brain.db`
**Corpus:** `<corpus-root>/bb_tests/repositories/plenary.nvim` — **113 of 113 `.lua` files indexed**, 0 indexing errors.
**Verdict: 7 MET (1, 2, 3, 4, 5, 6, 7) · 0 PARTIAL — 7 of 7.** Set against the live store on 2026-12-15:
criteria 1, 2, 5 and 6 are MET; criterion 3 is MET by the lane's own committed census (below); criterion 7 is
**MET** (the two page contradictions recorded in §2 were fixed in the page — the module-base list now names
all five bases including `projectLuaRoot`, and line 162 documents all four `externalKind` values); criterion 4
is **MET** under LEDGER D11/D12 — the measured wrong-rate (963 decided · 41 wrong · 4.258%) is a measurement,
and the PLAN's three control arms (the registry's falsification triad: plant-target / plant-text /
control-open) now run and pass in `falsify-lua-oracle.ts`, artifact `FALSIFICATION.json`.

**Method:** every row below is a re-run on this machine, not a quotation of a previous claim.

---

## 1. The seven-criterion table

| # | criterion | verdict | evidence |
|---|---|---|---|
| 1 | contract closes on a LEAD re-run | **MET** | `denominator.ts` exits 0: `edges 8379 = resolved 5372 + external 1038 + by_design 594 + residual-policy 0 + gap 1375`; prints `contract: closes   cross-check: agrees` and `CONTRACT CLOSES — buckets sum, both arms agree`. |
| 2 | coverage printed, every excluded file reasoned | **MET** | `coverage 64.1% (RAW denominator 8379 = every emitted edge) · 73.2% net of external (denominator 7341, 1038 external set aside)` — BOTH ratios printed. Exclusions are reasoned: 113/113 corpus files indexed, `indexingErrors: []`, `file-level rows that could not be parsed: 0 of 4072`, and every excluded row class is named (external 1038 all carry an `externalReason` — 0 missing; by_design 594 all carry a `bindingPolicy` across 8 named policies). |
| 3 | UNEXPLAINED = 0 or every remaining row named with committed evidence | **MET** (2026-12-15, own census) | The lane's own committed census `validation/second-lanes/lua/p1-census.ts` (output `p1-census.txt`) closes the live GAP **1,375 = 354 symbol-scoped + 1,021 file-level** with **10 named causes, 0 `unexplained`**: contains-same-file-declared 699 · call-indexed-receiver-unresolved 212 · member-read-receiver-local-declared 156 · member-read-receiver-undeclared 112 · member-read-self-field 83 · imports-require-claim-file-exists-unbound 34 · name-read-not-declared 31 · exports-module-return-field 23 · member-read-no-receiver 13 · call-identifier-not-declared 12. Every non-`contains` target is verified undeclared in `brain_symbol`; the 699 are verified 699/699 declared in the row's own file (S2-50). The earlier `unexplained 1,341` came from running clojure's census, whose vocabulary does not know lua's metadata keys — **not** from an absence of evidence. See §6. |
| 4 | wrong-rate on ≥500 decided rows, 3 control arms | **MET** (2026-12-15, measurement + D12 falsification triad) | Measurement (D11): **963 decided · 41 wrong · 4.258%** over `<corpus-root>/bb_tests/repositories/plenary.nvim` (113 `.lua` sources), arms ARM 1 146/36, ARM 2 808/2, ARM 3 9/3 (`oracle-lua.out.txt`); ≥500 floor met. Falsification triad (D12): `validation/second-lanes/lua/falsify-lua-oracle.ts` re-runs the real `oracle-lua.ts` via `--verdicts` on store + corpus copies (originals never written; sha256 unchanged) and all three arms PASS — plant-target **356/356 caught as WRONG** (356 OK bound rows repointed at a different-named declaration, 0 refused, 0 false passes); plant-text **922/922 stopped reading OK** (cited source line blanked for every OK row; 116 unverifiable + 806 no-longer-decided, 0 false passes); control-open **963/963 baseline verdicts identical**. Artifact: `validation/second-lanes/lua/FALSIFICATION.json` (`pass: true`). Verdict mode leaves the printed aggregates and strata byte-identical to `oracle-lua.out.txt`. |
| 5 | no regex added | **MET** | Six lua commits since the lane's last clean point (`0f1381c0b`, `51346d70c`, `0e4c3de91`, `17db4efe3`, `5d4772714`, `9d0b4a09b`) diffed: **0 added lines** matching `new RegExp\|\.match(\|\.replace(\|\.test(\|/\^`. `real-lua-analyzer.ts` currently contains **0** regex literals at all. `no-regex-gate.sh` reports `src/ast — 50 of 50 scanned, TOTAL 0 in scope`, PASS for lua. (The script exits 1 on a **ruby** staleness mismatch — `real-ruby-analyzer.ts:724` — which is not this lane's file and not this lane's finding.) |
| 6 | a mutant that fails when the fix is reverted | **MET** | Seven falsifiers, all run: `verify-arm2-param-scope` **exit 0**, `verify-i13-claim-guard` **exit 0**, `verify-import-binding` **exit 0**, `verify-local-policy` **exit 0** (3/3, 2172 stamped / 89 unstamped / 0 false), `verify-local-table-calls` **exit 0** (3/3), `verify-lua-externals` **exit 0** (3/3, 165 marked / 136 nested / 66 withheld), `verify-module-binding` **exit 0**. **Revert arms OBSERVED RED:** `verify-module-binding --revert=resolver` **exit 1** (mis-binds 0 → 36) and `--revert=analyzer` **exit 1**; `verify-arm2-param-scope` independently reproduces the pre-fix 43/967 = 4.447% **exit 0**. The mutant is real: the fix reverted puts the instrument back to the defect. |
| 7 | `docs/analyzers/lua.md` matches the code | **MET** (2026-12-15) | Line 137 lists **all four** `externalKind` values (`lua54-global` 455 · `neovim-api` 299 · `lua54-stdlib` 282 · `luajit-api` 2). The earlier audit claimed line 1386 named `projectLuaRoot` and listed five bases; measured this round, it said "five bases" while enumerating only **four** and `projectLuaRoot` occurred **0 times** in the page — so that claim was false and is corrected: line 1386 now names the fifth base (`projectLuaRoot`, base `lua/`) and the condition under which it is added. The 301 previously undocumented edges came from `5d4772714`, which updated scala.md and solidity.md and skipped lua.md. |

**Score: 7 MET (1, 2, 3, 4, 5, 6, 7) · 0 PARTIAL.**

---

## 2. Criterion 7 — the two contradictions, precisely (the pre-fix record; both are FIXED in the page)

> **These two contradictions were the pre-fix state and are now fixed in `docs/analyzers/lua.md`** (2026-12-15):
> the module-base sentence names the fifth base `projectLuaRoot` (base `lua/`), and the `externalClaim` row lists
> all four `externalKind` values. The text below is kept as the record of what was found and why.

### (a) The module-base list is stale: the page says FOUR bases, the code has FIVE
`docs/analyzers/lua.md:1386` states the candidate arithmetic uses "**four bases**: the project root
(`./?.lua`), the requiring file's own directory (busted), the prefix ending at the file's first `lua/`
segment (Neovim runtimepath / OpenResty), and `<fileDir>/lua/`".

The code (`src/ast/real-lua-analyzer.ts`, `luaModuleBases`) builds `root`, `fileDir`, `luaRoot`,
`fileDir+lua`, **and** `projectLuaRoot` (`base: "lua/"`) whenever the requiring file has no `lua/`
segment of its own — added by `0f1381c0b` ("the analyzer's require target must be the lua/ path the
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
'neovim-api\|luajit-api' docs/analyzers/lua.md` = **0**. (The commit that added it, `5d4772714`,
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

# §6 — CRITERION 3: the 1,375 GAP decomposes into NAMED classes by the lane's OWN committed census (lead re-derivation, 2026-12-15)

**This section replaces the 2026-12-14 decomposition (699 + 322 + 360 = 1,381), which was written from ad-hoc
queries that were never committed and whose symbol-scoped figure (360) and total (1,381) are both stale against
the live store.** The lane now has its own census script, `validation/second-lanes/lua/p1-census.ts`, and a
committed output, `validation/second-lanes/lua/p1-census.txt`.

**Reproduce:** `npx tsx validation/second-lanes/lua/p1-census.ts <brain.db> lua` (exit 0).

## 6.1 The decomposition — causes sum to the GAP exactly

```
== lua P1 fault census
  GAP population 1375 (symbol-scoped 354 + file-level 1021)
  causes sum to 1375 -> CLOSES
    contains-same-file-declared                699  50.8%
    call-indexed-receiver-unresolved           212  15.4%
    member-read-receiver-local-declared        156  11.3%
    member-read-receiver-undeclared            112   8.1%
    member-read-self-field                      83   6.0%
    imports-require-claim-file-exists-unbound    34   2.5%
    name-read-not-declared                      31   2.3%
    exports-module-return-field                 23   1.7%
    member-read-no-receiver                     13   0.9%
    call-identifier-not-declared                12   0.9%
```

**No `unexplained` bucket.** Every one of the 1,375 GAP rows is assigned exactly one named cause from a
metadata/stored discriminator, and the census exits 1 if the causes do not sum to the GAP.

## 6.2 How each class is evidenced

The census reads what the analyzer wrote on the row (`relationshipType`, `calleeIndexed`/`calleeIdentifier`,
`receiver`, `importProjectFile`) and, for one class, the STORE's own symbol table. Nothing is re-derived from
source text.

| class | rows | evidence / meaning |
|---|---:|---|
| `contains-same-file-declared` | 699 | file-level `contains` whose target name IS declared in the file the row names — verified **per row** against `brain_symbol` (699/699, 0 counter-examples); defect S2-50 |
| `call-indexed-receiver-unresolved` | 212 | `calls` with `metadata.calleeIndexed`: an `x:y()`/`x.y()` call whose target is the leaf; receiver type unknown, leaf not declared anywhere in the corpus |
| `member-read-receiver-local-declared` | 156 | `lua_member_read` whose `receiver` name IS declared in the row's own file: a local/imported table whose fields are not published |
| `member-read-receiver-undeclared` | 112 | `lua_member_read` whose `receiver` name is NOT declared in the row's own file: out-of-file / runtime receiver |
| `member-read-self-field` | 83 | `lua_member_read` on `self`: an instance field assigned inside the file; the analyzer publishes no symbol for it |
| `imports-require-claim-file-exists-unbound` | 34 | `lua_require` whose `metadata.importProjectFile` names a corpus file the store holds, yet `target_symbol_id` is NULL — the claim resolved to a file and nothing bound the row |
| `name-read-not-declared` | 31 | `lua_name_read` whose name has no corpus declaration and no `terminal-local-binding` stamp — an unstamped read of a local/parameter |
| `exports-module-return-field` | 23 | `lua_module_return`: a key of the table the module returns; the analyzer publishes functions/variables, not table fields |
| `member-read-no-receiver` | 13 | `lua_member_read` with no `metadata.receiver` key |
| `call-identifier-not-declared` | 12 | bare-identifier callee with no declaration in the corpus (a parameter or language builtin) |

**Every non-`contains` target was also checked against `brain_symbol`: 0 are declared anywhere in the corpus**
(a lead re-check over the same row set), which is what makes "not declared" a verified fact rather than an
inference. The one class whose target names ARE declared is `contains-same-file-declared` (699/699), and none
of the others has a declared target.

**Note on the imports split:** a lead verification query using only files that own symbols reads 33 + 1,
whereas the census (which resolves file-level rows against the full `brain_file` lua set) reads 34 claimed.
Direct SQL over the 34 `lua_require` GAP rows shows **34 of 34 carry an `importProjectFile` naming a corpus
file**; the census figure is the one to quote.

## 6.3 The instrument state

The 2026-12-14 placeholder (`unexplained 1341`, from running `clojure/p1-census.ts` over the lua store) was
real: no lua census script existed, and the clojure census's cause vocabulary does not know lua's metadata
keys, so every row fell to its catch-all. Two things closed it: (1) the lane's own census script, and (2) its
path-from-row-id parsing, because `source_symbol_id` is NULL for **all** 1,021 file-level rows and a query
keyed on it cannot see them. §3 above is kept as the historical record of why the lane was opened.
