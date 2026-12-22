# Nine certified lanes AFTER `46c52c486` (full-index dotted pass) — no store was re-indexed

**Commit under test:** `46c52c486` — *"defect 2 FIXED IN SCOPE: the full index now calls
`resolveDottedTargets`"*, `src/ast/import-resolution.ts` +21 lines, committed **2026-12-15 06:26:12 -05:00**.

**Method:** every lane's store was opened **read-only** and re-measured with the *unchanged* instruments.
`npx bb index` was **never run**; `src/` and `script/index-lock.sh` were not touched; nothing was committed.

## 1. Denominator — `validation/second-lanes/instrument/denominator.ts <db> <lang>`

| lane | edges (recorded → measured) | GAP (recorded → measured) | verdict |
|---|---|---|---|
| protobuf | 9,162 → **9,162** | 0 → **0** | **MATCH** |
| graphql | 18,080 → **18,080** | 8 → **8** | **MATCH** |
| solidity | 34,947 → **34,947** | 53 → **53** | **MATCH** |
| lua | 8,379 → **8,379** | 1,375 → **1,375** | **MATCH** |
| php | 155,662 → **155,662** | 16,599 → **16,599** | **MATCH** |
| clojure | 42,602 → **42,602** | 306 → **306** | **MATCH** |
| erlang | 36,560 → **36,560** | 9,190 → **9,190** | **MATCH** |
| julia | 242,181 → **242,181** | 14,321 → **14,321** | **MATCH** |
| objective-c | 8,103 → **8,103** | 2,613 → **2,613** | **MATCH** |

All nine printed `contract: closes` and `cross-check: agrees` — both the bucket-sum contract and the
independent attribution arm. **Nothing moved.**

## 2. Criterion-4 oracle — signature read from each file's own header, not assumed

| lane | instrument (real argument order) | recorded | measured | |
|---|---|---|---|---|
| protobuf | `oracle-protoc-free.ts <db> <corpus>` over `pb-reference` | 946 / 0 / 0.000% | **946 / 0 / 0.000%** | **MATCH** |
| graphql | `oracle-schema.ts <db> <corpus>` over `gql-genqlient` | 5,496 / 0 / 0.000% | **5,496 / 0 / 0.000%** | **MATCH** |
| solidity | `oracle-solidity.ts <db> <corpus>` over `solidity` | 1,419 / 0 / 0.000% | **1,419 / 0 / 0.000%** | **MATCH** |
| lua | `oracle-lua.ts <db> <corpus>` over `plenary.nvim` | 963 / 41 / 4.258% | **963 / 41 / 4.258%** | **MATCH** |
| php | `oracle-php.ts <db> <corpus>` over `phpmyadmin` | 9,204 / 7,089 / 77.021% | **9,204 / 7,089 / 77.021%** | **MATCH** |
| clojure | `oracle-clojure.ts <db> <corpus>` over `.corpus3/clojure-clojurescript` | 3,843 / 2,797 / 72.782% | **3,843 / 2,797 / 72.782%** | **MATCH** |
| erlang | `oracle-erlang-store.ts <db> <corpus>` over `rebar3` | 14,187 / 46 / 0.324% | **14,187 / 46 / 0.324%** | **MATCH** (superseded — see note below) |
| julia | `oracle-julia-store.ts <db> <corpus>` over `.tmp-julia/corpus` | 17,648 / 104 / 0.589% | **17,648 / 104 / 0.589%** | **MATCH** (pre-re-index baseline; current store reads 103 / 0.584% — see note) |
| objective-c | `script/second-lanes/objc-oracle.sh <corpus> [limit]` — **corpus first, NOT a db** | 867 dec / 0 unresolved | **867 dec / 0 unresolved** | **MATCH** |

Two signature notes that cost other rounds: the erlang and julia **store** oracles are `<db> <corpus>`
while their non-store siblings are `[corpus]` / `<emissions.json> <corpus>`; and the objective-c oracle
never takes a store at all — it takes `(corpusDir, limit)` and reads claims from the analyzer via
`objc-header-claims.ts`, so it re-derived 214 (afnetworking, limit 400) + 653 (sdwebimage, limit 250)
independently of the `.tmp-objc` store.

**erlang row superseded (2026-12-15).** 14,187 / 46 / 0.324% was the oracle's *arithmetic* before its
withdrawn-denominator defect was fixed: `a2++` ran at the call site before `scoreCall` classified the
site as WITHDRAWN, so 5,478 refused-r1 sites sat inside DECIDED although the header says they are
excluded from both numerator and denominator. Fix `4cd82f546` subtracted them → 8,709 / 46 / 0.528%;
a later strict same-line+signature fix (`erlang` lane) retired the file-wide name fallback that had
manufactured 1 false WRONG and 5 false OKs → **8,716 / 73 / 0.838%** (not self-contradicting the
superseded figure: the correction trail is in the erlang audit and `docs/analyzers/erlang.md`). The
snapshot's *purpose* — that read-only re-instrumentation on an un-re-indexed store reproduces the
recorded number — still holds against whatever baseline is current; the 14,187 match was a match of
an oracle whose own contract was wrong.

**julia row superseded (2026-12-15 re-index).** 17,648 / 104 / 0.589% was the pre-re-index store's
reading (`oracle-julia-store.out.txt`, ARM4 0). The re-indexed live store (`.tmp-julia/projects/1367a552…`)
reads **17,648 / 103 / 0.584%** with ARM4 566 (`oracle-julia-store-live.out.txt`; D26/audit). The MATCH
above is a match of the older snapshot and is retained only as that record; the current criterion-4
baseline is 103 / 0.584%.

`npx tsc --noEmit` → **exit 0** (unmasked).

## 3. Why the MATCH is expected, and what it therefore proves

Every store was built **before** the commit that changes indexing behaviour:

| lane | store built | vs commit 2026-12-15 06:26 |
|---|---|---|
| solidity | 2026-12-10 00:18 | −5 d |
| graphql | 2026-12-13 05:13 | −2 d |
| protobuf | 2026-12-14 13:05 | −17 h |
| lua | 2026-12-14 14:50 | −16 h |
| php | 2026-12-14 20:36 | −10 h |
| clojure | 2026-12-14 22:06 | −8 h |
| erlang | 2026-12-15 04:03 | −2.4 h |
| julia | 2026-12-15 05:50 | −36 min |
| objective-c | 2026-12-15 06:15 | −11 min |

`resolveImportLane` runs at index time and writes `brain_relationship` rows. These stores already hold
the rows the *old* path produced, and a read-only measurement cannot apply the new path to them. So the
identity is **not** evidence that the dotted pass is harmless — it is exactly what a no-op would look
like. The nine numbers above are unchanged *by construction*.

## 4. The honest limit — state this, do not let the table imply more

**This run proves the INSTRUMENT is stable and reproducible: two independent routes over nine stores,
nine languages, 555,676 measured edges and 54,573 decided rows, reproduce the certified figures to the digit
with all contracts closing. It does NOT prove the new full-index path is safe for these lanes.**

What would prove that, and **has not been done**:

1. A **re-index per lane** with `46c52c486` in the tree, into a *copy* of each store (the fleet lock is
   contended, so this was out of scope here), then
2. re-running both arms of §1 and §2 against the **new** store and showing the edges/GAP/wrong-rate do not
   move in the wrong direction, and
3. the standing control that makes the clojure A/B legible: the dotted pass is *expected* to raise bound
   qualified calls (108 → 5,213 on the clojure copy). On a lane where the pass fires, a **decrease** in GAP
   or an **increase** in resolved is the success signal; a *wrong-rate* increase is the regression signal.
   The certified lanes that barely use qualified/dotted targets may legitimately show no numeric change
   *after* re-index, which is why "identical" post-re-index would still need the wrong-rate compared, not
   just the totals.

Until (1)–(3) exist, the correct claim is narrow: **the change did not perturb any already-certified
number, and no certification here was re-earned.** Treat the nine 7/7 lanes as certified against stores
built by the pre-`46c52c486` indexer only.
