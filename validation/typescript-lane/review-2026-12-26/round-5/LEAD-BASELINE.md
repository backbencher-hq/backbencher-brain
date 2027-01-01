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

## Cross-language baseline on the round-5 element-plus store (.ts-store-r5)

- Bridge facts: **3,270** — import-path 2,951 (imports), message-contract 315 (requests),
  http-contract 4 (requests). No ffi / subprocess / generated-code / schema-contract in this
  corpus (a Vue UI library has no native addon, no scripts crossing languages, no protobuf/GraphQL).
- Bridge links: **458** — import-path only: typescript→vue 338, tsx→vue 112, typescript→scss 5,
  vue→typescript 2, typescript→css 1. Every one carries a `witness` whose quoted specifier equals
  its `to_name` (458/458 verified, 0 mismatches).
- Cross-language relationship rows (`is_cross_language=1`): 968 — vue→typescript 684,
  typescript→vue 229, tsx→vue 59; by mechanism import-path 2,288 (all rows incl. non-source),
  include-chain 34.
- Files by language: typescript 1,047, vue 1,008, scss 170, tsx 141, markdown 115, json 53,
  yaml 37, bash 5, javascript 4, html 2, css 1.

### Open cross-language questions handed to lane C

1. **Vue/TS `emitter.emit('<event>')` → message-contract facts (315 on element-plus, e.g.
   `focus`, `blur`, `click`, `scroll`, `pick`, `visible-change`)**. The contract defines
   message-contract as "a Kafka topic / SQS queue / Redis channel / event name shared across
   services". Those Vue events are in-process component emitter events, not broker channels.
   Today they pair with nothing in this corpus (0 message links), but a project that also has a
   backend topic named `click`/`focus` would pair a Vue emitter with a broker define — a
   potential FALSE cross-language claim. Decide: keep (contract says "event name"), or
   restrict the TS emitter arm to broker-named receivers (producer/kafka/client/emitter assigned
   from a broker lib), matching the `send()` guard the lane C round-4 fix added.
2. **import-path link direction**: define_language=typescript, request_language=vue for a TS file
   importing a `.vue` file — confirm the contract's define/request convention for self-pair
   mechanisms is intended (it is documented as "self-pairs from → to"), and that readers
   (bb_cross_language / hover / bb bridges) present it as an import edge, not a call.
3. **TS↔GraphQL / OpenAPI / proto / gRPC / message / FFI / subprocess / generated-code**: none fire
   on element-plus; the round-4C fixture gates cover them. Re-verify each on the round-4
   bridge-contract fixture and record a per-mechanism truth check on a corpus that has them.

## Resolution-potential analysis on the round-5 store (lead)

- 1,924 unresolved TS-source rows have a leaf name that IS declared somewhere in the project
  (the plausible-resolution pool): 865 withdrawn-unproven-receiver, 202
  withdrawn-owner-without-provable-member, 589 declared-external-import (mostly same-name
  coincidences with workspace/package symbols), 9 unmarked gap.
- 430 unresolved rows carry `metadata.owner`; 146 of those have an owner that IS a project
  symbol name; 79 of those have a member symbol of the target name owned by a symbol with that
  owner name (i.e. a real member binding is reachable once the owner proof is joined).
- Owner histogram of the 430: HTMLElement 41, Dayjs 40, SelectProps 29, KeyboardEvent 27,
  Table 18, Set 17, Node 17, Store 15, Map 15, Date 15, TinyColor 14, MarkdownRenderer 11,
  Array 11, XMLHttpRequest 8, WeakMap 7. Most are lib/DOM/external types (genuinely external);
  the project-typed owners (SelectProps, Table, Store, MarkdownRenderer, …) are where member
  proofs can still bind.
- Note: `metadata.calleeExpression` for chained calls is sometimes a multi-line slice of the
  call chain (`diffOutput\n .split('\n')\n .map(...)\n .filter`) — a consumer reading
  calleeExpression for the receiver must tolerate that; the leaf (`r.target_external`) is safe.

## Fresh-store re-measure after round-5 code (2026-12-31)

Rebuilt `.ts-store-r5` from scratch with the round-5 branch code (main @ c4512cb9c: 0.3.2 + the
user's JSX component rule + TS-A5-001 member-receiver evidence + TS-R-054 lib-member/parameter
prototype arm + TS-R-055 dist-entry probe). Index took **9m 35s** (parse 247s, derive 323s;
round-4 baseline was 15m 9s, round-3 33m 22s).

- TS-source rows: **18,105**; resolved **9,039 (49.9%)**. Row count grew by 365 vs the
  pre-round-5 baseline (17,740) — the new analyzer arms emit more rows (member-expression
  receivers, parameter-prototype calls).
- Unresolved by policy: declared-external-import 3,259; withdrawn-unproven-receiver 2,128
  (was 2,189); terminal-local-binding 1,403; declared-external 997 (was 896);
  external-marked-no-policy 960; withdrawn-owner-without-provable-member 202; unmarked-gap 82;
  refused-non-code-target-language 21; refused-external-claim 12.
- **Workspace project-package false-external claims: 1,222 rows remain** (declared-external-import
  whose externalSpecifier is @element-plus/utils, element-plus, @element-plus/hooks, …). Root
  cause traced to `findProjectRoot` stopping at the nearest package.json; assigned to ts-review-a
  (real-typescript-analyzer.ts), with the monorepo mini-fixture requested.
- Cross-language on the fresh store: facts 3,270 (import-path 2,951, message-contract 315,
  http-contract 4); links 458 (all import-path); xl rows import-path 2,285 + include-chain 34.
  Same as the pre-round-5 baseline (the round-5 TS code did not change bridge emission).

## Receiver-class findings handed to the owners (2026-12-31)

- **`useNamespace('x')` return value members (~200 rows in withdrawn-unproven-receiver)**: the
  largest single receiver class after the lib arms. `const ns = useNamespace('button')` then
  `ns.is(...)`, `ns.b()`, `ns.e('x')`, `ns.m`, `ns.be`, `ns.em`, `ns.cssVarBlockName`, ...
  (measured calleeExpression histogram: `ns.is` 53, `ns.e` 53, `ns.b` 27, `ns.be` 12,
  `ns.cssVarBlockName` 11, `ns.em` 8). `useNamespace` returns an OBJECT LITERAL
  (`packages/hooks/use-namespace/index.ts:106` `return { namespace, b, e, m, be, em, bm, bem, is,
  cssVar, ... }`), and the analyzer publishes NO member symbols for a returned object literal
  (probe `r5-objlit-probe.ts`: symbols are only `useNamespace`, `useIt`; `n.is`/`n.b` carry
  `typescriptUnresolvedReceiver`). This is the same class as `ts-review-a`'s TS-A3-004 one-hop
  return-annotation typing, but for an object-literal return: to resolve `ns.b()` the analyzer
  must know the returned literal's shape (infer from `return { … }` members, or from a declared
  `ReturnType`/return annotation). Owner: ts-review-a (analyzer); the store side can only bind
  once the analyzer publishes the member evidence or caller-side type.
- `this.$refs.input.focus` (9): nested member on a ref — `$refs` is `Record<string, any>` so
  the member chain has no typed owner; external DOM method anyway (the lib-member arm covers
  only receivers typed as lib globals/param annotations).
- `slots.default` (16): `slots` is a `Slots` object — the member is a render function, not a
  project symbol; genuinely external/generic.

## Complete-store re-measure (2027-01-01, authoritative)

Both runs are COMPLETE full-pipeline indexes of the same element-plus corpus (2,583 files):

| store | TS+tsx rows | TS+tsx resolved | vue rows | vue resolved | links | xl rows |
|---|---:|---:|---:|---:|---:|---:|
| `.ts-store-r5` (round-4 code) | 18,105 | 9,039 (49.9%) | 25,180 | 12,029 (47.8%) | 458 | 2,319 |
| `.ts-store-r5-final` (round-5 code) | 17,740 | 8,894 (50.1%) | 25,069 | 15,480 (61.7%) | 911 | 3,111 |

TS unresolved buckets on `.ts-store-r5-final` before the TS-A5-006 disposition: declared-external-import
2,983; withdrawn-unproven-receiver 2,058; terminal-local-binding 1,394; declared-external 1,122;
external-marked-no-policy 848; unmarked-gap 303; withdrawn-owner-without-provable-member 110;
refused-non-code-target-language 20; refused-external-claim 7; refused-cross-language-leaf 1.
TS-A5-006 (workspace barrel re-exporting an external package) then declares 219 of the 303
unmarked gaps external (303 → 84). The interrupted `.ts-store-r5-after` run (unmarked 4,489) is
NOT a valid measurement and is superseded by this table.
