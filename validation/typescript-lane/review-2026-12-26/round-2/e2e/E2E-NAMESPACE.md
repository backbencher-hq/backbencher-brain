# Round 2 — end-to-end verification of the namespace owner channel (TS-R-028)

Command:

```
BB_DATA_DIR=<dir>/nsdata npx tsx src/cli/index.ts index <dir>/nsproj --no-setup --concurrency 1
```

Project `ns.ts`:
```ts
namespace N { export function f() { return 1 } export function g() { return 2 } }
export function caller() { return N.f() }
```

Store check (before and after `bb index --post`):
- `calls` `caller -> f` bound, `bindingBasis: ts-namespace-owner`, `owner: N`,
  `ownerEvidence: namespace`, `bindingPolicy: null`, `typescriptUnresolvedReceiver: null`.
- `--post` re-run keeps the same row (basis unchanged) — the shared owner channel withdraws the
  owner-carrying row in `resolveRelationships`, then the TS namespace-owner pass re-binds it.

Data dir removed; fixture project committed.
