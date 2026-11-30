# powershell lane — the state of the analyzer, and how to re-derive it

This is the **orientation page** for the powershell analyzer lane: what it is, where every
instrument lives and how to run it, what the per-type rulings are and where each is written down,
what the grammar situation actually is, and what is still open with its numbers.

It is deliberately **not** a changelog. The dated records — PS-B1 … PS-B32, each one a defect
found, measured and pinned — live in the canonical page, [`../powershell.md`](../powershell.md),
and they are append-only. Come here to find out where you are; go there for how the lane got here.

Sibling note: [`README.md`](README.md) explains why these journals exist separately from the
canonical pages.

---

## 1. What this lane is

| | |
| --- | --- |
| Analyzer | `src/ast/real-powershell-analyzer.ts` (~5,900 lines) |
| Extensions | `.ps1` / `.psm1` / `.psd1` |
| Wired via | `engine.ts` `getAnalyzer` → `RealPowershellAnalyzer` |
| Grammar | `wasm/tree-sitter-powershell.wasm`, **local rebuild of vendored 0.26.4 source** — see §5, which is the section you must read before trusting anything else here |
| Canonical page | [`../powershell.md`](../powershell.md) (the page `verify-analyzer-docs.ts` measures) |
| Completeness spec | [`script/m14/spec/powershell-completeness.json`](../../../script/m14/spec/powershell-completeness.json) |
| Fixtures | `validation/m14/fixtures/powershell/` — 35 `.ps1`/`.psm1` + 35 expectation files |
| Mutants | [`script/m60/powershell-mutants.ts`](../../../script/m60/powershell-mutants.ts) — 97 |
| Measurements | seven files, each cited by its own name in §8 — a glob is not a citation: it resolves to nothing a reader can open |

**Population, at every number in this page:** the whole admitted set, **1,181 files over 30
repositories**, discovered the way the arbiter discovers it — a `git` checkout under
`$BB_CORPUS_ROOT`, `git ls-files`, the lane's three extensions, a 1 MB cap. Per repo: `powershell`
553, `PSScriptAnalyzer` 271, `ansible` 196, `fsharp` 47, `Grace` 56, `terragrunt` 7, `kubernetes`
6, `boundary`/`gh-cli`/`packer` 4 each, `zig` 3, and 19 repos at 1–2 files each.

```bash
export BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories
```

**205 of the 1,181 files carry parse errors, and that is not a lane defect** — the corpus includes
the PowerShell repo's own `test/` tree, which is the parser's torture suite and embeds invalid
syntax deliberately. Those files are audited and counted, never hidden, and are excluded from
strict acceptance.

---

## 2. The instruments, and what each one answers

Run these in this order when you take the lane over. The first two are the gates that must be
green; the rest are the measurements the page and the spec quote.

```bash
# GATES — green is the minimum bar, and both are cheap
npx tsx script/m14/run-fixtures.ts --lang powershell
BB_MUTANT_ONLY="powershell/" npx tsx script/m14/mutate-analyzer.ts

# THE ARBITER — the incoming side, whole population (slow: minutes; background it)
npx tsx script/m14/incoming-gate.ts powershell ps1,psm1,psd1 0 --dump

# THE INVENTORY — sections A–H, of which E fails today and why (§5, §6)
npx tsx script/m14/completeness-inventory.ts --lang powershell
npx tsx script/m14/verify-analyzer-docs.ts --lang powershell

# THE PER-TYPE CENSUS — edges, distinct files, resolution rates, confidences
npx tsx validation/m14/fixtures/powershell/census.ts --out /tmp/ps-census.json

# THE OUTGOING PROBES — 11 adversarial (pass 2) + 7 (pass 3), each carrying its argument
npx tsx validation/m14/fixtures/powershell/adversarial-probes.ts
npx tsx validation/m14/fixtures/powershell/pass3-probes.ts --only P15

# THE CLAIM AUDIT — what the arbiter says about every externality claim, both arms
npx tsx script/m14/powershell-withheld-claim-census.ts --out /tmp/ps-claims.json

# THE AMBIGUITY SPLIT — the four buckets behind "irreducible"
npx tsx validation/m14/fixtures/powershell/incoming-split.mts --all

# GRAMMAR — patch liveness against the SHIPPED bytes, and the pin registry
npx tsx script/m60/powershell-patch-liveness.ts
bun script/m14/verify-grammar-pins.ts          # NB: bun, not tsx — it reads Bun.main
```

Two habits this lane learned the hard way and every instrument above inherits:

- **`parseFile`, never `analyze()`.** `analyze()` is the per-file unit: it skips the worker pool,
  the size gates, the 1 MB structural fallback and the enhancements. A count taken there is a count
  of a path production never takes.
- **A sample is never a population.** The differential's 60-file draw ROTATES between runs, so
  cross-run deltas from it are invalid; and two of this lane's own probes once reported false
  results because they modelled the rule they were auditing instead of importing it. Where this
  page quotes a number, the population is the whole 1,181.

---

## 3. The per-type rulings, all in one place

The applicable set is **fourteen**, and the coverage gate reads **11 implemented / 11 applicable /
3 excluded**. The three not emitted are excluded **by ruling with a population behind them**, not
by omission.

| type | state | what to know |
| --- | --- | --- |
| `calls` | EMITTED | Cmdlet / function by name, `$obj.Method()`, `[Type]::Static()`, and a script through an invocation operator. **PS-B22**: a static target is `Counter.Add`, never `Counter::Add` (the store keys a method by name + qualified name). **PSD10-FINAL**: the command reading is the CHANNEL for a bare name — see §4 |
| `uses` | EMITTED — the largest type | Any name READ: type specs, variable reads, hashtable keys, cmdlet parameters, attributes, `New-Object` from a variable. **PS-B24**: a numeric index is not a dependency. **PS-B28**: an interface signature is not a read (see below) |
| `contains` | EMITTED | Lexical nesting. Structurally strong, semantically thin: **PS31** declined a scope model because it needs synthetic scope symbols — see §6 |
| `imports` | EMITTED | `Import-Module`/`ipmo`, `using namespace`, `#requires`. Also on the `ImportInfo[]` channel |
| `references` | EMITTED | The sibling channel for the same dependency (`import_sibling`, `requires_version`). A composition is a `uses`, not a `references` — the old claim was measured false |
| `exports` | EMITTED | `Export-ModuleMember -Function/-Variable/-Alias/-Cmdlet`. **PS30**: `via` is the FLAG, not the command name |
| `extends` | EMITTED | FIRST name of a class header's `: Base, IFoo`. Position is all the grammar carries — PowerShell resolves class-vs-interface at run time |
| `implements` | EMITTED | Every name AFTER the first in the same header |
| `overrides` | EMITTED — the lane's ONE `inferred` type | Same-name subclass member vs the RESOLVED base's declared members, neither `hidden` nor `static`. **PS28**: members accumulate across redeclaration and the compare is case-insensitive. **PS34**: the chain walk is now tested at depth — see §6 |
| `instantiates` | EMITTED | `[Type]::new(...)` and `New-Object` in three spellings. Accelerators suppressed; a type name in a VARIABLE is a `uses` (PS29) |
| `part_of` | EMITTED | The dot-source operator only: `. ./lib.ps1` runs in the CALLER's scope, so the file joins the calling unit. `& ./run.ps1` is a `calls` (PSD12) |
| `decorates` | **RULED, 0** | An attribute is engine metadata, not an applied callable. Measured: 6,421 attribute sites / 2,825 arguments / **0** that apply a declared callable |
| `renders` | **RULED, 0** | No component model. `ConvertTo-Html` is a serializer; `[Windows.Markup.XamlReader]::Parse` builds UI from XAML *text*. 0 sites over 1,181 files |
| `mixes_in` | **RULED, 0** | No trait/role construct. The 144 member-attachment sites (`Add-Member`/`Update-TypeData`) have **121** `-Value` arguments of which **0** name a declaration |

**The one construct the corpus never exercises.** A PowerShell 5.0 `interface` has **no grammar
node** — it parses as a plain `command` named `interface`, which is why `implements`/`extends` off
it are keyed on STRUCTURE (keyword + positional arg + script block) rather than on a node type.
**Measured: 0 interface declarations in the whole admitted population**, so nothing the lane runs
gates that path:

```bash
grep -rlE '^[[:space:]]*interface[[:space:]]' --include='*.ps1' --include='*.psm1' \
  /home/ishaq2321/bb_tests/repositories | wc -l    # → 0
```

Its members are still not published, and that stays a **named gap**: a bodiless `[int] Area([int]
$scale)` is a SIGNATURE, and calling it a `method` would assert a code body the interface does not
have. **PS-B28** removed the worse half — the analyzer used to publish `contains IShape -> scale`
and `uses IShape -> IShape.scale`, a local binding and its read inside a declaration with no body —
and `interface-signature-psb28` forbids all three rows so a revert fails loudly.

---

## 4. The incoming side: what resolves, what does not, and why each is priced

At HEAD, whole population (`incoming-gate.ts powershell ps1,psm1,psd1 0 --dump`):

```
VERDICT: FAIL — 15,672 ambiguous + 16,077 unresolved of 193,577 edges, resolved 104,617
                 extOK 57,051 · ext? 160 · extFAIL 0 · bindFAIL 0 · causeFAIL 0
```

**`extFAIL`, `bindFAIL` and `causeFAIL` are all zero.** Clause 1 still fails, and the honest split
is:

- **15,672 ambiguous (by DECLARATION)** — a bare name denoting N declarations in the project.
  **PSD9** ruled this irreducible with the four-bucket split (`multiFile`, `oneFileDiffOwner`,
  `oneFileSameOwnerDiffKind`, `oneFileSameOwnerSameKind`) and the reason each cannot move: PowerShell
  binds a bare name at RUN time, and no field an edge carries names which file is meant.
  The kind-count beside it reads far lower — **that is the metric bug the arbiter's header documents**,
  where three same-kind declarations read as zero ambiguous. Never quote the kind count.
- **16,077 unresolved** — the target names nothing in the project. This is where a cmdlet, a .NET
  type and a genuinely broken edge all look alike, which is exactly why the claim columns exist.
- **160 `ext?`** — a claim no check can reach. **RE-MEASURED AT HEAD, by claim kind, with the
  arbiter's own `classifyEdge` over the whole population:** **83 `ownerMemberAbsent`** (static-call
  literals whose resolution is not documented), **39 `moduleNamespace`** (demoted because the module
  is project layout) and **38 `owner`** (paths and expressions, the arbiter's documented "exists
  nowhere" case) — 83 + 39 + 38 = **160**, which closes exactly.

  **This breakdown was previously stated as 83 / 54 / 13, and that was WRONG: those three numbers
  sum to 150, not 160.** They came from earlier dated records whose own totals had moved; the
  arithmetic was never checked against the gate's 160. The superseded split is kept here rather
  than deleted, because a breakdown that does not add up is worth seeing beside the one that does.
  **THE INSTRUMENT, now tracked rather than described:**
  `npx tsx validation/m14/fixtures/powershell/ext-question-census.ts` — the arbiter's own
  `classifyEdge`/`externalClaimOf` over every admitted file in its own project's key space. Its
  total is checkable against the gate's column, and it prints **160**.
  A breakdown that cannot be reconciled with the gate's total is not a priced cause.
- **0 refuted.** Refutations are counted against the lane, so zero is a real result, not an empty cell.

### The externality channel, and the widening that was refused twice

The lane publishes `noDeclarationInFile` (a fact about the emitting FILE) and, separately, an
externality READING under `externalTarget`/`externalVia`, mirrored to the arbiter-readable
`isExternalTarget` where `arbiterCanCheckOwner` says the target's own spelling settles the question.

**PSD10** refused a blanket widening on a 60-file sample. **PSD10-FINAL** re-measured it at the full
population with both arms through the arbiter's own `classifyEdge`, and the refusal survived — for a
much better reason than the original argument: **224 of the 245 "verified" candidates were range
literals**, i.e. the clean-looking number was two publishing defects (PS-B29, PS-B30) announcing
themselves. After those two fixes the class reads 101 candidates → 21 verified / **6 refuted** / 74
unverifiable. **The ruling is a narrowing, with a run falsifier**: re-run
`powershell-withheld-claim-census.ts`; if the class ever exceeds ~200 rows at a refutation rate
under 1%, reconsider.

**The lesson is reusable and it is the most important thing in this page:** *a project that declares
nothing of a spelling is not evidence the spelling is external — it is evidence the spelling is not
a name.* Any widening whose justification is "it verified" has to be split by target SHAPE first.

---

## 5. Grammar: the provenance situation (READ THIS BEFORE TRUSTING ANY TYPE COUNT)

**What ships, measured:**

```bash
sha256sum wasm/tree-sitter-powershell.wasm
# df867849137e4e87d326a52dc88d502d366efddd19fff4dce6c83522eccbdfc6   1,168,838 B
```

That is a **local rebuild from vendored `grammars/tree-sitter-powershell/` (upstream 0.26.4)**, kind
`local-rebuild-from-vendored-source`, ABI 15. It is **not byte-identical to any npm tarball**; the
old page said it was byte-for-byte `tree-sitter-powershell@0.25.10`, which was true of the artifact
the lane STARTED with and false of the one it ships. The artifact is authority for **what runs**;
`validation/m14/grammar-pins.json` is authority for **how it was produced**.

**The source tree is AHEAD of the binary — PS-B32, and it is unresolved by decision.**

| | count | where |
| --- | --- | --- |
| labelled patch sites in `grammar.js` | **14** (G1, G5a, G5b, G5c, G6, G7, G8, G9, G10, **G12, G13, G14, G15**) | `grep -oE '^\s*// (G[0-9]+[a-c]?) \(M60 #[0-9]+\)' grammars/tree-sitter-powershell/grammar.js` |
| patches recorded in the pin registry | **8** (G5a/b, G5c, G1, G6, G7, G8, G9, G10) | `grammar-pins.json` → `decisions.powershell.provenance.patches` |

Probed against the **shipped bytes** through production `getParser("powershell")`, counting ERROR /
MISSING nodes:

| patch | reproduction | shipped wasm |
| --- | --- | --- |
| G12 (`/` in `path_command_name`) | `& '/usr/bin/pwsh' -v` | **clean → present** |
| G13 (case-insensitive numeric multiplier) | `$a = 1KB` / `10GB` | **clean → present** |
| G14 (`using` + attribute + `param`) | `using namespace System.IO` + `[CmdletBinding()]` + `param([string]$p)` | **1 ERROR → ABSENT** |
| G15 (digit in a parameter name) | `Get-Thing -A1 $x`, `-R2R`, `-Base64` | **ERROR / MISSING → ABSENT** |

So G12 and G13 are in the artifact and missing from the RECORD; G14 and G15 are in the SOURCE and
missing from the ARTIFACT.

**And the pin gate already refuses this lane, on a third defect.**
`bun script/m14/verify-grammar-pins.ts` reports **82 drifts across the fleet, 7 of them
powershell** — the vendored-tree digest mismatch plus six "vendored file removed" rows for
`src/grammar.json`, `src/node-types.json`, `src/parser.c`, `src/tree_sitter/{alloc,array,parser}.h`.
`git ls-files grammars/tree-sitter-powershell/src/` returns **`scanner.c` alone**: the generated
parser sources whose hashes the registry records were never committed, so the lane cannot be
re-verified from the tree.

**Decision (lead, 2026-11-29), recorded so this is not re-litigated as a gap:** do **not** rebuild
the wasm this round and **do not** edit the pin registry. A rebuild is a fleet-wide artifact change
(every lane's grammar baseline moves), the base tarball is absent offline so the rebuild cannot be
validated against upstream here, and the lane is green on its own gates. Re-opening a pin without
the ability to verify it trades a documented gap for an undocumented risk.

**Consequence for readers:** `namedIds: 154` / `ids: 429` / `14 fields` describe the **shipped
wasm** and remain correct. Every "154 types" count on the canonical page is that number. The
`grammar.js` beside them describes a slightly newer tree — do not count patches from it and call
that the artifact.

**Also real and unfixed on this grammar:** `clean { }` is not a `block_name` (the inventory is
`begin`/`process`/`end`/`dynamicparam` in 12 spellings), so a `clean` block leaves an ERROR that
consumes the NEXT declaration — 46 ERROR nodes across 3 corpus files. **PS33**, reported, upstream
of the analyzer.

---

## 6. Open items, with their numbers

Nothing here is "we should look at this". Each row is a measured count and the instrument that
would falsify or close it.

| # | item | number at HEAD | falsifier / closing instrument |
| --- | --- | --- | --- |
| 1 | **Grammar artifact drift (PS-B32)** | 14 source patch labels vs 8 recorded; G14/G15 absent from the bytes; 7 of the fleet's 82 pin drifts | `powershell-patch-liveness.ts` + `verify-grammar-pins.ts`; closes when the generated parser sources are committed and the registry re-derived, or the artifact is rebuilt from the tree that carries G12–G15 (a fleet change — lead's call) |
| 2 | **`clean` blocks unsupported (PS33)** | 31 `clean {` in 3 corpus files, 46 ERROR nodes | needs a `block_name` patch; same rebuild boundary as #1 |
| 3 | **Interface members not published** | 0 interfaces in the corpus — corpus-unexercised, not a measured gap | `interface-signature-psb28` is the only thing that can fail; closes when a decision publishes members as signatures |
| 4 | **`contains` semantic half (PS31)** | 950 of 35,474 declaration sites sit in separately-scoped constructs **(carried from the 1,108-file population — NOT re-derived at 1,181; the instrument is `pass3-probes.ts --only P12`)** | re-run P12 at 1,181; closes when a scope model exists or the ratio is re-pinned |
| 5 | **Ambiguity (PSD9)** | 15,672 by declaration, of which only the 123 kind-distinct rows are even hypothetically repairable, and repairing them means changing SYMBOL identity to move a resolution metric | `incoming-split.mts --all`; closes when a field an edge can carry names the file PowerShell will bind |
| 6 | **`ext?` residue** | 160 = 83 `ownerMemberAbsent` + 54 `owner` + 13 `moduleNamespace` | `incoming-gate.ts … --dump` + `BB_DUMP_LABEL`; each class is named in PSD13/PSD14 and closes per class |
| 7 | **Section E (differential floor)** | `missing 130, unexplained 45, heuristic 6` — the baseline ROW EXISTS at `differential-baseline.json:1694`; the section fails because those counts are not pinned to a `floorResidual` ruling | `completeness-inventory.ts --lang powershell`; closes with a documented floor ruling after every disagreement is adjudicated, which is a lane-sized campaign |
| 8 | **`overrides` transitive branch** | 12 edges, all from one file; the hop-2+ branch now has fixture coverage (`overrides-depth-psb34`) but the CORPUS still carries **0** classes at depth ≥3 | `pass3-probes.ts --only P15`; the fixture is the pin, the corpus number is the honest limit |
| 9 | ~~**3 of 10 types have no oracle**~~ **WITHDRAWN — FALSE** | ~~`extends` (47) and `implements` (3) are audited IN NAME ONLY — `derivePowershellEdges` pushes seven labels and zero of those two; 606 edges compared against nothing~~ **Struck 2026-11-29. Executed at HEAD: the oracle pushes ELEVEN labels (`script/m14/differential.ts:28759-30429`) including `extends` (`:30066`) and `implements` (`:30067`); a two-class source returns `extends Dog -> Animal` and `implements Dog -> IRunnable`. The gate prints NO powershell row in CHECK 1 (0 un-audited, not 1), and `imports` is derived too.** The filing was wrong because it searched the source for a literal `push("extends"` spelling and inferred absence. Nothing needed adding; nothing was taken | **The real shared item is #12** — see below |
| 13 | **The per-type census table quoted columns from the 1,108-file population** | the canonical page's table now carries a per-column population notice **in the table** — see "The census table's population" below | `census.ts --out …` re-derives it at 1,181 |
| 12 | **`rel-type-coverage-gate.ts` CHECK 1 cannot see an audited label with no derivation** | `readAuditedSets()` returns **12** labels for powershell; the oracle pushes **11**. The extra one is **`renders`**, which `derivePowershellEdges` never pushes — and the lane RULED `renders` at 0 sites, so the oracle correctly derives nothing. CHECK 1 compares EMITTED types against this hand-maintained ALLOWLIST, so an allowlist entry with no derivation behind it reads as covered, and an allowlist that drifts produces false "un-audited" findings (which is how item 9 was filed) | `npx tsx script/m60/rel-type-coverage-gate.ts --lang powershell` — the check should compare the audited set against the labels the oracle's function actually pushes, not against the filter literal |
| 10 | **`verify-doc-truth-emissions.ts` drops the first row of every claim table** | repo-wide `UNDOCUMENTED=41`; this lane's `calls` row is invisible to it | the `!started` branch at lines 465-467; a shared-instrument fix, filed not taken |
| 11 | **PS-B32's two fix options** | see #1 | as above |

---

## 7. Things that will bite the next reader

Collected because each one cost this lane a wrong number at least once.

- **`analyze()` is not production.** Use `parseFile`.
- **The ambiguity kind-count is the bug, the declaration count is the metric.** A lane whose
  ambiguous reads 0 by kind can be 747 by declaration.
- **A claim the arbiter cannot SEE is not a claim it verified.** `EXTERNAL_KEYS` decides what is
  readable; `externalTarget` was outside it for several rounds, so 5,877 unresolved edges carried the
  analyzer's own reading and the gate called them unmarked.
- **A withheld claim with a KEPT edge still names the thing.** PS-B30: `hasLetter` suppressed the
  claim on `1.2.3.4` and the `calls` edge stayed, so the graph still pointed at a callee no symbol
  can have.
- **`1..3` is not a command.** The grammar has no `range_expression` for the bare spelling, so a
  range arrives as `command > command_name` — and `isPlausibleSymbolName` permits `.`.
- **A probe that does not import the rule it audits manufactures defects.** Three times in this
  lane: a false transitive override, a 123-vs-41 over-count, and a duplicate JSON key.
- **The differential's 60-file sample ROTATES.** Two "deltas" in the record are two draws, not a move.
- **Scoped gate runs write no canonical evidence, by design.** `--lang` / `BB_MUTANT_ONLY` are for
  iteration; the canonical artifact is a full run.
- **`verify-grammar-pins.ts` needs `bun`, not `tsx`** — it reads `Bun.main` at module scope.

---

## 8. Where the evidence lives

| artifact | contents |
| --- | --- |
| `validation/m14/measurements/powershell-census-final-2026-11-29d.json` | **the per-type census at HEAD, all seven columns in one run**: 1,181 files, 29,691 symbols, 193,577 relationships. Supersedes `…-2026-11-29.json` (193,820) and `…b.json`, both kept as the record of the PS-B29/B30 and PS-B33 fixes |
| `validation/m14/measurements/powershell-psd10-claim-census-2026-11-29.json` | the PSD10 both-arms trade, before the PS-B29/B30 fixes |
| `validation/m14/measurements/powershell-psd10-claim-census-after-range-fix.json` | the same trade after, 325 → 101 candidates |
| `validation/m14/measurements/powershell-grammar-nodes.json` | the served wasm's surface: 154 named / 429 ids / 14 fields |
| `validation/m14/measurements/powershell-decorates-census.json` | the `decorates` population behind §3's ruling: **6,421** attribute sites over **421** files, 2,825 arguments, and **`sitesNamingDeclaredCallable` = 2** — both same-file validation/completion REGISTRATIONS already published as `calls`, which is why the ruling reads "**0** arguments that apply a declared callable **at declaration creation**" rather than a bare 0. The qualifier is the claim: quote the field, not the headline |
| `validation/m14/measurements/powershell-extended-census.json` | the extended-type population behind `renders`/`mixes_in`: the runtime member-attachment family, the `-Value` argument census, and the falsifier list. Both files are **whole-population: 1,181 admitted / 1,181 parsed / 0 failed**, so no `†` is needed here |
| `validation/m14/verification/POWERSHELL-FINAL-ROUND.md` | the final round's worklist, every number with the command that produced it |
| `validation/m14/results/archive/powershell-lane-record.json` | why the perf figure is 50.7 ms/file at load 39.42 and is NOT a lane budget |
