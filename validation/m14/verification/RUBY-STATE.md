# RUBY-STATE — the lane's current state, with the numbers that say so

**As of 2026-11-29 (deep round, wave 6 — final).** Every number below was produced by the file named beside it
in this same directory. If a number and its artifact disagree, the artifact is right and this page is
stale.

Analyzer: `src/ast/real-ruby-analyzer.ts` · doc `docs/analyzers/ruby.md` · spec
`script/m14/spec/ruby-completeness.json` · fixtures `validation/m14/fixtures/ruby/` (19) ·
grammar `wasm/tree-sitter-ruby.wasm` (sha256 `93a5022855314cdb…`, tree-sitter-ruby 0.23.1).

## 1. The arm

`BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories bun run script/m14/incoming-gate.ts ruby rb 0`
— **958 admitted `.rb` across 14 repositories, 0 parse failures, 0 degraded, `index=no` (arm A)**.
Artifact: `validation/m14/measurements/ruby-arm-2026-11-29-final.log`.

| type | edges | resolved | collRes | amb(decl) | amb(kind) | unresolved | extOK | causeOK |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| calls | 58,087 | 13,726 | 0 | 16,297 | 9,176 | **12,070** | **15,882** | 0 |
| uses | 4,757 | **3,887** | 0 | 84 | 0 | **786** | 0 | 0 |
| contains | 12,055 | 12,055 | 6,671 | 0 | 0 | 0 | — | — |
| imports | 1,303 | 30 | 0 | 12 | 10 | **119** | **1,139** | 0 |
| references | 1,303 | 30 | 0 | 12 | 10 | **119** | **1,139** | 0 |
| exports | 1,425 | 1,423 | 0 | 2 | 2 | 0 | — | — |
| extends | 1,895 | **1,324** | 0 | 386 | 2 | 156 | **29** | — |
| implements | 0 | 0 | 0 | 0 | 0 | 0 | — | — |
| overrides | 2,595 | 483 | 0 | 218 | 0 | **60** | **425** | **1,409** |
| instantiates | 3,429 | 1,834 | 0 | 236 | 15 | 81 | **1,278** | — |
| decorates / renders / part_of | 0 | 0 | 0 | 0 | 0 | 0 | — | — |
| mixes_in | 396 | 322 | 0 | 34 | 10 | **19** | **21** | — |
| **TOTAL** | **87,245** | **35,114** | 6,671 | **17,281** | 9,225 | **13,416** | **19,913** | **1,409** |

The closure is exact once the gate's third external outcome is counted: `35,114 + 17,281 + 13,416 +
19,913 + 1,409 + 112 unverifiable = 87,245`. The 112 are `packageScope` claims the run could not answer
(a package no manifest in that repository names) — reported as what they are, never folded into the
verified column. `amb(kind)` is a subset of
`amb(decl)` and `collRes` a subset of `resolved`; both are reported beside and never added.

**Verdict:** clause 2 (named cause per gap) **ok**, clause 3 (cause ruled over the SAME population)
**ok**, clause 4 (`extFAIL / bindFAIL / causeFAIL = 0`) **ok**, clause 1 (everything resolves or
carries a verified claim) **FAIL** — 30,697 ambiguous/unresolved rows. That is the honest wall and §4
prices it.

**Against the session's starting point** (85,424 edges / resolved 30,319 / amb 19,229 / unresolved
35,705 / extOK 0): determinate rows `resolved + extOK + causeOK` **30,319 → 56,436 (+26,117)**,
unresolved **35,705 → 13,416 (−22,289)**, ambiguity **19,229 → 17,281 (−1,948)**. `calls` resolved is the one
number that FELL (15,171 → 14,094) and that is the store's owner-channel withdrawal, priced in §3.

## 2. Gates

| gate | command | result |
| --- | --- | --- |
| fixtures | `bun run script/m14/run-fixtures.ts --lang ruby` | **26 / 26 pass** (13 new this session) |
| mutants | `bun run script/m14/mutate-analyzer.ts --lang ruby` | **59 / 59 caught**, 0 survivors (the two wave-6 additions are INJECTIONS: the fixes they pin are absences, so the only way to prove the fixtures' forbid rows can fail is to add the row they forbid) |
| M12 whole-corpus oracle | `bun run script/m14/ruby-oracle-verify.ts` | rack's **95 files AGREE in both directions** on all ten labels (2,005 calls · 1,126 contains · 155 exports · 29 extends · 341 imports · 254 instantiates · 15 mixes_in · 114 overrides · 341 references · 177 uses) |
| claim + identity census | `npx tsx validation/m14/fixtures/ruby/claim-census.mts` | **PASS** — 12 claim classes re-derived, **31 decoys silent**, **1,043 corpus file claims** re-checked on disk; six of its checks exist ONLY here (C15/C16 require trees the fixture runner cannot describe) |
| M12 oracle arm | `bun run script/m14/differential.ts --lang ruby` | rake/rack **100% truth coverage · MISSING 0**, **0% / 0%** unexplained — the sampled draw is clean on both slices |
| label coverage | `bun run script/m14/verify-label-coverage.ts` | **PASS** — `overrides` is compared, not excused |
| doc truth | `bun run script/m14/verify-doc-truth-emissions.ts` | **PASS** — 0 false negatives/positives, 0 undocumented |
| perf | `bun run script/m14/ruby-perf.ts` | cold **35.1–44.7 ms/file** (958 files / 33.6–42.9 s) · warm 28.0–45.2 ms/file · p50 20.5–26.2 ms — measured three times across the session at load 3.6–16.6 on 8 cores, and the spread is the BOX, not the analyzer (see §3) |
| `tsc` | `npx tsc --noEmit -p tsconfig.json` | **0 errors** |

### 2b. The audit instruments, all of them

The gates above answer "does every edge resolve". The lane also ships a set of AUDIT instruments, and
this round ran EVERY one of them, because an instrument that cannot run reads exactly like an instrument
that found nothing. Results are recorded in
`validation/m14/measurements/ruby-audit-sweep-2026-11-29.txt`.

| instrument | question | result |
| --- | --- | --- |
| `ruby-applicable-set` | is this lane's label set the right one for ruby? | `ok: true`, `findings: []`, every label's red proof fires |
| `ruby-emission-census` | does every construct EMIT (D2), by site? | 958/958 parsed, per-type counts identical to the arm (calls 58,087 · contains 12,055 · uses 4,757 …) |
| `ruby-mixin-scope-agreement` | do three independent derivations agree, site by site? | 543 constant-argument sites · 396 published · **0 disagreements**, and the forced-rule control sees a difference |
| `ruby-mixin-impostor-census` | are any of the 396 mixin rows an impostor? | 396/396 located · impostors A/B/C all **0** |
| `ruby-mixin-duplicate-census` | is one site published twice? | duplicate groups 5 · rows **duplicated by one site: 0** · genuine repeats 11 |
| `ruby-setter-leaf-census` | does the `=` shape test drop anything, and is the arm's provenance real? | production **87,245** = direct **87,245** (Δ 0) · dropped **0** · provenance guard FIRES on a deliberately stale arm |
| `ruby-near-miss-census` | would the four refused labels carry anything new? | implements/renders/decorates/part_of: **new-information rows 0** |
| `ruby-grammar-handover-delta` | does grammar hand-over change the graph? | **ZERO DELTA on every type**, with the root stated (the analyzer acquires no parser inside `analyze`) |
| `ruby-grammar-bytes-recheck` | does the cited grammar MATCH the bytes the engine parses with? | **CONFIRMED** — registry, engine path and the repo's file are one sha256 (`93a5022855…`), 158 named of 353 node-type ids |
| `ruby-grammar-inventory` | is the refused construct really absent from the grammar? | implements/decorates/part_of recovered only as `program`/`call`/`identifier` fragments — **not the construct**; the positive control fires |
| `ruby-filter-residual-diff` | does the shared filter eat anything the lane means to publish? | **TOTAL MISSING 0** · files not read 0 of 2, declared |
| `ruby-dump-classify` | what ARE the residual rows (D3), by shape? | control PASS · **population identity holds** (35,114+37,690+1,409+13,032+0 = 87,245) · unclassified rows 0 · calls: method-shaped 18,379 unres / 16,180 amb, keyword-spelled 592/9, constant-shaped 23/100, dynamic-dispatch 67/0, operator 2/8 · `uses` 786 unresolved are ALL `Owner.@ivar` read-only |
| `ruby-index-sizing` | what would a project-wide declaration space decide? | runs against the wave-6 dump; the addressable class is the method-shaped `calls` residual (18,379), which is the store-side lever already escalated |
| `ruby-differential-gap` | every missing/unexplained row WITH its location | gives the per-row list; on the verified slices both directions are empty |

**Two defects the sweep found in the instruments themselves**, both fixed here: `ruby-setter-leaf-census`
derived the repo root as `path.resolve(BB_CORPUS_ROOT, "..")` and wrote its arm into
`/…/bb_tests/validation/…` — a directory belonging to no repository — so it died on ENOENT and read as a
measurement that found nothing; both paths now come from the instrument's own location. That is the
`"a measurement that cannot distinguish what it measured"` class the instrument itself documents, found
by running it instead of trusting it.

Artifact for the whole battery: `validation/m14/measurements/ruby-final-battery-2026-11-29.txt`
(fixtures, mutants, census, differential, doc-truth, label-coverage and `tsc` in one run, with the
commit it was taken at).

## 3. What changed, and why each change is a fact rather than a preference

### Wave 1 (2026-11-28)

| # | statement | before | after |
| --- | --- | --- | --- |
| RUBY-D2 | a member's published identity is `Owner.member` (`qualifiedName`) | 16 `qualifiedName` aliases; every member's column was its bare name | **7,704** aliases; `overrides` can match its own spelling |
| RUBY-D3 | `overrides` target keeps the base it names; a VERIFIED one names it exactly | 0 of 2,595 resolved | **483 resolved**, 218 amb, 1,756 unres, 138 declared causes |
| RUBY-D4 | load directives carry a **file claim** when the file is in the project | 1,261 unresolved `imports` AND `references` | 745 extOK each |
| RUBY-D5 | a file-scope constant is a declaration | 62 sites silent (no symbol, no export) | symbol + `exports` row |
| RUBY-D6 | heritage is published where the resolver reads it (`metadata.superTypes`) | only `metadata.superClass`, which nothing reads | 1,895 classes carry ancestry |
| RUBY-D7 | a spelled receiver attaches `metadata.owner` | constant/`self` receivers threw the type away | owner channel resolves **748** rows (and withdraws 1,172 name-coincidence binds) |
| RUBY-D8 | `Hash.new` / `Set.new` cite the language instead of reading as undeclared | 1,359 unresolved `instantiates` | **1,278 extOK**, 81 unresolved |
| RUBY-D9 | the cause rulings name the population this lane measures | 105 rulings on `989/989`, clause 3 red every run | re-fingerprinted `958/958` |
| RUBY-D10 | the oracle and the analyzer use ONE rule | oracle derived `__method__` as a call; `overrides` declared truthless | MISSING 5 → **0**, `overrides` adjudicated |

### Wave 2 (2026-11-29)

| # | statement | before | after |
| --- | --- | --- | --- |
| RUBY-D11 | an instance variable is a MEMBER, declared at its first assignment | `uses` **14 resolved of 4,760** — every row a read of a member nothing declared | `uses` **3,889 resolved**, 786 unresolved; `contains` +1,766 ivar members |
| RUBY-D12 | a scoped type publishes the PATH, and a bare base resolves through the LEXICAL SCOPE | `extends` 558 ambiguous (one leaf, many namespaces); a bare base named only its leaf | class/module `qualifiedName = <scope chain>::<name>`; **lexical retarget** of `extends`/`instantiates`/`mixes_in` on in-file proof → `extends` **1,324 resolved**, amb 386 |
| RUBY-D13 | `require` consults the LOAD-PATH ROOTS a ruby project sets | `require 'spec_helper'` (240 rows, the largest single unresolved target) had no claim although `spec/spec_helper.rb` was in the repo | candidates `lib`, `spec`, `test`, `app`, `ext` + root → `imports`/`references` extOK **745 → 1,114**, unresolved 516 → **147** |
| RUBY-D14 | the standard library is CITED, the gems never are | stdlib require paths (`fileutils`, `time`, `json`, `uri`, …) filed as undeclared; `class E < StandardError` unresolved | `RUBY_STDLIB_REQUIRES` closed list + the Core/stdlib class lists now cite `extends`, `mixes_in` and `imports` (29 + 21 extOK) |
| RUBY-D15 | the oracle mirrors all of the above, one rule on both sides | oracle had no ivar membership, no written-path base, no lexical retarget, no `operator_assignment` member | MISSING 0 on both sampled repositories, unexplained **84/104 → 16/9** at its worst intermediate state, **0.7% / 0.3%** finally |

### Wave 3 (2026-11-29)

| # | statement | before | after |
| --- | --- | --- | --- |
| RUBY-D16 | a member call on an interpreter class, and an override whose BASE is one, cites the language (closed lists, `strict-absent`; mutually exclusive with a declared cause) | `calls` 0 verified, `overrides` 0 verified | `calls` **900 extOK**, `overrides` **425 extOK** |
| RUBY-D17 | an override whose base is written WITH a scope states its cause (`baseBeyondRunScope` = the target's owner) | 1,271 unresolved rows carried NO cause at all (the guard required an unqualified base) | `overrides` causeOK **138 → 1,409**, unresolved **1,756 → 60** |
| RUBY-D18 | a receiverless call whose name the FILE declares under the enclosing class attaches `owner` (`ownerEvidence: lexical-self`) | 3,196 `bareCall` rows with nothing else; 1,199 provable | **1,189 proved** (941 resolve, 248 decline on a duplicated class name) |
| RUBY-D19 | an ivar inside `def <other-object>.name` is THAT object's, not the enclosing class's | 3 wrong edges, and the differential's only MISSING row | 3 edges removed; MISSING **1 → 0**; receiver-position reads kept (RB-K) |

### Wave 4 (2026-11-29)

| # | statement | before | after |
| --- | --- | --- | --- |
| RUBY-D20 | a receiverless call in TEST code whose name is in a test gem's own vocabulary carries `packageScope = {package, name}` — gated on the vocabulary list, the file's test path, and the PROJECT's manifest (Gemfile or a gemspec's DEVELOPMENT dependency); a gem module as receiver is the same claim with `position: "receiver"` | `calls` 26,869 unresolved, dominated by `assert_equal`/`it`/`must_equal`/`describe`/`let` | `calls` unresolved **18,706**, **8,889 verified**, **112 unverifiable**, **0 refuted** |

**The reader was widened on BOTH sides in one commit, and the measurement is why**: with the Gemfile
alone the claim fired on 6 rows over the whole population (a library corpus declares its framework in the
gemspec); once the analyzer read the gemspec, 8,095 rows came back UNVERIFIABLE because the gate's own
manifest reader did not read that file either.

### Wave 5 (2026-11-29)

| # | statement | before | after |
| --- | --- | --- | --- |
| RUBY-D21 | a call on a VARIABLE whose type the file assigns exactly once (`r = Report.new`) carries `owner` with `ownerEvidence: "local-assignment"` — refused when reassigned, shadowed by a block parameter, or never assigned; a refused row keeps `receiverVar` | `calls` 18,706 unresolved; 2,196 rows take such a receiver with no identity at all | 2,196 proved, **700 resolve** through the owner channel, 1,891 decline on a duplicated class name. Arm `resolved` 13,846 → **13,750** — DISCLOSED: the owner-channel withdrawal RUBY-D7 priced, taken because the previous binding was a name coincidence |

### Wave 6 (2026-11-29) — the last walls that had evidence behind them

| # | statement | before | after |
| --- | --- | --- | --- |
| RUBY-D22 | a call on an ivar whose type its own CLASS assigns exactly once carries `owner` (`ownerEvidence: "member-assignment"`), refused on a second assignment and on a read-only ivar; the SCOPE is the class | `calls` 18,984 unresolved | 601 proved, arm `calls` resolved 13,750 → **13,726** (disclosed) |
| RUBY-D23 | the require candidates include every ANCESTOR directory of the requiring file, and the written spelling is tried before the `.rb`-appended one | `imports`/`references` 147 unresolved, `test_helper` 10 of them | **119 unresolved**, **25 more verified** |
| RUBY-D25 | a bare `new` is `self.new`: in a singleton method or class body it publishes `instantiates <enclosing>` (and no `calls` row); in an instance method it stays an honest `calls:new` | verify run on rack (5 unexplained calls + 1 unexplained instantiates, same family) | 4 rows moved from `calls` to `instantiates`, all resolved |
| RUBY-D26 | five truth-side drifts found by the whole-corpus verify: the retarget's full path, `new`'s four spellings, a default-parameter value, a local-left factory's arguments, `@x.new` | `ruby-oracle-verify.ts` on rack: nine disagreements → **AGREED in both directions** on all ten labels | differential slices **0%** unexplained |
| RUBY-D24 | the stdlib require list learns the DEFAULT GEMS it was missing (`open3`, `ipaddr`, `abbrev`, `fiddle`, `io/nonblock`, `pstore`, `drb`, `rinda`); a BUNDLED gem (`webrick`) stays uncited | 6 rows uncited | 6 verified, decoy silent |

### Wave 6 close (2026-11-29) — the vocabulary was shared and the list said otherwise

| # | statement | before | after |
| --- | --- | --- | --- |
| RUBY-D28 | `describe`/`it`/`let`/`before` are defined by `minitest/spec` as well as RSpec, and `assert_*`/`refute_*` by `Test::Unit::Assertions` as well as `Minitest::Assertions` — the claim names the framework the manifest ACTUALLY declares | `calls` 19,063 unresolved, dominated by `it` 3,242 · `describe` 1,412 · `let` 946 · `assert_equal` 821 in projects declaring minitest or test-unit and NOT rspec | `calls` unresolved **12,070**, verified **15,882** (+6,993) |

### The trade, stated rather than hidden (unchanged from wave 1)

`calls` resolved **15,171 → 14,094** and unresolved **24,544 → 27,521**. The cause is RUBY-D7 and it is
the store's own rule: `claimOwnerCarryingTargets` **withdraws** every owner-carrying row and
re-resolves it through the receiver, so 5,181 owner-carrying calls became `resolved 748 · declined
4,433` and **1,172 name-model bindings were withdrawn** to be replaced by 748 owner-channel
resolutions. Those 1,172 were bare-name binds of a method leaf for a call on a type the PROJECT does
not declare (`Minitest::Spec#setup`, `File.expand_path`) — the `arbitraryTwin` class this programme
prices at ~75% wrong. Determinate rows moved the other way: `resolved + extOK` **30,319 → 39,036**.

### Perf note

The wave-1 run measured cold 75.2 ms/file / warm 62.9 ms/file; the wave-2 run measures **36.9 / 23.8**
on the same 958 files. The analyzer got FASTER rather than slower (the ivar pre-scan is a `some()` over
the file's own symbol list), but the two numbers were taken under different machine load — the honest
statement is "order 20-75 ms/file on this box", and both runs are on the record.

## 4. The residual, priced

| class | rows | why it is not a lane emission |
| --- | --- | --- |
| `calls` | 12,070 | the receiver names no type: a call CHAIN (`expect(x).to be(1)`, `Foo.bar.baz`), an instance variable or variable whose assignment the file does not prove, or a bare name whose only declaration is in another file. The test-DSL vocabulary is claimed (RUBY-D20) and the single-assignment variable receivers are proved (RUBY-D21); what remains needs either the receiver's TYPE — which the source never writes — or a gem/framework MEMBER INDEX, which is the store-side instrument and therefore a STORE decision. |
| `overrides` | 60 | the last rows are the leaf-collapse self-collision reopen (`class Rake::TestCase < Test::Unit::TestCase`), where "beyond this run's reach" would be the WRONG statement — the run does reach that spelling; it is the class itself. 1,409 rows now declare their cause and 425 carry the language citation. |
| `uses` | 786 | read-only instance variables (a framework DSL sets them): the USE is a fact, the DECLARATION is not — publishing a symbol at a read site would put a declaration where the source has none. |
| `extends` | 156 + 386 amb | a base outside the corpus, and a leaf shared by several namespaces that the file does not declare itself (the `amb` class is the corpus's own key-space property). |
| `imports` / `references` | 119 each | a GEM path (`grpc`, `google/protobuf`, `rails/generators`, `rubocop`, `redis`, `async`, `webrick` — a bundled gem, deliberately uncited), a generated `_pb` file the admission list does not hold, or one of the 191 tracked-but-absent files. |
| `ambiguous` | 17,340 | 1,149 `.rb` over 14 repositories: `initialize`/`call`/`handle` are declared in dozens of classes each. |

## 5. Reproducing this page

```bash
export BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories
npx tsx script/m14/incoming-gate.ts ruby rb 0            # §1 — the arm (add --dump for per-row detail)
npx tsx script/m14/run-fixtures.ts --lang ruby           # §2 — the fixtures
npx tsx script/m14/mutate-analyzer.ts --lang ruby        # §2 — the mutants
npx tsx validation/m14/fixtures/ruby/claim-census.mts    # §2 — the claims, re-derived from tree and disk
npx tsx script/m14/differential.ts --lang ruby           # §2 — the oracle, on 60-file slices per repo
npx tsx script/m14/ruby-oracle-verify.ts                 # §2 — the oracle, on EVERY file of one repo, both directions
npx tsx script/m14/verify-doc-truth-emissions.ts         # §2 — the doc's table against the analyzer
npx tsx script/m14/verify-label-coverage.ts --lang ruby  # §2 — every label compared or declared
npx tsx script/m14/ruby-perf.ts                          # §2 — perf over the admitted population
npx tsc --noEmit -p tsconfig.json                        # §2 — types
```

**Reading the arm.** The four resolution classes plus the gate's THIRD external outcome close over the
edge total exactly: `resolved + amb(decl) + unresolved + extOK + causeOK + ext-unverifiable = TOTAL`,
with `collRes ⊆ resolved` and `amb(kind) ⊆ amb(decl)` reported beside and never added. An
`ext-unverifiable` row is a claim the run could not answer — it is neither a pass nor a fail, and this
page never folds it into the verified column.

**What a reader should distrust first.** The `calls` number: three separate waves (RUBY-D18, D21, D22)
moved rows from the store's name rank onto the owner channel, and each disclosed a fall in `resolved`.
If a future change moves `resolved` without saying which mechanism did it, treat that as a finding.
