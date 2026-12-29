# Round 5 — lead baseline (2026-12-29)

Worktree `.agents/worktrees/typescript-round5`, branch `typescript-round5-2026-12-29`, from main
@ `1e6b6b4ed`. Element-plus baseline store: `.ts-store-r5` (2,583 files, 11 languages, all
derived phases ok; index took **15m 9s** — parse 251s, derive 645s; faster than round 4's 33m).

## Gates at start
- TS fixtures 150 pass / 0 fail; `npx tsc --noEmit` clean; ts-no-regex-count 0.
- xl gates: contract 45/45, langs 62/62, schema 104/0, broker 43/43, graph 18/18, flow 46/46,
  cli 19 checks.

## TS-source relationship rows (element-plus store, baseline)

17,740 rows; **8,879 resolved (50.1%)**; 8,861 unresolved.

| kind | rows | resolved | resolved% |
|---|---:|---:|---:|
| calls | 7,797 | 1,337 | 17.1% |
| references | 5,225 | 3,192 | 61.1% |
| contains | 2,855 | 2,853 | 99.9% |
| uses | 1,704 | 1,377 | 80.8% |
| renders | 84 | 76 | 90.5% |
| extends | 52 | 28 | 53.8% |
| instantiates | 23 | 16 | 69.6% |

Unresolved by policy:
| bucket | rows |
|---|---:|
| declared-external-import | 3,223 |
| withdrawn-unproven-receiver | 2,189 |
| terminal-local-binding | 1,394 |
| declared-external | 896 |
| external-marked-no-policy | 848 |
| withdrawn-owner-without-provable-member | 202 |
| unmarked-gap | 81 |
| refused-non-code-target-language | 20 |
| refused-external-claim | 7 |
| refused-cross-language-leaf | 1 |

## Findings handed to lane B (store resolution)

1. **Workspace packages still marked declared-external-import**: `@element-plus/utils` 219,
   `@element-plus/build-utils` 12 — these are PROJECT code (`packages/utils`, `internal/build-utils`)
   that TS-R-055's workspace map should bind. (`mod` is null on these rows; the specifier is in
   `metadata.importedBinding.specifier` / `importedBindingSpecifier`.)
2. **withdrawn-unproven-receiver top targets**: push 148, forEach 139, map 98, includes 92,
   filter 73, slice 60, is 58, indexOf 45, e 45, splice 37, replace 34, b 31, add 30, reduce 29,
   some 27, focus 25, get 24, getBoundingClientRect 23, trim 22, find 21, join 20, default 20,
   every 19, call 18, startOf 17. Most are Array/String/DOM prototype methods on untyped
   receivers — the lib-vocabulary arm covers lib globals but not members of a *typed* or
   *literal* receiver (`arr.map`, `str.trim`, `el.focus`, `el.getBoundingClientRect`).
3. **unmarked gaps (81)**: CascaderNode 10, K 9, key 4, JSX.IntrinsicAttributes 4, map 3,
   is 3, commit 3, P 3, AvatarGroup 3, has 2, call 2, bm 2, DatePickerPanel 2, plus one-offs.
4. **declared-external-import genuinely external** (vue 2405, lodash-unified 128, dayjs 85,
   @vueuse/core 64, @vue/test-utils 57, path 28, consola 26, vitepress 25, @floating-ui/dom 25,
   fs/promises 13, @popperjs/core 12, @ctrl/tinycolor 12, util 11, vue-component-type-helpers 10,
   vitest 10, vue-router 7) — correctly external; leave as declared.

## Findings handed to lane A (analyzer)

- Member-expression receivers: `new ns.Thing()` emits `instantiates f->Thing` with no receiver
  evidence; `v instanceof ns.Thing` emits nothing. The JS lane fixed the analogous cases
  (JA-065/066 on main). Decide + fix TS parity.
- TS-A3-O1 chained `new Ns.W().run()`; TS-A3-O3 callback cast attribution.
- Full grammar/symbol audit + relationship-kind audit; perf of analyzer hot paths.
