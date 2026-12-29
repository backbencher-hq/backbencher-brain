# Rust lane — Wave 3 Pass D (residual 2): X-12 reachability + perf ranking + E-09

Worktree: `/home/ishaq2321/mcp/backbencher-brain/.agents/worktrees/rust-wave3-2026-12-28`
(2026-12-29). Read-only probes under `.tmp-probes/w3d*.mts`. No commits by this pass.

Note: lead reports X-12 fixed (moduleMount threaded into cross-language evidence, commit d8bd2cdc8),
E-09 ruled (manifest caches), and ancestor-chain caching reverted (no win). Memo below keeps only
what is still actionable plus the reachability finding that motivated X-12.

---

## 1. RUST-W3-X-12 — wrong cross-language `import-path` mark: reachability

### 1.1 The stored row has no mount; the evidence pass cannot see it

Probe `w3d1.mts`: `src/m.rs` containing `mod a { mod b { use super::util::Thing; } }` produces:

- relationship `imports b -> super::util` with `metadata.module = "super::util"`,
  `metadata.importProjectFile = "src/a/util.rs"` (from the analyzer's own mounted arithmetic).
- `ImportInfo` row in `ctx.imports`: `{ module: "super::util::Thing", items: ["Thing"], metadata: { rustSpecific: true, isPublic: false } }` — **no mount**, and the
  production projection (`pool-worker.ts:2275` flatMap → `BasicImport {name, path, type, isExternal, line}`)
  has **no metadata slot at all**; `parallel-indexer.ts:8318` insert writes only
  `(id, project_id, file_id, imported_name, imported_as, import_path, import_type, is_external,
  line_number, ...)`.
- `brain_import` schema (`src/brain/schema-ddl.ts:177-205`) has NO metadata / mount column. Columns:
  id, project_id, file_id, imported_name, imported_as, import_path, import_type, is_external,
  package_name, line_number, resolved_symbol_id, time_created, time_updated.
- The evidence pass `importsOf` (`cross-language-evidence.ts:550-558`) does
  `SELECT import_path AS p FROM brain_import WHERE file_id = ?` and feeds the path alone to
  `resolveSpecifierCandidates`, which for the Rust arm (`:1097-1165`) knows only the importer
  path — `moduleDir`/`parentModuleDir` from `importerRelPath`, no mount.

So the xlang side resolves `super::util` from the file's own directory:
`resolveSpecifierCandidates("super::util::Thing", "src/m.rs", [], () => false)` → `["src/util.rs","src/util/mod.rs"]`
(probe `w3d6.mts`), where Rust's real target is `src/a/util.rs`.

### 1.2 Is a wrong mark reachable?

Yes, in principle — probe `w3d10/11` and `w3d8`:
- If `src/util.rs` (the wrong file) exists AND a cross-family edge from `m.rs` targets a symbol
  declared in it, `targetsNamedBy` adds that file id and `applyAll` marks the edge
  `bridge_mechanism='import-path'` — a false cross-language claim.
- The wrong target is only a *candidate*; the candidate list is filtered to cross-family edges
  whose target symbol is in a different-language file. So the false mark requires a cross-language
  edge from `m.rs` to a symbol in the wrong file. Reachable, not measured as frequent on this corpus:
  - analyzer-side claims on the inline-module cases are ALSO wrong for non-root files
    (`w3d7/w3d8/w3d9`): `src/foo.rs` + `mod a { use self::b::T }` claims `src/a/b.rs` (the mount
    direction is inverted for `self`, should be `src/foo/a/b.rs`); `src/foo.rs` + `mod tests { use
    super::util::T }` claims `src/util.rs` when `src/util.rs` exists (should be `src/foo/util.rs`).
    The `mount= a` metadata is present on the relationship now, and the analyzer's own
    `rustModuleFileCandidates` uses it only in its `self` branch / `modMount` arm, but the
    `super` branch at `:366-371` computes `path.join(dir, ...modMount.slice(0,-1))` and never
    prepends the file stem for a non-root file (`foo.rs` → module dir `src/foo`), which is why
    case A claims `src/util.rs`.
  - corpus scan `w3d11` over 610 cargo+ripgrep files: 38 `use` rows inside inline modules with a
    claim, **0 mismatches** against the expected mounted path — because the mount-bearing claims
    that hit a real file are mostly `mod.rs`/`lib.rs` files where `dir` = module dir, or the
    non-root mount claims mostly do not resolve to an existing file and get no claim. So the
    analyzer-side wrong claim is mostly suppressed by the `confirmModuleFile` existence check,
    not by correct arithmetic.

### 1.3 Cleanest storage channel for the inline-module mount

Options checked in `w3d1/w3d6` and the store code:

(a) **`brain_import.package_name`** — currently written only by `import-resolution.ts` for
external roots; adding a mount there would mix two semantics (package root vs inline mount)
and is read by other consumers. Not clean.

(b) **`brain_import.import_type`** — the column is the vocabulary `default/named/namespace/...`
(JAVA-051 etc.); semantics are import KIND, not mount. Not clean.

(c) **a new `brain_import.metadata TEXT` column** OR **encode the mount in `import_path`**:
- `import_path` is already the full `use` path as written (`super::util::Thing`? no — `import_path`
  for the Rust analyzer is `moduleName = imp.module ?? imp.path`, i.e. `super::util`; the
  `ImportInfo` module is the path, and the `items` are separate rows). Changing `import_path`
  would change the stored import evidence used by `importedName` claims and other consumers —
  not acceptable.
- **Cleanest: add `metadata TEXT` to `brain_import`** (same pattern as `brain_file.metadata`
  added at `schema-ddl.ts:1198` via `PRAGMA table_info(...)` + `ALTER TABLE ... ADD COLUMN`;
  and `run-history.ts:51 ensureColumn` is the reusable per-table helper). The analyzer already
  puts `moduleMount` on the **relationship** metadata (`real-rust-analyzer.ts:2797`), so the
  minimal change is to also put `metadata: { moduleMount }` on the `ImportInfo` row, have
  `pool-worker`'s BasicImport projection carry it (add an optional `metadata`/`moduleMount`
  field), `parallel-indexer.ts` write it into the new column (INSERT column list at :6684-6686
  and :8318), and `importsOf` (`cross-language-evidence.ts:550-558`) select `import_path,
  metadata` and pass `moduleMount` to `resolveSpecifierCandidates` (new optional arg or extend
  the Rust arm to shift `moduleDir` for `self`/`super`).
- Cheapest interim (no schema change): since the analyzer ALREADY stores the correct
  `importProjectFile` on the **relationship** row, the xlang evidence pass could for a Rust
  source read the `imports` relationship's `importProjectFile` (join by file id + module) instead
  of the `brain_import` table. That is a read-side fix only, no schema/worker change; but the
  evidence pass works from `brain_import` generally, so it would need a Rust-specific branch.

**Recommendation:** (c) new `brain_import.metadata TEXT` with `moduleMount`, using the existing
`ensureColumn` pattern (`src/intelligence/analysis/run-history.ts:51`) or a `schema-ddl.ts`
migration block (the `brain_file.metadata` block at :1195-1198 is the closest precedent); plus
`resolveSpecifierCandidates` taking a mount argument and implementing the exact rule (probe
`w3d7`): for a non-root file `foo.rs`, module dir = `dir/stem`; mount `a::b` appends `a/b`;
`super::` pops one level AFTER the mount is applied (and `self::` resolves inside it). Also fix
the analyzer's own `super` branch at `real-rust-analyzer.ts:366-371` to prepend `stem` for
non-root files — today case A/B claims `src/util.rs` / none instead of `src/foo/util.rs`.

### 1.4 Exact code locations

- Analyzer mount on relationship: `src/ast/real-rust-analyzer.ts:2797` (`moduleMount` metadata
  on `use` rows), `:2569` (`mod x;` rows). `rustModuleFileCandidates` `self`/`super` arithmetic:
  `:346-377` (`mountBase` `:358`, `super` branch `:366-371`, non-mod-rs base `:374`).
- Analyzer `ImportInfo` producer: `src/ast/real-rust-analyzer.ts:6250-6270` (`ctx.imports.push`
  — metadata `{ rustSpecific, isPublic }`, no mount).
- Worker projection: `src/ast/pool-worker.ts:188-201` (`BasicImport`), `:2275-2398`
  (`imports: (parsed.imports||[]).flatMap(...)`, return object at :2380-2398).
- Store insert: `src/ast/parallel-indexer.ts:6684-6686` (INSERT OR REPLACE column list),
  `:8318-8335` (`stmt.insertImport.run(...)`).
- Schema: `src/brain/schema-ddl.ts:177-205` (brain_import DDL), precedent column-add
  `:1195-1198` (`brain_file.metadata`), generic helper `src/intelligence/analysis/run-history.ts:51-56`.
- Evidence read: `src/ast/cross-language-evidence.ts:550-558` (`importsOf` select),
  `:676` (`targetsNamedBy` resolver call), `:757` (chain resolver call).
- Rust resolver: `src/ast/cross-language-evidence.ts:1097-1165` (`moduleDir` `:1110-1120`,
  `parentModuleDir` `:1121`, `self` `:1145-1148`, `super` `:1149-1157`).

---

## 2. RUST-E-06 — perf: ranked real optimizations

Environment caveat: CPU profile under `node --import tsx --cpu-prof` (12 cargo files, 2 rounds,
63 ms/parse warmed) and a `tsx`-wrapper counter probe on `features.rs` (`w3d-wrap2.mts`,
707 ms cold, 714 rels).

### 2.1 Measured cost structure

| Item | Measurement |
|---|---|
| parse (tree-sitter) | ~6–20 ms/file |
| analyze (Rust analyzer) | ~60–130 ms/file (warmed 63 ms/parse on 12 files; 75–190 ms on 60-file run shared earlier) |
| `node.type` getter calls | **781,599** on one 136 KB file — the single largest wrapper cost (type = wasm symbol lookup + string array index) |
| `node.childCount` | 205,581 |
| `node.namedChildCount` | 105,301 |
| `node.child` | 102,837 |
| `node.namedChild` | 84,798 |
| `node.parent` | 68,215 |
| `node.text` | 7,001 (only) |
| `childForFieldName` | 5,750 |
| `startPosition`/`endPosition` | ~600 |
| CPU profile self-time top | `tree-sitter.js:518` getter dispatch 11.3%, `setValue` 7.9% (marshalNode), `ts_node_child_with_descendant` 7.0%, `get type` 6.1%, `ts_node_symbol_wasm` 3.9%, `marshalNode` 3.5%, `unmarshalNode` 2.5%. Analyzer JS frames: `analyze` self 1.6% + anonymous 1.0%, `extractRustDeclaredTypeRefs` 0.5%, `emitRustModuleSurface` 0.5%. |
| inclusive (analyzer frames) | `analyze` 976 ms; `handleIdentifierRead` 327 ms; `hasAncestor` 263 ms; `handleCallExpression` 82 ms; `emitRustModuleSurface` 55 ms; `resolutionClaimFor` 53 ms; `extractRustDeclaredTypeRefs` 47 ms; `collectFunctionBindings` 42 ms |

The dominant cost is **web-tree-sitter NODE WRAPPER ACCESS**, not JS loops: each
`node.type`/`.namedChildCount`/`.child(i)`/`.parent` getter calls `marshalNode` →
`C.setValue` (4–5 wasm writes) + a wasm call. The analyzer calls `.type` ~11× more than
`.text`; caching `type` per node or using a **tree cursor** (web-tree-sitter
`TreeCursor` walks without re-marshalling per child) would cut the wrapper cost.

That is why "caching ancestor chains + enclosingMods" did NOT improve wall time: those JS
climbs were already cheap relative to `node.type` dispatch; `hasAncestor`'s inclusive 263 ms is
almost entirely the `.parent` getter's marshal (68k calls), and memoising the result of the
same predicate helps only if the same node+types is asked repeatedly.

### 2.2 Ranked optimizations (real, measured)

1. **Cache `node.type` (and `node.parent`) per node wrapper/startIndex.** 781k `.type` getter
   calls dominate. A WeakMap/Map `node → typeString` (or better, read the tree cursor's
   `nodeType` without wrapper) removes one wasm round-trip per access. Expected: measurable
   (type getter + marshalNode + setValue ≈ 25–30 % of self-time in the profile). Address
   `.type` reads in the hot loops first: main DFS (every node), `collectValueOwners`,
   `collectFunctionBindings`, `collectLocalReceiverTypes`, `extractRustDeclaredTypeRefs`,
   `emitRustModuleSurface`, `emitRustTraitOverrides` — all do repeated `m.type === "..."`.
2. **Replace `node.child(i)`/`namedChild(i)` calls with `TreeCursor` iteration in the whole-tree
   passes.** 187k child getter calls each marshal/unmarshal a node; `TreeCursor.gotoFirstChild`/
   `gotoNextSibling` avoids per-child wrapper construction. The 8 whole-tree passes each walk
   every node. Expected: the largest single algorithmic win after #1; tree-sitter's cursor
   API is designed exactly for this.
3. **Reduce whole-tree passes from ~9 to ~3 by fusing the read-only collectors** (merge
   `collectUseBindings`, `collectValueOwners`, `collectFunctionBindings`,
   `collectLocalReceiverTypes`, `tupleShapeScopes`, and the `emitRustModuleSurface`/`traitOverrides`
   walks into one DFS that dispatches by node type). Each pass currently does its own
   `node.type`/child iteration; merging removes ~6× traversal wrapper cost. The `collectFunctionItems`
   already shared between two passes (`RUST-E-13` partial) is the template.
4. **`hasAncestor`/`enclosingMods`/`useBoundInScope`**: the 263 ms inclusive is mostly `.parent`
   getter marshal (68k). A single per-node "ancestor chain" cache did not help in the lead's
   benchmark because the JS work is small; the cost is the getter. If #1/#2 cache `parent`
   (WeakMap on the wrapper or startIndex→parent computed once), these climbs become cheap. Do
   NOT add a separate ancestor-array cache — fuse it into the node cache.
5. **`node.text` re-decodes**: only 7,001 calls on the 136 KB file — low; but several use
   `.text` where a type/field would do. Not a priority.
6. **Stat cost**: no-manifest parse does ~60–100 `statx` on Cargo.toml-then-module candidates per
   file even with the manifest-absent cache; the `isFile` calls in `rustCargoDependencyNames`
   (per-parse, not cached) and `isLocalModuleRoot` (`:5136`, called per resolution claim, not
   cached) are the repeated ones. A module-scope `Map<absPath, boolean>` for `isFile` (bounded
   like the manifest cache) removes the repeated stats. Expected wall gain small (~1–3 %), but
   the stat syscalls are 100+ per file on no-manifest projects. Measured: `w3d-loop` no-manifest
   n=2 → 392 statx under the project (192 `src/<x>.rs` etc.), manifest n=2 → 588 under project.

### 2.3 What NOT to chase

- Ancestor-chain/enclosingMods memoization alone (lead measured no win; profile confirms the JS
  climb is small vs wasm getter cost).
- `nodeLine` is a plain row read (no split) — cheap; not an issue.
- `String` splits in `writtenTypeLeafOf`/`isTwoSegmentIdentPath` are on small strings and only
  per binding — low.

---

## 3. RUST-E-09 — no-manifest ancestor re-stat per claim

Confirmed: `rustCargoDependencyNames(filePath, projectRoot)` is called **once per analyze**
(`real-rust-analyzer.ts:1313`, inside `if (ctx.projectRoot.length>0 && isAbsolute)`), and
walks ancestors with `isFile(path.join(dir,"Cargo.toml"))` until the first manifest or root —
**not cached** when no manifest exists (there is no `RUST_MANIFEST_FACTS` entry for a directory
without Cargo.toml; `manifestFactsOf` is only called once a Cargo.toml IS found).
`isLocalModuleRoot` (`:5133-5137`) does `isFile(stem+".rs") || isFile(stem+"/mod.rs")` per
`resolutionClaimFor` call (per `use` path root), no cache.

Measured cost, strace `w3d-loop` on the no-manifest copy at `src/features.rs` (depth 2):
- n=0 warm + n=1 parse → **~200 statx under the project per parse**: 97 `/src/<name>.rs` + 14
  `/src/<name>/<x>.rs` + 12 `<root>/<x>.rs` ... (the `isLocalModuleRoot` per-use-root stats: one
  parse has ~180 `use` paths → ~2 stats each).
- `Cargo.toml` stats: 4 per parse in the no-manifest case (ancestor walk: src, root, and the warm
  run's 2) → the ancestor walk itself is small (2 dirs); the large cost is `isLocalModuleRoot`.
- With a manifest: 588 project statx for n=2 (~150–200/parse) — same `isLocalModuleRoot` driver.

So E-09's "no-manifest ancestor stat per claim" is real but small (~2–4 stats per parse for the
manifest walk); the LARGER stat driver is `isLocalModuleRoot` (`isFile` on every `use` root,
cached nowhere). Both are fixed by one bounded `isFile` cache (module-scope `Map<string,boolean>`
with size cap, like `RUST_MANIFEST_FACTS` at :862) — one change covers E-09 and the larger stat
cost, and does not alter any claim decision.

---

## Probe index

| File | Covers |
|---|---|
| `w3d1.mts` | ImportInfo payload has no mount; relationship metadata has moduleMount; claims |
| `w3d2/w3d3/w3d4/w3d7/w3d8/w3d9.mts` | analyzer inline-module `self`/`super` claim arithmetic (non-root file) |
| `w3d6.mts` | xlang resolver vs analyzer mounted arithmetic comparison |
| `w3d10/w3d11.mts` | 610-file corpus scan of inline-mount claim mismatches (0 among existing-file claims) |
| `w3d-wrap2.mts` | web-tree-sitter getter call counts per parse (781k `.type`, 187k child calls) |
| `w3d-bench.mts`, `w3d-prof*.mjs`, `prof/rust.cpuprofile` | CPU profile by function (self + inclusive) |
| `w3d-perf1/w3d-one/w3d-loop.mts` | statx per parse, manifest vs no-manifest |
