# SYS-022 (wiring) + SYS-025 — the freshness guard is now CALLED, and the Node-24 OOM is explained

**Turn:** 2026-12-13 · owner `sys-lead` · Node v24.24.0 · bun 1.3.14

Every figure below was read from a command run this turn. The corpus is **not** named
where no corpus was used: these are build/runtime measurements, not index reads.

---

## Part 1 — SYS-022: the guard existed, was proven, and was called by nobody

The row already said the guard was built and that the residual exposure is a gate run
**standalone**. What it did not have was any mechanism that makes the standalone path
pass through it. Three wirings were considered; two were rejected **on measurement**:

| option | verdict |
|---|---|
| (a) a preflight copied into each of the 54 `bin/bb` gates | rejected — 54 edits outside this lane's scope, and 54 chances to get the call order wrong; the same argument that made the Lead refuse the 65-file edit |
| (b) a `bunfig.toml` preload hook | **rejected on evidence**: the preload did NOT fire for `bun run <script>` (probe `validation/tools/_sys/work/preload-probe.ts` printed nothing). It would have been a chokepoint that silently is not one — a gate that cannot fire |
| (c) **one runner in `script/tools/`** | **chosen** |

### What was built

`script/tools/run-gate.ts`:

1. **Derives** the gate set and each gate's canonical runner from `package.json`'s
   `verify` chain — never transcribed. Measured: **338 gates** (294 `bun run`,
   44 `npx tsx`). Deriving it is the `b60278ac9` pattern: a copied list would drift
   and the runner would then vouch for a gate it had never seen.
2. **Refuses to launch a stale build** — exit **3**, naming SYS-022 and the rebuild
   command. This is the invocation that did not exist.
3. Launches under the **declared** runner for that gate (`bun run` vs `npx tsx`),
   so SYS-025's runtime difference is reported rather than hidden by a substitution.
4. Refuses an **undeclared** gate (exit 2) instead of guessing a runner for it.

Exit codes: `0` pass · `1` gate failed · `2` usage/undeclared · **`3` STALE BUILD**.

### The honest limit, stated so it is not oversold

A lane that types `bun run script/m13/verify-edit-mask.ts` still bypasses the runner, and
nothing in a repository can force every shell command through one entry point. What is
guaranteed is that the campaign's declared path cannot run a gate against a stale build.
The durable fix is that `npm run verify:gate <script>` (or this runner) becomes the habit —
and `package.json` is outside this lane's write scope, so adding that alias is the Lead's.

---

## Part 2 — the gate that proves it (Gate 4: RED before GREEN)

`validation/tools/_sys/verify-sys022-runner.ts`

**GREEN — 13 checks, exit 0:**

```
ok  : runner audits the declared gate set (--list-mismatched) exit 0 — exit 0
ok  : the gate set is DERIVED from package.json and is non-trivial — 338
ok  : an undeclared gate is REFUSED (exit 2), not launched blind — exit 2
ok  : the runner LAUNCHES a gate when the build is fresh (not exit 3) — exit 1
ok  : the runner reports the DECLARED runner it used
ok  : precondition: writing a source file made the build STALE
ok  : SYS-022: the runner REFUSES a gate when the build is stale (exit 3) — exit 3
ok  : SYS-022: the refusal NAMES the staleness row
ok  : SYS-022: the refusal says it is refusing
ok  : SYS-022: the refusal tells the reader how to fix it (rebuild)
ok  : the staleness probe left the tree as it was found (content AND mtime)
ok  : the runner does not hardcode one runner for every gate (SYS-025 would be hidden)
ok  : the runner derives its gate set rather than transcribing it
SYS-022 RUNNER: GREEN (13 checks)
```

**RED — the same checker, only the runner mutated (M1: the staleness refusal disabled,
`if (fresh.status !== 0)` → `if (false)`), planted IN PLACE at the real path:**

```
FAIL: SYS-022: the runner REFUSES a gate when the build is stale (exit 3) — exit 1
SYS-022 RUNNER: RED (4 of 12)
M1_RED_EXIT=1
```

`npx tsc --noEmit` exit **0** with the mutant present, so the RED is the gate's and not
tsc's. Restored byte-exact: sha256 `f489c04c33…` before and after.

**A vacuous RED was produced first and discarded:** the mutant was initially copied to
`validation/tools/_sys/work/mutants/`, which resolves `ROOT` differently, so it failed on
path resolution rather than on the hazard. Same defect shape as the SYS-015 attempt. The
honest RED is the in-place one above.

**A vacuity in my own gate was found and fixed:** the launch arm originally ran *after*
the staleness arm, and restoring a file's content does not restore its mtime — so the
launch arm could never run and reported a skip. Arm order corrected; it now runs first
against a fresh build, and the staleness arm restores content **and** mtime and asserts
`!isStale()` afterwards.

---

## Part 3 — SYS-025: the `bun run` vs Node-24 question, answered

**Filed as SYS-025** (next free id: the ledger's highest before this turn was SYS-024).

### Verdict: it is a RUNTIME-DEPLOYMENT defect, not a bug in bb's parsing logic

`npx tsx script/m13/verify-edit-rename.ts` → **exit 133**, `Fatal process out of memory: Zone`.
`bun run script/m13/verify-edit-rename.ts` → **exit 0**, `E2: VERIFIED (92/92 passed, 24 negatives)`.
Same gate, same `BB_DATA_DIR`, only the runtime differs.

### What it is NOT

| hypothesis | measurement | verdict |
|---|---|---|
| old-space heap exhaustion | `NODE_OPTIONS=--max-old-space-size=8192` → still **exit 133** | not a heap ceiling |
| the indexer | `indexProjectParallel` alone under Node24+tsx → **exit 0** | not the indexer |
| web-tree-sitter itself | bare `Language.load` loop, plain Node, no bb code → **50 → 126 MB, exit 0** | not the library |
| bb's engine `parseTree` | engine directly, tree deleted each call → RSS **381 → 382 MB (flat)** | **not a memory leak** |
| our grammar-cache policy | grammars load **once** (11 allocations across 3 passes of 12 languages) | not re-loading |
| tsx alone | bare tree-sitter **under tsx** → 81 → 158 MB, exit 0 | not tsx by itself |

### What it IS

The work **completes** and the process still dies in V8's teardown:

```
work done; now forcing a hard exit
# Fatal process out of memory: Zone
```

Even an explicit `process.exit(0)` does not prevent it. Combined with RSS being flat at
the moment of failure (381 MB), the OOM is not "we ran out of memory" — it is the
**Zone allocator failing during V8 shutdown** in the Node-24 + tsx +
web-tree-sitter-WASM combination. It scales with the number of distinct **resident
grammars**, not with parse count:

```
langs=1  delta=29MB      langs=8   delta=174MB
langs=2  delta=35MB      langs=12  → Fatal OOM
langs=4  delta=43MB
```

Bun does not hit it: same grammar-only probe, 231 → 466 → 885 → 1099 MB, **exit 0**.

### What this is worth, and what it is not worth

It is a **deployment** finding: a lane that runs a multi-language gate under
`npx tsx` on Node 24 can get exit **133** after its assertions already printed — so the
verdict is LOST even though the gate did its work, and a reader sees a crash rather than
`E3: VERIFIED`. That is a gate-reporting hazard, which is why it gets a row.

It is **not** a product defect: `node bin/bb index` on a 12-language project → **exit 0**,
`12 newly parsed`, plain Node, no tsx. The shipped artifact is unaffected.

**The canonical runner is unchanged, as instructed.** Every m13 gate is declared
`bun run` in `package.json` (63 of them; zero `npx tsx` in m13), so the declared contract
already avoids the exposure. Nothing was edited to hide it.

---

## Gates, exit codes read

| gate | command | exit |
|---|---|---|
| SYS-022 runner gate | `npx tsx validation/tools/_sys/verify-sys022-runner.ts` | **0** (GREEN, 13 checks) |
| same, mutant M1 in place | (see Part 2) | **1** (RED, 4 of 12) |
| build freshness | `npx tsx script/tools/verify-dist-freshness.ts` | **0** |
| typecheck | `npx tsc --noEmit` | **0** |

## Environment facts encountered, recorded because they change how a result is read

- **`dist/` was deleted by a concurrent lane mid-turn**; the freshness guard reported
  `dist/cli/index.js does not exist` — the guard behaving exactly as designed.
- **`npx tsup` then failed** on `src/mcp/tools/bb_analyze/descriptor.ts:77:447`
  (`Expected "}" but found "bb_graph"` — an unescaped backtick in another lane's
  in-flight descriptor edit). Not this lane's file; not edited. The rebuild was completed
  once that lane's edit settled.
- Home is read-only (SYS-018): every index probe used
  `BB_DATA_DIR=$PWD/validation/tools/_sys/work/idxdata`.
