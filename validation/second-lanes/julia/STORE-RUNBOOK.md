# julia STORE RUNBOOK — the exact commands that produce a complete julia store

Prepared by `julia-pre`, 2026-12-15. **No `bb index` was run by this analysis** — the fleet lock has been
held by `go-post3` continuously since 2026-12-15 04:04:29. Everything below that is a *measurement* was
taken; everything that is an *execution* is for the lead to run.

Repo: `<corpus-root>/mcp/backbencher-brain` · bb `0.2.4` · **20 GB free** on `/home`.

---

## 0. THE CORPUS QUESTION IS SETTLED, AND IT IS NEITHER (a) NOR (b) AS POSED

The brief gave two options. **Option (a) does not work, and it does not work for the reason the brief
guessed.** Indexing `<corpus-root>/bb_tests/repositories` does not "sweep every language" — it indexes
**ZERO files**, measured three consecutive runs:

```
$ npx tsx .tmp-julia/root3.mts
run 0: root eligible=0  .jl=0
run 1: root eligible=0  .jl=0
run 2: root eligible=0  .jl=0
```

The cause is the nested-`.git` boundary in the walker (`src/ast/parallel-indexer.ts:1303-1315`): when a
subdirectory contains `.git` and is not the project root, the walk **returns** — it does not descend. All
199 repos under `repositories/` are checkouts, so every one is pruned at depth 1. Proven in isolation with a
two-repo fixture: parent holding one repo with `.git` + one without → **1** eligible file; delete the nested
`.git` → **2**.

**Option (b) does not produce ONE store, either.** `cmdIndex` derives the project from the *argument*
(`src/cli/index.ts:79`, `getProjectId(abs)`), and `getProjectId` is `sha1(realpath(path))`
(`src/util/project-id.ts:29`). Fourteen separate invocations therefore write **fourteen project ids →
fourteen `brain.db` files** in one `BB_DATA_DIR`. That is one *data dir*, not one store: no gate, no
denominator run and no oracle run sees a single 1,985-file population.

### RECOMMENDED — a git-stripped staging root, ONE project, ONE brain.db

Copy the 14 repos into a staged root **with `.git` removed**, then index that root once. Measured on the
staging I built (`$PWD/.tmp-julia/corpus`, 56 MB on disk):

```
staged root eligible=3117  .jl=1970
project id: 089ae900aafda34503425827b708d01ca8cd0120
```

`3117 / 1970` is **exactly the sum of the 14 per-repo `discoverIndexableFiles` runs** (julia 943/933 ·
Graphs.jl 318/253 · Pkg.jl 452/212 · StaticArrays.jl 125/111 · Documenter.jl 378/101 · Flux.jl 167/100 ·
DataFrames.jl 106/73 · LanguageServer.jl 69/57 · Aqua.jl 95/51 · Query.jl 47/30 · json_jl 42/25 ·
GLM.jl 30/14 · DifferentialEquations.jl 22/5 · nvim-treesitter 323/5), so the merge loses nothing — and the
removal of nested `.git` is what unlocks it.

```bash
cd <corpus-root>/mcp/backbencher-brain
R=<corpus-root>/bb_tests/repositories
STAGE=$PWD/.tmp-julia/corpus
rm -rf "$STAGE"; mkdir -p "$STAGE"
for r in julia Graphs.jl Pkg.jl StaticArrays.jl Documenter.jl Flux.jl DataFrames.jl \
         LanguageServer.jl Aqua.jl Query.jl json_jl GLM.jl DifferentialEquations.jl nvim-treesitter; do
  rsync -a --exclude='.git/' "$R/$r/" "$STAGE/$r/"     # rsync: --exclude at EVERY level, not just top
done
test -z "$(find "$STAGE" -name .git -maxdepth 6)" && echo "no nested .git — staging is clean"
```

**Tradeoffs, all of them real:**

| | staged root (recommended) | 14 projects / one BB_DATA_DIR |
|---|---|---|
| project ids | **1** | 14 |
| acceptance gate | one `brain_file` count | must SUM 14 DBs |
| denominator / census | one run each, exit code meaningful | 14 runs, no single contract |
| real absolute paths | **no** — paths are rewritten | yes |
| cross-repo binding | **yes** — a `using Graphs` in a doc file can bind to the sibling repo's module | no, projects isolated |
| disk cost | 56 MB | 0 |

The cross-repo binding is a genuine measurement risk *and also exactly what the census already measured*:
`census.json` has `corpusRoot: "<corpus-root>/bb_tests/repositories"` and `perRepo` keyed by the same
`<repo>/...` names the staged root produces. The store and the census therefore share a corpus identity —
which is the whole point — but the merged root must be **declared** in any criterion-4 number, not hidden.

Fallback, only if a copy of the corpus is unacceptable:

```bash
for r in julia Graphs.jl Pkg.jl StaticArrays.jl Documenter.jl Flux.jl DataFrames.jl \
         LanguageServer.jl Aqua.jl Query.jl json_jl GLM.jl DifferentialEquations.jl nvim-treesitter; do
  BB_DATA_DIR="$PWD/.tmp-julia/store" BB_EMBEDDING_DISABLED=1 ./bin/bb index "$R/$r" || break
done   # 14 DBs under .tmp-julia/store/projects/ — every count below must then be summed
```

---

## 1. PREFLIGHT — all six must pass, or step 2 is wasted

```bash
cd <corpus-root>/mcp/backbencher-brain

# (a) dist is coherent and CURRENT. MEASURED: dist/cli/index.js mtime 1797325452 is NEWER than
#     src/cli/index.ts 1796807705, src/ast/real-julia-analyzer.ts 1796784155 and the newest helper
#     src/ast/file-level-contains-binding.ts 1797320841. => NO npx tsup REQUIRED.
test -f dist/cli/index.js && node bin/bb --version            # expect 0.2.4
node -e "require('./dist/ast/project-registry.js'); console.log('dist loads')"

# (b) NOBODY ELSE IS INDEXING. The lock is repo-wide, not per-project.
script/index-lock.sh status
cat .fleet-index.lock/holder .fleet-index.lock/since 2>/dev/null

# (c) the corpus is staged and the ORACLE agrees with the expectation
test -d "$STAGE" && echo "staged root present"
npx tsx -e 'import {discoverIndexableFiles} from "./src/ast/parallel-indexer.ts";
  const f = await discoverIndexableFiles(process.env.STAGE!);
  console.log(`eligible=${f.length} .jl=${f.filter(x=>x.endsWith(".jl")).length}`)'
#   expect exactly: eligible=3117 .jl=1970

# (d) headroom — 20 GB free; the store is tens of MB, so this is not the constraint
df -h . | tail -1

# (e) the writable data dir. <corpus-root>/bb_tests is READ-ONLY (touch => "Read-only file system"),
#     so the store MUST live under $PWD. This is not a preference.
touch <corpus-root>/bb_tests/.wtest 2>&1 | head -1        # expect: Read-only file system

# (f) the embedding kill switch is real; there is NO --no-embeddings flag
grep -n "BB_EMBEDDING_DISABLED" src/brain/semantic/embedding-config.ts | head -2
```

**Do not rebuild `dist/` at any point after (a) and before the end of step 2.**

---

## 2. RUN — fresh data dir, kill switch on, detached

```bash
cd <corpus-root>/mcp/backbencher-brain
STAGE=$PWD/.tmp-julia/corpus
export BB_DATA_DIR="$PWD/.tmp-julia/store-$(date +%Y%m%d-%H%M%S)"
export BB_EMBEDDING_DISABLED=1          # the real kill switch; --no-embeddings does not exist
export NODE_OPTIONS="--max-old-space-size=12288"
mkdir -p "$BB_DATA_DIR"
script/index-lock.sh acquire julia-store

setsid nohup nice -n 10 ./bin/bb index "$STAGE" > .tmp-julia/index.log 2>&1 &
echo $! > .tmp-julia/index.pid
echo "pid $(cat .tmp-julia/index.pid) → $BB_DATA_DIR"
```

**EXPECT IT TO TAKE 35–60 MINUTES, not 25.** The analyzer's own measurement in
`src/ast/real-julia-analyzer.ts:1995-2000` is `969 s` for the **941-file** corpus at 1.0 file/s, with
`test/core.jl` alone at 228 s. This corpus is **1,970** `.jl` — the same files, doubled. A 25-minute window
is a window in which this run is still going, and killing it mid-flight is what left the scala store partial.

If the derived half needs re-running (parse succeeded, resolution did not), it is the narrowest door:

```bash
BB_DATA_DIR="$BB_DATA_DIR" BB_EMBEDDING_DISABLED=1 NODE_OPTIONS="--max-old-space-size=12288" \
  setsid nohup nice -n 10 ./bin/bb index --post "$STAGE" > .tmp-julia/post.log 2>&1 &
```

---

## 3. ACCEPTANCE — the numbers, and the one in the brief that is WRONG

```bash
DB=$(ls -d "$BB_DATA_DIR"/projects/*/brain.db | head -1); echo "store: $DB"

sqlite3 "$DB" "select count(*) from brain_file"                                   # expect 3117
sqlite3 "$DB" "select count(*) from brain_file where language='julia'"            # expect 1970
sqlite3 "$DB" "select count(*) from brain_symbol"                                 # expect ~38,155
sqlite3 "$DB" "select count(*) from brain_relationship"                           # expect ~238,065
```

| gate | expected | note |
|---|---|---|
| `brain_file` (all) | **3,117** | the indexer's own eligible set — HARD gate, fail below |
| `brain_file` `language='julia'` | **1,970** | HARD gate |
| `brain_symbol` | ~38,155 | `census.json` `production.symbols`; report-only band |
| `brain_relationship` | ~238,065 | `census.json` `production.relationships`; report-only band |
| `denominator.ts` | exit 0 | the contract closes |
| `p1-census.ts` | exit 0 | causes sum to the GAP |

> **THE BRIEF'S ACCEPTANCE NUMBER IS WRONG.** "`brain_file` should be ~1985" cannot be true: `brain_file`
> counts **every eligible file**, not just `.jl`. The corpus is 1,985 `.jl` on disk, of which the indexer
> admits **1,970**. The remaining 1,147 eligible files are non-`.jl` assets (`.toml`, `.md`, `.json`, …) the
> indexer also stores. A gate expecting 1,985 would **REFUSE a perfectly good store**.

The 15 excluded `.jl`, named — all of them hit `ParallelIndexerConfig.skipPatterns`
(`src/ast/parallel-indexer.ts:485-529`), matched against the **project-relative** path:

* **8 under `julia/test/project/**`** — 7 via `/\/deps\//` (`deps/Bar/src/Bar.jl`, `deps/CovTest.jl/…`,
  `deps/Foo1/src/{Foo,SubFoo1}.jl`, `deps/Foo1/src/subdir/SubFoo2.jl`, `deps/Foo2.jl/src/Foo.jl`,
  `deps/Qux.jl`) and 1 via `/\/bin\//` (`test/project/ScriptProject/bin/script.jl`);
* **7 `Pkg.jl/test/test_packages/*/deps/build.jl`** via `/\/deps\//`.

Measured, so this is not a guess: none of the 15 is gitignored (`git check-ignore` exits 1 on all of them)
and none is a symlink. They are genuine test-fixture package trees, which `/deps/` and `/bin/` correctly
skip. **`census.json` admits 1,985 because its own walk does not apply these rules** — so the store/census
denominator differs by 15 files (0.76 %) and that difference must be declared beside any criterion-4 number,
not silently reconciled.

### Denominator (the only permitted source of a per-language number)

```bash
npx tsx validation/second-lanes/instrument/denominator.ts "$DB" julia
#   0 = contract closes and both arms agree · 1 = FAILED (no number quotable) · 2 = usage/unreadable
```

### Census

```bash
npx tsx validation/second-lanes/julia/p1-census.ts "$DB" julia
#   0 = causes sum to the GAP · 1 = they do not (census INVALID) · 2 = bad input
```

### Criterion 4, store-binding

```bash
npx tsx validation/second-lanes/julia/oracle-julia-store.ts "$DB" "$STAGE"
#   exit 2 = store or corpus absent (named reason). Exit 0 = scored.
```

The store-free oracle it replaces (`oracle-julia.ts`, run over the 941-file checkout) scored
`DECIDED 12913 · WRONG 86 · 0.666%`. Expect the store oracle on 3,117 files to decide a larger population;
the floor is the same **>= 500** decided rows.
