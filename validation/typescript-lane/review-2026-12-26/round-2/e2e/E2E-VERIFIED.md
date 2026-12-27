# Round 2 — end-to-end verification of the TS store passes (real pipeline)

Command (isolated data dir):

```
BB_DATA_DIR=<this dir>/data npx tsx src/cli/index.ts index <this dir>/tsproj --no-setup --concurrency 1
```

Result: `indexed 3 files, 12 symbols, 16 relationships, 12 embeddings`; all 11 derived phases ok.

Store checks (project def4ea91…, `src/path.ts` + `src/caller.ts`):
- `calls pathBasename` -> `path.ts:basename` with `bindingBasis: import-alias` — the alias pass
  (wired in wave 1) resolved `import { basename as pathBasename }`.
- `calls dispose` (`super.dispose`) -> `path.ts:dispose` line 3 (Base), `bindingBasis: owner-member`,
  `bindingPolicy: null` — the super guard (wave 1) did NOT withdraw parent dispatch (correct).
- `uses x` -> `path.ts:x` with `owner: C`, `ownerEvidence: this`, `bindingBasis: owner-member`.
- `overrides Child.dispose -> Base.dispose` and `extends Child -> Base` present.

The generated data dir was removed after the check (reproducible with the command above; the
fixture project is committed).
