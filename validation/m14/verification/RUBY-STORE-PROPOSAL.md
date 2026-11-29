# RUBY-STORE-PROPOSAL — what the lane cannot fix from inside a file, priced

**To:** Lead (store/ontology owner) · **From:** the ruby lane, deep round 2026-11-29 ·
**Status:** proposal + decision request. Nothing here is implemented on the analyzer side, and nothing
here is a claim that the lane is incomplete because of it: every row below is MEASURED, and each is
priced with the instrument that measured it.

## 1. Where the lane stands, so the ask is read against numbers

Arm A (`incoming-gate.ts ruby rb 0`), 958 admitted `.rb` over 14 repositories, at the tag
`ruby-deep-pass-2026-11-29` … `6f7d5a98a` + this round's two shared-vocabulary fixes:

| class | rows | what it needs |
| --- | --- | --- |
| resolved | 35,114 | — |
| ambiguous (declared) | 17,281 | the corpus's own key-space property (`initialize`, `call`, `handle` declared in dozens of classes) |
| **unresolved** | **13,416** | §2, §3 below |
| verified external (`extOK`) | 19,913 | — |
| declared cause (`causeOK`) | 1,409 | — |
| claim the run could not answer | 112 | a `packageScope` package no manifest in that repository names |
| **TOTAL** | **87,245** | closure `35,114 + 17,281 + 13,416 + 19,913 + 1,409 + 112` |

Determinate rows (`resolved + extOK + causeOK`) are **56,436 of 87,245 (64.7%)**; at the start of this
session they were 30,319 (35.5%).

## 2. THE ASK — a member index in the store (the biggest single lever)

**What the lane cannot do, and why it is not a refusal to work.** A per-file analyzer sees one file. It
cannot see `Minitest::Assertions`, `ActionController::Base` or `RSpec::Matchers` — the members live in a
gem, and no admission of `.rb` files puts them in any key space. So:

- `assert_equal`, `execute`, `lambda`, `map`, `split`, `any?` … are called on `self` inside a class
  whose ancestor chain leaves the corpus. The row is TRUE and unfixable from the file.
- 18,379 of the residual `calls` are **method-shaped** unresolved (`ruby-dump-classify.ts`), i.e. a
  member name with no local declaration anywhere in the admitted population.

**What the store would need to hold:** for each gem the project declares, the pair set
`(owner, member)` — `owner` being a class/module name the gem defines and `member` a method it defines —
plus the gem NAME. `script/m14/ruby-index-sizing.ts` sizes the population from the gate's own dump and a
text-level declaration scan: **16,891 local-vs-index candidates**, split in the instrument's own output
by outcome class.

**What the lane would emit, and what it would refuse.** With that index keyed by
`(package, owner, member)`, the lane can emit `packageScope = {package, owner}` on a call of shape
`Const.member` where `Const` is a class the DECLARED gem defines, and `ownerMemberAbsent` stays
refusable. **It would refuse a NAME-ONLY index bind** — the `arbitraryTwin` class this programme prices
at ~75% wrong, and the reason the analyzer's project index already refuses to bind `calls`
(`ruby-index-consume.ts` assertion 7: "calls untouched by the index"). The index must be reached by the
RECEIVER the source writes, and the receiver's package must be proven by the file's own `require` or by
the project's manifest.

**The falsifier that must exist before this is believed:** a fixture where a project declares gem G, the
index says `G::Widget#render`, and the file calls `Widget.render` — resolves; plus the same file with a
project-defined `Widget#render` in another file — the project member must still win. If the index cannot
satisfy both, it is a laundering surface and the lane will refuse it (as it refused the leaf-keyed
citation that measured 430 `extFAIL`, RUBY-D3/D16).

## 3. THE SECOND ASK — a macro/DSL expansion pass

**The shape.** `has_many :items`, `validate :x`, `scope :recent`, `attr_accessor :foo`, RSpec
`before(:each)` / `let(:x)` — a declaration made by CALLING a framework method with a symbol. The
analyzer publishes `calls`/`uses` rows for the call, and `attr_*` gets a member symbol; everything else
is a vocabulary wall (the `RUBY_BUILTINS`/`RUBY_TEST_DSL` lists are the lane's answer where the name is
in a CLOSED list, and RUBY-D20 is the mechanism: 15,882 `calls` rows now carry a verified
`packageScope`).

**What a pass would add:** for a known macro, the members it DECLARES (`has_many :items` → `items`,
`items=`, `items_ids`), so a later `self.items` resolves. Measured population: the Rails-macro call sites
are already counted by the emission census; the members they would declare are not in any key space
today.

**Refusal statement, so the pass cannot become a heuristic.** A macro is expanded only when the project
declares the gem that defines it (the same manifest gate RUBY-D20 uses) AND the macro name is in a closed
list with a stated membership rule. `script/m14/ruby-near-miss-census.ts` already shows the four REFUSED
labels (`implements`, `decorates`, `renders`, `part_of`) carry ZERO new information over the edges
archived today — the same test must be run on any macro-expansion proposal before it is admitted.

## 4. THE THIRD ASK — nothing, and that is the finding

Three classes the lane deliberately does NOT escalate, because a lane fix would be an invention:

| class | rows | why the lane leaves it |
| --- | --- | --- |
| `uses` — read-only instance variables | 786 | the USE is a fact, the DECLARATION is not: publishing a `property` symbol at a read site would put a declaration where the source has none. (A framework DSL or a parent class sets it.) |
| `overrides` — leaf-collapse reopen | 60 | `class Rake::TestCase < Test::Unit::TestCase` collapses to its own leaf; "beyond this run's reach" would be the WRONG statement there, so silence is correct |
| `imports`/`references` — gem and generated paths | 119 each | a gem path (`grpc`, `webpack`, `webrick` — a BUNDLED gem) and a generated `_pb` file the admission list does not hold. A citation may not excuse a gem (RUBY-D14's boundary), and a generated file is absent by admission policy |

## 5. What the lane did NOT ask for, and will not

- **No name-only binding for `calls`.** It is the one shape that measures well and resolves wrongly.
- **No widening of `packageScope` to a gem the manifest does not name.** The arbiter returns
  UNVERIFIABLE for those (112 rows today); a claim that cannot be answered is noise, not progress.
- **No claim at a READ site.** RUBY-D11's rule: the declaration site is the assignment.

## 6. The decision requested

1. Does the store want a **gem member index** keyed `(package, owner, member)`, populated from the
   declared gems' own sources or a curated extraction? If yes, the lane will implement the emission side
   (receiver-keyed, manifest-gated) against it, with the two-sided fixture in §2 as the acceptance test.
2. Does the store want a **macro/DSL expansion pass**, and if so which macro lists are admitted (each a
   closed list with a membership rule, each passing the near-miss test)?
3. If the answer to both is "not now": this page is the record that the ruby residual is a VOCABULARY
   wall, priced, and not a lane defect — and the lane's clause-1 failure is that wall, stated rather
   than hidden.

*Artifacts for every number above: `validation/m14/measurements/ruby-arm-2026-11-29-wave6-final.log`,
`ruby-dump-classify` output in `ruby-audit-sweep-2026-11-29.txt`, `ruby-grammar-inventory.json`, and
`validation/m14/verification/RUBY-STATE.md` §1–§5.*
