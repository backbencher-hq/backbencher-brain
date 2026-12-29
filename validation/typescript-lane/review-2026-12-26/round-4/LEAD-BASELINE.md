# Round 4 — lead baseline measurements (2026-12-28)

Worktree: `.agents/worktrees/typescript-round4`, branch `typescript-round4-2026-12-28`, from
`main` @ `2bd3b8eeb` (0.3.0 + xl bridge completion + bb bridges report).

## Gates at start

- TS fixtures: 147 pass / 0 fail
- `npx tsc --noEmit`: clean
- `ts-no-regex-count`: 0 regex patterns
- xl gates: verify-bridge-contract 33/33, verify-bridge-langs 54/54, verify-bridge-schema 80 checks,
  verify-bridge-broker 36/36, verify-graph-bridges 17/17, verify-bridge-flow 45/45,
  verify-cli-bridges 19 checks

## Differential (30-file, `--lang typescript --sample 30 --no-batch`, sample hashes
`c3c40e5566eccc91` vue-core / `7253a40d48a3c178` element-plus)

| lane | MISSING | unexplained | analyzer edges |
|---|---:|---:|---:|
| vue-core | 55 | 41 (3.5%) | 1188 |
| element-plus | 17 | 41 (5.9%) | 693 |

Unexplained buckets: vue-core references 28 / uses 13 (`component\0name`-style NUL local-binding
spelling: 10, plain `references App->AppConfig` style type mentions: 31); element-plus uses 22 /
references 19 (NUL: 4, plain: 37).

MISSING buckets: vue-core references(type) 20, references(resolved) 13, uses(expr) 8,
uses(field) 6, uses(type) 5, contains 2, calls 1; element-plus uses(field) 6, uses(expr) 4,
references(type) 3, references(resolved) 2, contains 1, uses(type) 1.

## Fresh store (element-plus, 2,583 files, 9 languages, all derived phases ok)

Index took **33m 22s** (parse 680s, derive 1,233s) — a performance observation in its own right.

TS-source relationship rows: 17,686 total, 8,174 resolved (46.2%). Unresolved by policy:
| policy | rows |
|---|---:|
| declared-external-import | 2,680 calls + 1,183 refs + … |
| withdrawn-unproven-receiver | 2,653 calls + 117 uses |
| terminal-local-binding | 973 calls + 280 refs + 141 uses |
| external-marked (no policy) | 689 refs + 128 calls |
| withdrawn-owner-without-provable-member | 150 calls + 52 uses |
| (gap — no policy, no marker) | 108 calls + 40 refs + 10 uses + 4 renders + 2 extends |
| declared-external | 136 calls + 93 refs |

## Candidate defects seen while triaging (handed to the lane owners)

1. **Double emission for declared-type mentions.** `interface App { config: AppConfig }` emits BOTH
   `references App->AppConfig` (declared_type) and `uses App->AppConfig`, while the TS references
   oracle derives neither for that interface member. Probe `r4_truth_probe3.ts` reproduces on a
   3-line source. Either the oracle lacks interface-owned member type mentions (a harness gap to
   record) or the duplicate is a real double edge (P3) — the same pair is emitted for `Plugin`.
2. **`component\0name` NUL-spelling rows**: the local-binding seam re-spells `uses`/`calls` targets
   as `<callable>\0<binding>` (`applyLocalBindingSpellings`), and the differential oracle has no
   rule for the NUL spelling in `uses` (10 unexplained vue-core rows). Probe `r4_lead_probe.ts`.

## After the oracle fixes (same pinned sample this run: c3c40e5566eccc91 / 7253a40d48a3c178)

| lane | before MISSING | before unexplained | after MISSING | after unexplained |
|---|---:|---:|---:|---:|
| vue-core | 55 | 41 (3.5%) | **53** | **18 (1.5%)** |
| element-plus | 17 | 41 (5.9%) | **16** | **32 (4.6%)** |

Fixes behind the move (lead): `typescript-uses.ts` — a template read of a PARAMETER now
publishes (commit ee9fa2ee6) and a statement block's local declarators suppress sibling reads
(commit 0a1428491); `typescript-references.ts` — declaration-owned type mentions keep their
`references` row (commit d04ee326b). The remaining unexplained are uses=9/refs=9 on vue-core and
uses=22/refs=10 on element-plus (namespace-attributed type mentions and module-level annotated
`uses` are the two oracle gaps not yet closed).

## A/B on one pinned sample (`5a46e33cb486cc6d` vue-core / `0ac6ce3365f3e822` element-plus)

Same sample, same analyzer, only `script/m14/oracles/typescript-uses.ts` varied (HEAD~1 oracle vs
the template-wrap + nested-declaration fixes, commit 4354aa845):

| lane | before MISSING | before unexplained | after MISSING | after unexplained |
|---|---:|---:|---:|---:|
| vue-core | 138 | 50 (3.0%) | **127** | **42 (2.5%)** |
| element-plus | 43 | 15 (2.4%) | **36** | **14 (2.2%)** |

Both lanes improve in both directions on the identical sample. The earlier pair (vue-core 41 -> 18,
element-plus 41 -> 32) was the first oracle round on sample `c3c40e55`/`7253a40d`.

## Oracle gap recorded, not fixed (2026-12-29)

- **`instanceof` on a non-declared type** (`p instanceof HTMLElement`, `Qux`): the analyzer emits
  `references -> Qux (instanceof_check)` for declared AND undeclared names, but
  `typePositionNodes` in `script/m14/oracles/typescript-references.ts` never marked the right
  operand of an `instanceof` binary_expression as a type position, so an undeclared/DOM type
  derived no truth row. Adding the mark was measured NEUTRAL on a pinned 30-file draw
  (`7e1f54d0`/`7411e382`: unexplained unchanged at 22 and 3) because the SAME change exposed a
  pre-existing oracle over-attribution: the references oracle attributes a class METHOD BODY to
  the enclosing class as well as the method (`class A { m(x:any){ x instanceof D } }` derives
  `A->D` AND `m->D`; the analyzer emits `m->D` only). Fixing that over-attribution first is
  required before the instanceof rule is worth landing.
- **`as` cast target** (`const z = p as Baz`): analyzer `z->Baz (cast_target)`; oracle derives
  `f->Baz` (enclosing function, not the annotated local). Same oracle-side attribution class.
- **`instanceof` marks the LEFT operand too** if naively marked — left is an expression read
  (`f->el`), matching the analyzer's expression reference; keep it expression-side.

## Round-4A analyzer fixes landed on main (ts-review-a, clean branch)

- TS-A4-002 `82bc9bbb4` — `uses` dedupe against the main type pass (`class C { field: Id }` no
  longer emits two `uses C->Id`); fixture `declared-type-uses-dedupe`.
- TS-A4-003 / TS-R-050 `d9415a641` — callback-bound object literal keeps `contains App->setup`
  (oracle `ctx === "callback"`, JS twin parity); fixture `callback-bound-literal-containment`.
- TS-A4-004 / TS-R-048 `ba2046c47` — heritage bases are type mentions: `interface A extends B`
  emits `references A->B` + `uses A->B` (in-file) and imported `implements I` emits `references`.
  Fixture `heritage-type-references`.

Fixtures on main: **150 pass / 0 fail**; tsc clean; analyzer regex count 0.

## Final round-4 oracle results (main @ 74c3a1e74, 2026-12-29)

Additional oracle truth fixes landed after the round-4C/A merges (lead):
- `typescript-uses.ts`: enum member read is a `uses` (`enumMemberNames`, enum `A.SETUP`);
  `typeof p` type query publishes `uses` on declaration-owned positions only; a module-level
  annotated declarator's type mention publishes `uses`.
- `typescript-references.ts`: type arguments in a declarator initializer belong to the
  declarator (`const w = wrap<Baz>()` -> `w->Baz`), not the enclosing source; a declaration-owned
  type mention keeps its `references` row; `typeof`/`uses` surfaces align with the analyzer.

Differential on the latest rotations (30-file sample):
| draw | vue-core MISSING | vue-core unexplained | element-plus MISSING | element-plus unexplained |
|---|---:|---:|---:|---:|
| baseline start of round 4 (`c3c40e55`/`7253a40d`) | 55 | 41 (3.5%) | 17 | 41 (5.9%) |
| after oracle fixes (`c3c40e55`/`7253a40d`, same sample) | 53 | 18 (1.5%) | 16 | 32 (4.6%) |
| after oracle fixes (`5a46e33c`/`0ac6ce33`) | 127 | 42 (2.5%) | 36 | 14 (2.2%) |
| after typeof/annot/enum/type-arg fixes (`7e1f54d0`/`7411e382`) | 77 | 22 (1.0%) | 15 | 3 (0.6%) |
| after round-4A analyzer fixes (`9ff3758f`/`6a684e14`) | 47 | 10 (0.4%) | 30 | 23 (2.6%) |

Rotation varies per run (cold pool), so only same-hash rows are directly comparable; the trend on
every draw is downward. Fixtures: 150 pass / 0 fail; tsc clean; analyzer regex 0; xl gates
45/45, 62/62, 104/0, 43/43, 18/18, 46/46, 19 checks; all 50 language suites green.

Open recorded: instanceof/`as`-cast oracle attribution (needs the class-body over-attribution
fixed first; neutral alone), TS-R-003 BLOCKED on a tsconfig-paths corpus, TS-R-060 SFC
default-export imports (261), Go gRPC Invoke vs proto Service.Rpc (low), TS↔package-import
bridges declared not-in-contract.

## Two further oracle fixes after the instanceof/cast note (2026-12-29)

- `dd1a70755` — **nested named declaration owns its body**: `class A { m(){ x as D } }` is `m->D`
  only; the oracle's class walk also descended into the method body and derived a truth-only
  `A->D`. Now `collect()` returns at method/nested-function/class declarations.
- `56b5bfd05` — **the right operand of `instanceof` is a type position**: `method->Qux`
  (pinned by type-usage-graph) and `el instanceof HTMLElement` now derive; the left operand
  stays expression-side. A/B on sample `0839a3eb`/`650fa18b` measured neutral (then 13/9
  unexplained), and the fixture-pinned row now derives.

TS-R-060 note: a `<script lang="ts" setup>` SFC now emits the implicit
`exports -> default` row (`metadata: {isDefault:true, sfcDefaultExport:true, sfcScriptSetup:true,
localName:"<ComponentName>"}`) — verified on a minimal Card.vue store, 2026-12-29. Remaining
TS-R-060 scope is the barrel files that still carry no `exports` row.
