# Round 2 — end-to-end verification of the tsconfig path-alias pass (TS-B2-002)

Project: `tsconfig.json` `{"compilerOptions":{"baseUrl":".","paths":{"@/*":["src/*"]}}}`,
`src/lib/f.ts` exports `helper`, `src/client.ts` does `import { helper } from '@/lib/f'`.

Command: `BB_DATA_DIR=<dir>/aliasdata npx tsx src/cli/index.ts index <dir>/aliasproj --no-setup --concurrency 1`

Store check:
- `calls helper` -> `src/lib/f.ts:helper` line 1, `bindingBasis: ts-path-alias-import`,
  `isExternalTarget: null`, `bindingPolicy: null` (the analyzer's false external claim was cleared
  and the call bound).
- `imports @/lib/f:helper` -> `src/lib/f.ts:helper` bound, no refusal.
- `exports helper` -> `src/lib/f.ts:helper`.

Data dir removed; fixture project committed.
