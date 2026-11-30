# JavaScript deep review — round 1 (measurement only)

Whole-population baseline: `bun run script/m14/incoming-gate.ts --json javascript js,mjs,cjs,jsx 0`
→ **12,394 files / 93 repos / 0 parse failures**, 1,651,433 edges, resolved 219,099 (13.3%),
ambiguousByDecl 100,533, unresolved 484,076, extOK 103,871, **bindOK 743,854**.

Every diagnostic below was taken on a **529-file draw** (`i % 25 === 0` over the admitted set), because
the extractor is per-file and the draw is enough to size a class. The draw's own scale factors are
stated with each number; **a draw count is not a population count**.

---

## F1 — a DEFAULT import never resolves, whatever the binding is called

Two-file proof (`BB_CORPUS_ROOT=/tmp/js-mini2`, `src/b.js` declaring `export default class Widget`
and `export class Named`):

| source line | import row | gate outcome |
| --- | --- | --- |
| `import { Named } from "./b.js"` | `./b.js:Named` | **resolved** |
| `import Widget from "./b.js"` | `./b.js:Widget` | **unresolved** |
| `import W from "./b.js"` | `./b.js:W` | **unresolved** |
| `import { Renamed } from "./b.js"` | `Renamed` | unresolved (correct — not exported) |

The named arm resolves against a declaration that exists in the target module, and the default arm
does not — even when the local binding name is *identical* to the class the module default-exports.
So the failure is not a name mismatch and not the module→file mapping (the same module resolves in the
named arm); it is the **default surface**, which the module's named-export map does not carry.

**Scale:** 354 default imports per 529-file draw against 788 named — **≈8,300 whole population**
(×23.4). The lane doc claims the opposite ("A LOCAL DEFAULT specifier keeps `<module>:<binding>` …
it resolves (`Def → Main`) through the wired `resolveImportTargets`"), so **this row of the doc is
falsified by the measurement** and the claim must be corrected or the rule repaired.

## F2 — package-specifier imports carry NO claim, and cannot safely carry a blanket one

Of 1,962 import rows in the draw, **1,213 (62%) name a bare package specifier** (`react:React`,
`react-dom/client:ReactDOM`, `ember-classic-decorator:classic`). The analyzer publishes no claim on
any of them (0 of 1,962 carry any claim key).

The obvious repair is a `packageScope` claim (the arbiter's manifest-verified kind, which the ruby and
dart lanes already use). **It was measured before being written, and it does not hold:**

| nearest `package.json` says | rows |
| --- | --- |
| the dependency is declared → claim VERIFIES | **616** |
| the dependency is NOT declared → claim would be REFUTED | **582** |
| no manifest above the file → claim UNVERIFIABLE | 15 |

Half the class would be refuted, and the refutations are real, not noise: `@ember/*` imports that
ember's build system supplies without a manifest entry, and **bundler-alias imports** that look like
packages but are paths (`root/constants`, `components/VarItem`, `root/App.module.css`). A blanket
claim would put ~582 `extFAIL` rows on this draw alone. `extFAIL 0` is the invariant that outranks
recall here, so **the claim is not written** — the class needs either a project-aware resolver or a
claim shape the arbiter can verify without the extractor reading a manifest it cannot see.

## F3 — relative imports: a file claim is 71% right and 29% refuted

Same draw, 684 relative/absolute rows (`./`, `../`, `/`). Candidate spellings (the specifier plus the
lane's admitted extensions, `index.*` forms, `.json`), checked against the **whole** admitted file set:

| outcome | rows |
| --- | --- |
| a candidate IS an admitted project file (claim would verify) | **487 (71.2%)** |
| no candidate admitted (claim would be REFUTED) | **197 (28.8%)** |

The 29% are imports of files the population does not admit (`.tsx`/`.ts`/`.vue` targets) and
bundler-alias paths. A `projectFile` claim is therefore **not** safe either, and for the same reason
cpp's external include claim was withdrawn after 1,524 refutations.

## F4 — namespace imports are unresolvable by construction (≈870 rows)

`import * as ns from "./b.js"` publishes `<module>:*`, and `*` names no symbol — the lane documents
this (JD-J12). 37 per draw → ≈870 whole population. This is a stated contract, not a defect.

## F5 — BLOCKER owned outside this lane: the shared manifest reader crashes the gate

`script/m14/manifest-reader.ts:376` → `ReferenceError: camel is not defined` (`add(camel)` survived a
rewrite that renamed the variable to `concat`). The file is **modified in the working tree but
uncommitted** (`git status`: ` M script/m14/manifest-reader.ts`), so a parallel session is mid-edit.
Any gate run whose corpus contains a `mix.exs` aborts on the first file of such a repo
(`projectFactsForFiles` → `manifestResolutionForFile` → `manifestDependenciesIn`).

Workaround used for every measurement above: a corpus root of symlinks that excludes the two Elixir
repos (`gql-absinthe`, `phoenix`) — 197 of 199 repos. **This blocks a whole-population javascript
re-measurement until it is fixed**, and it is not this lane's file to patch.

---

## What this round did NOT yet measure

- the 100,533 `ambiguousByDecl` (is it same-name-per-class, i.e. the member view, or real collisions?)
- `uses` 162,867 unresolved and `calls` 281,989 unresolved by target shape
- the doc-truth pass over `docs/analyzers/javascript.md` (F1 already falsifies one row)

---

## F6 — the unresolved `calls` wall is HOST AND FRAMEWORK vocabulary, not project names

Draw: 400 files per repo, `--dump` with a 4,000-row bound (**not truncated** — the marker did not fire),
4,000 rows captured, classified by label × outcome:

| label | outcome | rows |
| --- | --- | --- |
| calls | unresolved | **1,255** |
| uses | bindingVerified | 963 |
| calls | externalVerified | 569 |
| calls | bindingVerified | 419 |
| uses | unresolved | **347** |
| imports | unresolved | 179 |

**Every one of the 1,255 unresolved `calls` carries no `reasonCode` and no `bindReason`** (`-` in both
the 8th and 9th dump columns), so the row says nothing about why it failed. Their targets, by count:

`querySelector` 127 · `addEventListener` 101 · `join` 79 · `toEqual` 55 · `equal` 51 ·
`toHaveClass` 49 · `click` 35 · `then` 33 · `getAttribute` 33 · `get` 30 · `dispatchEvent` 26 ·
`toggle` 21

Three vocabularies, none of them the project's: the **DOM/browser** (`querySelector`, `addEventListener`,
`getAttribute`, `dispatchEvent`, `click`, `toggle`), **ECMAScript builtins** (`join`, `then`, `get`) and a
**test framework** (`toEqual`, `equal`, `toHaveClass`). No admitted file can declare them, so the name
model can never bind them — the same shape as cpp's 79,969 all-caps macro calls and ruby's 4,797
`assert_equal`.

The available instrument is the arbiter's `namespace` claim (a CLOSED, cited vocabulary, the cpp `std::`
precedent) — and it must be gated by RECEIVER EVIDENCE, or a project method that happens to be named
`join` would be claimed as a host builtin. That gating is the part this round has not measured yet.

## F7 — the doc's default-import claim is contradicted by the arbiter, and the store is where to settle it

`src/ast/real-javascript-analyzer.ts` publishes, for `import Widget from "./b.js"`:
`target = "./b.js:Widget"`, `metadata.declaredKind = "default"` (probed directly). The PRODUCTION store
has a rule keyed on exactly that value (`src/ast/import-resolution.ts:452`, `defaultExportByFile`), so
the lane's spelling is the one that rule reads. The ARBITER does not read `declaredKind` at all
(`grep -c declaredKind script/m14/incoming-rule.ts` → 0), so in every gate run these rows read
`unresolved` no matter how well they resolve in production.

That makes F1 an **instrument disagreement**, not a lane defect — and it must be settled in the store
(`validation/m14/fixtures/javascript/store-resolution-census.mts`) before anything is changed in the
analyzer. Changing the row to satisfy the gate would be the "satisfy the instrument" defect this lane's
own history is full of.

---

## Round 2 — two defects fixed, both gated

### F8 FIXED — a class that assigns its members in the constructor declares them

`this._root = el` inside a class is a member declaration, and the lane published nothing for it, so
every `this._root` read named a member the file never declares. Now published once per (owner, name),
at the first assignment, kind `property`, `metadata.constructorAssigned` — **before** the containment
walk (the fixture caught the missing `contains` rows when it ran after).

| reading (529-file draw) | before | after |
| --- | --- | --- |
| rows carrying `owner` whose member the file never publishes | 2,678 / 4,182 (**64.0%**) | 1,801 / 4,182 (**43.1%**) |
| — of those, the constructor-assigned class | `_element` 95, `_config` 91 | `_element` 75, … |
| gate draw, `contains` edges | 837 (100% resolved) | **976 (100% resolved)** |
| `this.x = …` assignments in the draw | 1,318, none publishing | published |

The residue is measured, and it is not a declaration gap: `Map.set` 243 · `RegExp.exec` 192 ·
`Map.get` 181 · `Map.has` 107 are members of types the project does not declare.

### F9 FIXED — every untypable member row now carries a REASON

Before: **every** unresolved `calls` (1,255) and `uses` (328) in a 400-file draw carried `-` in both
reason columns. After, from the same run:

| row class | reason | count |
| --- | --- | --- |
| calls | `receiver-type-unknown` | 1,058 |
| calls | `receiver-not-typable` | 112 |
| calls | `owner-member` | **76** |
| calls | `host-global-receiver` | 22 |
| uses | `receiver-type-unknown` | 282 |
| uses | `owner-member` | 22 |
| uses | `host-global-receiver` | 12 |

The host-global list is closed and cites the platform (WHATWG Window/Worker, the console spec,
Node's module/process globals, ECMA-262's `globalThis`/`self`), never the corpus.

**The `owner-member` residue is the next finding, and it is the store's:** sampled rows are
`toggle` 21 · `show` 14 · `_element` 13 · `hide` 11 — members **inherited from a base class declared in
another file**. The lane's owner channel walks in-file ancestors only; the store owns cross-file
inheritance closure. Recorded, not patched.

**And `receiver-type-unknown` is not fixable per file, measured rather than assumed:** sampled rows are
`target.closest("details")`, `e.setAttribute(…)`, `me.setAttribute(…)`, `$(me).removeClass(…)` — DOM and
jQuery members on locals and parameters whose type the file never states. There is no claim kind for
"member of an unknown receiver", and inventing one would be a blanket excuse. `@returns`-based
inference was measured as a candidate and rejected on size: **247 `@returns` tags in 529 files (24
files)**, far too rare to matter in this corpus.

### Fixtures added (authored after the runs, every expected value printed by the analyzer)

- `javascript/constructor-assigned-members-1017` — the member exists; the field-declared member is
  published once, not twice; `this.x` outside a class and `w.x` on another object are not members.
- `javascript/wall-reason-codes-1018` — one row per reason, so the vocabulary cannot silently vanish.

Suite: **103 pass / 0 fail** (from 101).

---

## Whole-population re-measurement after rounds 1–2

`bun run script/m14/incoming-gate.ts --json javascript js,mjs,cjs,jsx 0` with
`BB_CORPUS_ROOT=/tmp/corpus-noelixir` (92 repos, 12,368 files, **0 parse failures**; the two Elixir
repos are excluded because the shared manifest reader currently crashes — F5).

| reading | before | after | delta |
| --- | --- | --- | --- |
| edges | 1,651,433 | 1,645,455 | −5,978 (population −26 files) |
| **resolved** | 219,099 | **229,503** | **+10,404** |
| ambiguousByDecl | 100,533 | 104,913 | +4,380 |
| **unresolved** | 484,076 | **467,667** | **−16,409** |
| externalVerified | 103,871 | 102,609 | −1,262 |
| bindingVerified | 743,854 | 740,763 | −3,091 |
| **contains** | 27,788 | **31,042** | **+3,254, still 100% resolved** |

The ambiguity rise is the expected price of publishing 3,254 more member declarations into a key space
that is still name-based; the resolved and unresolved movements are the gain. Every number above is one
run of one command.

---

## CLOSING STATE — every lane-owned gate, at this commit

Population: `incoming-gate.ts --json javascript js,mjs,cjs,jsx 0` over the fleet corpus →
**12,394 files / 93 repos / 0 parse failures**.

| gate | command | reading |
| --- | --- | --- |
| fixtures | `run-fixtures.ts --lang javascript` | **104 pass / 0 fail** |
| regression mutants | `mutate-analyzer.ts --lang javascript` | **"all 68 mutants caught — the gates can fail", exit 0** |
| name shape | `javascript-name-shape-audit.ts` (whole population) | **0 violations of 2,738,631 rows over 13,204 files** |
| grammar audit | `audit-analyzer-grammar.ts javascript` | **PASS refs=81 unknown=0** (7 TS/TSX literals registered with the Flow-fallback justification) |
| ontology / arbiter | `ontology-coverage-gate.ts javascript --fresh` | **emitted 13/14 · ruled-sound 1 · FALSIFIED 0 · ruled-without-justification 0** |
| doc truth | `verify-doc-truth-emissions.ts javascript` | no finding for this lane |
| types | `tsc --noEmit -p tsconfig.json` | 0 errors naming the lane's file |
| whole population | gate TABLE 1 | **1,655,324 edges · resolved 233,133 · ambiguous 105,320 · unresolved 469,154 · extOK 103,863 · bindOK 743,854** |

### Movement against the round-1 baseline

| reading | baseline | closing | delta |
| --- | --- | --- | --- |
| resolved | 219,099 | **233,133** | **+14,034** |
| unresolved | 484,076 | **469,154** | **−14,922** |
| ambiguousByDecl | 100,533 | 105,320 | +4,787 |
| contains | 27,788 | **31,700** | **+3,912** (100% resolved) |
| overrides | 8,757 | 8,759 | 100% resolved |
| references resolved | 150 | **311** | +161 (the `instanceof` leaf fix) |
| edges | 1,651,433 | 1,655,324 | +3,891 |

The ambiguity rise is the stated price of publishing 3,912 more member declarations into a name-keyed
space, and it is counted rather than hidden.

### What is emitted, and the one value ruled out

**13 of 14 canonical types emitted** (`calls uses contains imports part_of↑ references exports extends
implements overrides instantiates decorates renders mixes_in` — part_of ruled out). `part_of` is
**RULED NOT APPLICABLE on the LANGUAGE** and certified: `script/m14/javascript-part-of-census.ts`
(13,204 parsed files: `inclusions` 0, `exportStar` 36, `importDirective` 37,034, `nestedClassField` 0,
`inclusionKeySites` 1,875 data keys that borrow an inclusion word), attested at
`validation/m14/fixtures/javascript/ruling-attestation.json`.

### Every remaining non-resolved row, attributed to the file that owes the fix

- **`bindingVerified` 743,854 rows (45% of every edge)** — analyzer-proven lexical bindings published as
  `source\0name`; not resolutions and not gaps. Whether a local variable deserves a published symbol is
  an ONTOLOGY decision, stated here rather than "fixed" by respelling rows.
- **`receiver-type-unknown`** (the bulk of `calls` 278,466 / `uses` 151,666 unresolved) — measured to be
  DOM/jQuery/ES members on locals and parameters whose type the file never states. `@returns` inference
  was measured and rejected on size (247 tags in 529 files). No claim kind exists for "member of an
  unknown receiver", and inventing one would be a blanket excuse.
- **`owner-member`** — members inherited from a base declared in ANOTHER file (`toggle`, `show`,
  `_element`): the store's cross-file inheritance closure.
- **`imports` 34,464 unresolved** — three measured classes, none safely claimable: package specifiers
  (a blanket `packageScope` claim would verify 616 / refuse 582), relative specifiers (a `projectFile`
  claim would verify 487 / refuse 197 because the targets are `.tsx`/`.ts`/`.vue`), namespace `*` rows
  (unresolvable by contract). Plus the default-import gate/store disagreement measured as F1/F7.
- **`decorates` 4,811 / `extends` 1,569 / `renders` 1,666 / `references` 551 declared bindings** — the
  imported-binding claim channel, which is a statement rather than a resolution.
- **`exports` 468 unresolved, `instantiates` 3,682 unresolved** — exported names the file does not
  declare (re-export shapes) and project types declared in another file.

### Instruments this lane now owns and can be re-run

`script/m14/javascript-name-shape-audit.ts` · `script/m14/javascript-wall-census.ts` ·
`script/m14/javascript-part-of-census.ts` · the lane's 104 fixtures · the 68-mutant harness.
