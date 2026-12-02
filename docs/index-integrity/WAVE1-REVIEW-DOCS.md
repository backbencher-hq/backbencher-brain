# Wave 1 — NEW defects: dead code, outdated docs, and gates that cannot fail

Reviewer: `hunter-b` (task-13). Scope: four departments the other reviewer is not covering —
**DEAD CODE + ORPHANS**, **OUTDATED DOCS**, **SCRIPTS + GATES**, **TEST GATES**.

Measured against `backbencher-brain` at `HEAD = 006894c3c`, version `bb 0.2.4`, project
`1d3d57103be91b8f9716d70199fe28a3f39245d9`, 2026-12-02.
Live index at measurement time: **7,556 files / 226,897 symbols / 788,477 relationships**.

**Nothing in this file duplicates `docs/index-integrity/DEFECT-LEDGER.md`.** The ledger was read
in full first (761 lines, 131 rows). Where a finding is *adjacent* to a ledger row, the row id is
named and the difference is stated — an adjacent finding is not a duplicate.

The class being hunted: **a gate that structurally cannot see its own input go stale.** The known
example is `script/bench/manual-block.ts`, which compared a block against a render of the same
stale JSON, so it reported "unchanged" for five days. Every finding below is that shape or the
dead-code/docs shape that permits it.

Severity: **S1** = a gate/instrument certifies something false, or production drops data the code
documents as kept. **S2** = a gate is unreachable or asserts nothing, so a real regression cannot
be caught. **S3** = documentation states the opposite of the code, misleading an agent.
**S4** = dead weight / maintenance hazard.

---

## Summary

| id | dept | sev | one line |
|---|---|---|---|
| D1 | GATES | **S1** | The gate pinning the integrity battery's published check count is **not invoked by any npm script or CI**, and it now **FAILS** (19 checks vs the 14 it asserts) |
| D2 | DEAD CODE | **S1** | `src/ast/symbol-name-rules.ts` — the module whose entire purpose is to be the ONE denylist — **is imported by nothing**; both production admission points still carry their own copies |
| D3 | DEAD CODE | **S1** | Because of D2, the store path still **drops 7 symbol names** the module records as measured-and-re-admitted — proven on a JS fixture (5 of 6 declarations vanish, run reports success) |
| D9 | GATES | **S1** | The gate that audits "a gate nobody runs is not a gate" computes `wired` from **every** npm script body, so **88 verifiers** are called wired that no CI/verify root reaches — and the gate is itself RED on 7 assertions |
| D10 | TEST GATES | **S1** | `verify-backbone.ts`'s two cross-language invariants are **vacuously TRUE** on an empty store (`[].every(...) === true`) — the gate stays green if every cross-language row is deleted |
| D14 | DOCS | **S1** | `bb_health`'s published `healthy` contract ("false **exactly when** an error-severity finding exists") is the **opposite** of its code on all 3 shipped surfaces; doc last touched 2026-11-01, code changed 2026-12-02 |
| D4 | ORPHANS | S2 | `bb_patterns` cannot clear an orphan with the import evidence it has: `imports: 32449 row(s), 88 attributed to a file, 0 resolved, 0 file(s) cleared` |
| D5 | DEAD CODE | S2 | `src/ast/patterns.ts` (1,627 lines) is imported by nothing; its orphan-detector is referenced only by comments |
| D6 | DEAD CODE | S2 | `src/ast/swift-declaration-spec.ts` (331 lines, a written-out Swift declaration spec) is imported by nothing — Swift parsing has no consumer for it |
| D11 | TEST GATES | S2 | A gate named "**has links**" asserts `r.links.length >= 0`, true for every possible array — no input can falsify it |
| D12 | GATES | S2 | The meta-gate that detects always-exit-0 gates (`verify-gates-can-fail.ts`) is **itself unwired**, and contains a `noExit.length >= 0` conjunct that cannot fail |
| D13 | DOCS + GATES | S2 | The docs gate cannot catch D7: it compares the committed page to a re-render of the **same stale descriptor literal**, so both sides carry the wrong number |
| D15 | TEST GATES | S2 | `verify-backbone.ts` scrapes `parallel-indexer.ts` as **text** for two wiring checks — a comment satisfies them, so a deleted call stays green |
| D7 | DOCS | S3 | `docs/tools/bb_health.md` + `public-tools.json` publish `"(14 checks …)"`; the live battery runs **18 scored + 1 informational** |
| D16 | GATES | S4 | `docs:generate` — the exact command the docs gate tells you to run — is reachable from **no** aggregate script |

**15 confirmed findings: 5 × S1, 8 × S2, 1 × S3, 1 × S4.**
Departments: GATES/SCRIPTS 6 · DEAD CODE 4 · TEST GATES 3 · DOCS 3 · ORPHANS 1
(some findings span two departments and are counted once, under the primary).

*(D8 was merged into D14 during write-up — it was the same claim measured from the docs side. IDs are
kept stable rather than renumbered so the body sections and this table cannot drift apart.)*

**Measured-sound (checked, no defect — recorded so a fixer does not chase them):**
the "16 MCP tools" count is correct on every surface (`PUBLIC_TOOL_DESCRIPTORS` = 16, `AGENTS.md`
rows = 16, `docs/tools/*.md` = 16); README's "50 languages" enumeration is exactly 50 tokens and
`src/ast/real-*-analyzer.ts` is exactly 50 files; the live index stores all **14** relationship types
the README claims (13 non-zero + `renders`/`part_of` present in small numbers); `bb 0.2.4` matches
`package.json`.

---

## D1 — The gate that pins the integrity battery's published check count is ORPHANED and now RED

**Department:** SCRIPTS + GATES · **Severity: S1**

**Claim being guarded.** `bb_health`'s `integrity` parameter description is part of the published
tool surface and names a check count. `script/m64/verify-actionability.ts` is the gate that holds
that count: it asserts `rep.integrity!.checks.length === 14` and asserts five specific check NAMES
so "a silently swapped check fails as a NAME mismatch rather than sliding past an unchanged total"
(its own comment at `:117`).

**Evidence command 1 — the gate is not invoked by anything:**

```
$ cd /home/ishaq2321/mcp/backbencher-brain
$ node -e 'const p=require("./package.json");
  console.log("m64 in verify:", (p.scripts.verify.match(/m64/g)||[]).length);
  console.log("m64 in verify:fast:", (p.scripts["verify:fast"].match(/m64/g)||[]).length);
  console.log("m64 in test:", (p.scripts.test.match(/m64/g)||[]).length)'
m64 in verify: 0
m64 in verify:fast: 0
m64 in test: 0
```

The only place the file is named is `package.json:136`, inside `"verify:health-deep"` — and
**`verify:health-deep` is itself referenced by no other script**:

```
$ git grep -n "verify:health-deep" -- package.json .github/ Makefile
package.json:136:  "verify:health-deep": "bun run script/m64/verify-sample-coverage.ts && … verify-actionability.ts && …",
```

`grep` for it in `.github/workflows/*.yml` returns **nothing**; CI runs `npm run build`,
`npm run verify:fast`, and `typecheck` (`ci.yml:32,88`, `os-matrix.yml:36`). So the chain is:
CI → (never) → `verify:health-deep` → (never) → `verify-actionability`. **The gate has been
unreachable since it was written.**

**Evidence command 2 — and it is now RED:**

```
$ npx tsx script/m64/verify-actionability.ts
  FAIL: a healthy battery still prints its summary line integrity: 94% (0 errors, 1 warnings, 18 scored + 1 informational checks)
  FAIL: and names NO checks when nothing failed [negative] the healthy case must add nothing
  FAIL: the report object still carries all 14 checks 19 checks
H64a: KNOWN-GAP (45/48 passed, 7 negatives)
EXIT=1
```

**Observed:** 45/48 passed; the three failures are exactly the assertions that would have caught
the battery growing from 14 to 19 checks. Exit code 1.

**Expected:** the gate is wired into a CI-reachable aggregate, and a battery whose check roster
changed from the published count fails the build.

**Proof of the "cannot see its own input" shape.** The ledger's own L1/L4 fix added five checks
(roster `13 scored → 18`, plus one informational = 19 rows) and updated the tool description in
`src/mcp/tools/bb_health/descriptor.ts`. Nothing told this gate. It is a gate whose whole job was
to notice that transition, sitting outside every path CI executes, on the same class of staleness
as `manual-block.ts`: the gate compares the tool against a constant it cannot re-derive, and the
constant moved six weeks of work ago.

**Why this is S1 and not cosmetic.** The published surface — `docs/tools/bb_health.md`,
`docs/data/public-tools.json`, and the tool descriptor every MCP host reads — all still say
**14 checks** (see D7). An agent that reads the schema is told the number of checks the battery
runs. The number is 19. The gate that would have made that impossible is green-by-unreachability,
and in fact red-by-staleness, and nobody knows because nobody runs it.

**Corroborating count** (this is not one orphan — it is 43% of the gate corpus):

```
$ node -e '… compare every gate-shaped script against the union of all package.json scripts …'
gate-shaped scripts: 696  never referenced by any package.json script: 301
```

`/tmp/orphan-gates.txt` lists all 301. Not all are load-bearing; D1 is the one whose ORPHANHOOD is
load-bearing, because it guards a number that ships.

---

## D2 + D3 — The denylist "register" is dead, and the store path still silently drops its names

**Department:** DEAD CODE + ORPHANS · **Severity: S1**

### D2 — the module

`src/ast/symbol-name-rules.ts` (95 lines) opens with a paragraph that states its entire reason for
existing:

> A list in two places is a register problem, not a copy problem: fixing the copy re-creates the
> trap. So the shared half lives here, **both admission points read THIS object**, and a name can
> only leave it with a measurement attached

and its export docstring claims:

> `keepSymbol` in pool-worker.ts calls it, and so does `storeableName` in parallel-indexer.ts —
> the two decisions that used to be two lists.

**Neither statement is true.** Evidence:

```
$ git grep -n "symbol-name-rules\|isDenylistedSymbolName\|SYMBOL_NAME_UNIVERSAL_DENYLIST\|SYMBOL_NAME_LANGUAGE_RESERVED" \
    -- 'src/ast/pool-worker.ts' 'src/ast/parallel-indexer.ts'
(no output, exit 1)
```

The only importer of the module anywhere in the repo is an **audit script**:

```
$ git grep -n "symbol-name-rules"
script/m14/verify-symbol-name-register.ts:72:const { SYMBOL_NAME_DENYLIST_REMOVED, SYMBOL_NAME_UNIVERSAL_DENYLIST } = await import(path.join(process.cwd(), "src/ast/symbol-name-rules.ts"))
script/m14/verify-symbol-name-register.ts:121:const { isDenylistedSymbolName } = await import(path.join(process.cwd(), "src/ast/symbol-name-rules.ts"))
src/ast/symbol-name-rules.ts:17: * … appears in NO symbol row project-wide.
src/ast/analysis-exclusions.ts:150:  // src/ast/symbol-name-rules.ts now owns. Measured: `export function self(fn)` at
```

A whole-file scan of `src/` (`/tmp/orphan-files.mjs`, linear specifier resolution over `src/`,
`script/`, `bin/`, `ide/`, `test/`, `validation/`) confirms it: `src/ast/symbol-name-rules.ts` is
one of **9** unreferenced modules out of 317, and the only one of the 9 whose own docstring asserts
that production code imports it.

So the "register" is a comment with an `export` keyword. Both production admission points still
carry their own literal lists:

- `src/ast/pool-worker.ts:658` — `const UNIVERSAL = new Set(["this","super", …])`, annotated
  "REMOVED, each with a lane and a count" for the seven names.
- `src/ast/parallel-indexer.ts:3748` — `makeStoreableName()`'s own `new Set([...])`, which
  **re-adds all seven of the removed names** (`self`, `Self`, `me`, `My`, `root`, `program`,
  `source_file`) while its header comment claims it is "THE ONE DEFINITION".

The two copies have already drifted *in opposite directions*, which is exactly the trap the module
was written to prevent: `pool-worker` (parse path) admits the seven, `makeStoreableName`
(store path) drops them.

### D3 — the live consequence, proven end to end

The drop is not theoretical. Fixture `/tmp/namefx` — two files, five exported functions whose only
offence is their name:

```js
// pkg.js
export function self(fn) { return fn }
export function source_file(path) { return path }
export function root() { return 1 }
export function program() { return 2 }
export function me() { return 3 }
export function kept() { return 4 }
```

```
$ BB_DATA_DIR=/tmp/namedata npx bb index /tmp/namefx --no-setup
✓ indexed 2 files, 3 symbols, 9 relationships, 3 embeddings in 1.7s

$ sqlite3 -readonly /tmp/namedata/projects/*/brain.db "SELECT name, symbol_type FROM brain_symbol ORDER BY name;"
Widget|class          <- from pkg.py
kept|function         <- the only pkg.js function that survived
kept2|function
```

**Observed:** 5 of the 6 declarations in `pkg.js` were parsed and then silently dropped. `kept()`
survived; `self`, `source_file`, `root`, `program`, `me` did not. **`error_report` is not set, no
warning is printed, and the run reports success** — `symbol-loss (parsed 0 symbols)`.

**Expected:** the names the module records as *measured-and-re-admitted* are stored. The module's
own header cites the exact source line that motivated it
(`packages/svelte/src/internal/client/dom/legacy/event-modifiers.js:27`, `export function self(fn)`)
and says it "appeared in NO symbol row project-wide" — the defect the module claims to have fixed
is still live on the production path, because the module is not on it.

**Direct measurement of the disagreement** — calling all three production functions on the same
inputs (`/tmp/denylist-probe.mts`):

```
$ npx tsx /tmp/denylist-probe.mts
name           module.isDenylisted   keepSymbol   storeableName(production store path)
My             lang=javascript   module=false  keepSymbol=true  storeableName=false   <-- DROPPED BY A PATH THE MODULE DOES NOT GOVERN
root           lang=python       module=false  keepSymbol=true  storeableName=false   <-- …
source_file    lang=sql          module=false  keepSymbol=true  storeableName=false   <-- …
… 54 such (name × language) combinations across all 8 languages tested.

distinct names affected: me My program root self Self source_file  (7)
$ grep -c "DROPPED BY A PATH" /tmp/denylist-out.txt
54
```

For every one of the 7 names and all 8 languages: the module says **admit**, `keepSymbol` says
**admit**, and `makeStoreableName` — the function the store path actually calls — says **drop**.

**Why S1.** `symbol-name-rules.ts` was written because this exact class already cost seven lanes
(R 12 symbols, graphql 1/8,796, sql 3/18,325, lua 236 declarations leaving 677 dangling edges, hcl
H10, solidity). The "fix" left the parse path and the store path disagreeing and put the shared
register somewhere neither of them looks. The defect it claims to have closed is open, and it is
now harder to see because a file in `src/` says it is closed.

**Adjacency note (not a duplicate).** Ledger K18 covers an *inert ranking key*; E2 covers
`is_declaration` coverage. Neither mentions the denylist or this module. This finding is new.

---

## D5 — `src/ast/patterns.ts` — 1,627 lines of orphan-detection SQL imported by nothing

**Department:** DEAD CODE · **Severity: S2**

```
$ git grep -n "ast/patterns"
script/m14/verify-js-import-seam.ts:12:  * consumers felt it: `src/ast/patterns.ts` computes unused imports as
script/m57/verify-t5-predicate-unity.ts:91:  "src/ast/patterns.ts": "SQL LIKE fragment (%/test/% LIKE builder), not a predicate",
validation/tools/bb_patterns/external-repo/probes/probe-p11-exports-signal.ts:13://   src/ast/patterns.ts:88  detectOrphanedCode    — no reference anywhere in src
```

Three hits, and all three are **comments about** the file. Not one is an `import`, `require` or
dynamic `import()` of it. Confirmed twice:

```
$ git grep -n "PatternRecognition" -- '*.ts' '*.mts' | grep -v "^src/ast/patterns.ts"
(no output)
```

`PatternRecognition.detectOrphanedCode` is never called. The file's in-repo tombstone already says
so — `docs/M10-INTELLIGENCE-OWNERSHIP.md:82` records "legacy `PatternRecognition.detectOrphanedCode`
SQL path", bypassed for the orphan rule — but the file was left in the tree, and it is still
**1,627 lines** that any agent grepping for orphan logic will find first and read as live.

**Expected:** either deleted, or moved to an archive path with the M10 ownership note, or — if any
part is genuinely the live implementation — imported by the live path.

---

## D6 — `src/ast/swift-declaration-spec.ts` — a 331-line declaration spec with no consumer

**Department:** DEAD CODE · **Severity:** S2

```
$ git grep -n "swift-declaration-spec\|swiftDeclarationName\|SWIFT_DECLARATION"
src/ast/swift-declaration-spec.ts:4:   * SWIFT_DECLARATION_SPEC — the project index's reading of Swift…
src/ast/swift-declaration-spec.ts:131: export function swiftDeclarationName(node: Node): string {
src/ast/swift-declaration-spec.ts:272: export const SWIFT_DECLARATION_SPEC: DeclarationSpec = {
src/ast/swift-declaration-spec.ts:329:   nameResolver: swiftDeclarationName,
validation/m14/verification/SWIFT-REVIEW-2026-11-29.md:243: **Authored, NOT wireable from this lane:**
```

Every hit is inside the file or inside a Markdown review. The module's own header says it was
written "as a SPEC rather than as a fifth branch inside `project-index.ts`" — that is the
justification for authoring it, not for leaving it unreferenced. **Swift therefore parses through
a path that never consults this spec**, which is the fact an agent reading the file cannot see.

**Adjacent observation, stated as such (not filed as a separate row because I could not prove the
causal link):** `bb_health` on this repo currently reports `cpp: 92` syntax-error files, and the
Swift lane is not in that census at all. I did not establish that the un-wired spec causes it.

---

## D7 — `docs/tools/bb_health.md` publishes a check count the battery does not run

**Department:** OUTDATED DOCS · **Severity:** S3

`docs/tools/bb_health.md:65` (generated into `docs/data/public-tools.json:274` and into the MCP
schema every host reads) says:

> "run the index integrity check battery (**14 checks**, each named with its remediation when not ok)"

The live tool, same build:

```
$ npx bb tool bb_health --args '{"integrity":true}'
integrity: 72% (2 errors, 3 warnings, **18 scored + 1 informational checks**)
```

```
$ grep -n "integrity check battery" src/mcp/tools/bb_health/descriptor.ts
… "run the index integrity check battery (14 checks, each named with its remediation when not ok)" …
```

The number is hardcoded in prose in `descriptor.ts`, which is the **source** of both the docs page
and the published JSON. So the generator faithfully reproduces a stale literal — it is not a
generation bug, it is a claim no gate can check because D1's gate is the one that checked it.

**Expected:** the prose is derived (or absent). A count that ships must have a gate that can fail.

---

## D4 — `bb_patterns` cannot clear an orphan even when it has the import evidence

**Department:** ORPHANS · **Severity:** S2

```
$ npx bb tool bb_patterns --args '{"scope":"orphaned","limit":40}'
[usage-evidence: refused 7930 row(s) (selfLoop=1418, inferred=441, lowConfidence=6071);
 imports: 32449 row(s), 88 attributed to a file, **0 resolved, 0 file(s) cleared**]
[provenance: static_finding via orphans@intelligence; scanned 42882 symbol(s) in 7033 file(s)]
```

Three separate degradations, all declared, all in one line:

1. **32,449 import rows were available and cleared 0 files.** The tool has the import graph it
   needs and the graph is populated (ledger D2: 81.9% of internal imports resolved; and
   `brain_import` here reports 34,046 rows). Yet the orphan rule resolved **0** of them to a file.
2. **7,930 usage rows refused**, of which 6,071 are refused for `lowConfidence` — i.e. the
   confidence threshold the orphan rule applies rejects the majority of the evidence it has.
3. The census is **13,653 orphans** on a repository whose own `script/`-heavy structure makes many
   of them provably called (ledger L8 records exactly this class of false positive).

**Expected:** the orphan answer states which of its candidates could actually be *tested* against
import evidence, not just how many import rows existed. Today "0 file(s) cleared" is printed and the
census is presented as the finding — a gate that has the evidence and derives nothing from it.

**Re-measured 40 minutes later** (the index is being reindexed concurrently by the fixer agents, so
the census counts move; the *invariant* does not):

```
[scan: 16104 orphan candidate(s) (orphaned_function=9100 orphaned_file=6642 orphaned_class=362)]
[usage-evidence: refused 7940 row(s) (selfLoop=1428, inferred=441, lowConfidence=6071);
 imports: 33890 row(s), 88 attributed to a file, 0 resolved, 0 file(s) cleared]
```

The orphan census moved 13,653 → 16,104 and the import count 32,449 → 33,890, while
**`88 attributed to a file, 0 resolved, 0 file(s) cleared` is byte-identical across both runs**.
That stability is the finding: the arm is not deriving less because the corpus is bad this run, it
derives **nothing** by construction.

**Adjacent note.** L8 proves the *top* orphans are false positives caused by a truncated parse.
D4 is the different, upstream fact: **the usage-evidence arm is structurally unable to clear
anything on this corpus**, so improving the parse will not fix L8 by itself.

---

## D9 — The gate that audits "a gate nobody runs is not a gate" counts PHANTOM wiring, and is itself RED

**Department:** SCRIPTS + GATES · **Severity: S1**

This is the most instructive finding in the file, because it is the anti-class built wrong.

### What the gate says it does

`script/m61/verify-orphan-gates.ts` exists to close exactly the defect I am hunting. Its own header:

> **A GATE NOBODY RUNS IS NOT A GATE.** Measured on this tree: 598 verifier scripts exist under
> `script/`; 380 are reachable from an npm script or a closure gate; **218 are reachable from
> NEITHER.**

and its G1 rule: *"every unwired verifier is in the DECLARED baseline with a stated reason — a NEW
orphan fails."*

### The structural defect: "wired" is flooded from every npm script body

`computeWired()` (`:120-145`) builds its roots as:

```ts
const roots: string[] = [...Object.values(scripts), ...extraRoots]   // :124
```

`Object.values(scripts)` is **every one of the 96 npm scripts**, regardless of whether anything
invokes them. So a verifier named only by a script that **nothing runs** is classified as `wired`,
cleared, and never appears in the orphan census. The census it publishes ("380 wired / 218 orphans")
therefore measures *"is this script mentioned in package.json anywhere"*, not *"will this script
ever execute"* — which is the opposite of the property the file was written to enforce.

### Proof: 88 verifiers are "wired" and unreachable

`/tmp/orphan-gate-probe.mjs` re-implements both floods — the gate's own (`roots = all script
bodies`) and the honest one (`roots = the scripts CI and `npm run verify` actually run`) — and diffs
them:

```
$ node /tmp/orphan-gate-probe.mjs
=== the gate that owns the 14-check assertion ===
verify-orphan-gates considers it WIRED: true
reachable from CI/verify roots        : false

verifiers the orphan gate declares WIRED but no CI/verify root reaches: 88
   script/m13/verify-visualize-browser.ts
   script/m14/verify-analyzer-gates.ts
   script/m25/verify-closure.ts
   script/m27/verify-closure.ts
   script/m28/verify-mcp-surface.ts
   script/m30/verify-embedding-setup.ts
   script/m42/verify-closure.ts
   …
```

Corroborated at the npm-script level (independent method, `/tmp/npmreach.mjs`): of **96** npm
scripts, **52 are reachable from neither the CI roots (`build`/`verify:fast`/`typecheck`) nor
`npm run verify`** — including the whole `verify:m27`, `verify:m28`, `verify:m55`, `verify:m25-surface`,
`verify:m26-surface`, `verify:m42-surface`, `verify:m44-surface` lanes. Those lanes' verifiers are
precisely the ones this gate counts as wired.

### And the gate is itself RED, on seven assertions

```
$ npx tsx script/m61/verify-orphan-gates.ts
EXIT=1
  FAIL: G1: every unwired verifier is in the declared baseline with a reason — 62 undeclared: script/atlas/verify-atlas.ts, … +50 more
  FAIL: G1: the baseline names only verifiers that exist — script/m14/verify-analyzer-docs.ts, … (12)
  FAIL: G2: no declared orphan is actually wired (a stale declaration fails) — script/m14/verify-analyzer-docs.ts, … (16)
  FAIL: G3: every verifier the LSP/IDE source names as its gate is wired, on-demand, or declared with a reason — 16 undeclared
  FAIL: G3: no declared source-named exemption is wired or no longer named by source (stale declarations fail) — script/m24/verify-position-arithmetic.ts, script/m28/verify-surface-parity.ts
  FAIL: G5: no lane ledger claims `verified` for an issue whose record reads known-gap/blocked — 6 drifted:
         m20.P2, m20.D1, m20.D2, m21.I3, m61.V2, m62.X1
```

G2 failing on **16 stale declarations** is the tell that the two directions disagree: the baseline
says these are orphans, the flood says they are wired, and both are wrong about what "wired" means.
G5 failing on **6 lanes whose manifest says `verified` over a record reading `known-gap`** is the
same class one level up: the lane ledger certifies work the record on disk does not.

**Expected:** the reachability roots are the scripts a machine actually executes (CI + the
documented aggregate), not "every string that appears in package.json".

**Why S1.** This gate is the system's *own* defence against the exact class the task asked me to
hunt, and it is green-in-principle / dead-in-fact: it over-counts wiring by 88 verifiers, so the
orphan census it publishes is not a lower bound on unreachable gates — it is a statement about a
different question.

---

## D10 — `verify-backbone.ts`'s two cross-language invariants are VACUOUSLY TRUE on an empty store

**Department:** TEST GATES · **Severity: S1**

`validation/index-integrity/verify-backbone.ts:163-175` asserts two invariants about the
cross-language columns. Both are written as negative properties over a `Set`/`Array` that is empty
when the store has no cross-language rows — and an empty population satisfies every negative
property. Reproduced verbatim with `flagged = []`:

```
$ node /tmp/vacuous.mjs
I2 no row is flagged cross-language without a mechanism = true
I2 every stored bridge mechanism is in the closed vocabulary = true
flagged rows examined = 0
=> both invariants PASS while ZERO cross-language facts exist.
```

The predicates, exactly as they appear in the file:

```ts
const flagged = raw.prepare(`SELECT … WHERE is_cross_language = 1 GROUP BY m`).all(projectId)
const noMechanism = flagged.find((r) => r.m === "(none)")
check("I2 no row is flagged cross-language without a mechanism",
      !noMechanism || Number(noMechanism.n) === 0, …)          // {} satisfies both disjuncts
const mechanisms = new Set(flagged.map((r) => r.m))              // empty set
check("I2 every stored bridge mechanism is in the closed vocabulary",
      [...mechanisms].every((m) => vocab.has(m)), …)              // [].every(...) === true
```

**Observed:** `npx tsx validation/index-integrity/verify-backbone.ts` → `BACKBONE GATE: 31/31
passed, EXIT=0`. The gate is green today, and on this store the cross-language population is
**2 rows** — so it is green on a population two rows wide.

**Expected:** a gate that certifies an invariant over a population must first assert the population
is non-empty (or explicitly declare which arms are being skipped for lack of population). Without
that, deleting every cross-language row leaves the gate green — the exact "certifies a hollow
index" shape of ledger L1/L2/L3, reproduced *inside the gate that was written to verify the
cross-language fix*.

**This is not a duplicate of L1/L2.** Those are about the *health battery* failing to see the
voids. This is about the *verification gate for the fix* passing when the fix's output is absent.

---

## D11 — A gate named "has links" asserts `links.length >= 0`, which no input can falsify

**Department:** TEST GATES · **Severity: S2**

`script/m13/verify-visualize-e2e-corpus.ts:99`:

```ts
harness.check("corpus " + tag + ": has nodes", r.nodes.length > 0, String(r.nodes.length))
harness.check("corpus " + tag + ": has links", r.links.length >= 0, String(r.links.length))
```

`Array.prototype.length` is a non-negative integer by definition, so `r.links.length >= 0` is
**true for every possible value** of `r.links` — including `[]`, including a rendering bug that
drops every link, including the very defect the neighbouring `has nodes` check exists to catch one
line above. The label says "has links"; the predicate says "is an array".

**Proof by construction:** the check's truth value is invariant under any assignment to `r.links`.
There is no planted defect to run here because no defect can turn it red — which is the finding.

**Expected:** `r.links.length > 0` (matching the check immediately above it), or removal of a check
that guards nothing.

---

## D12 — The meta-gate that detects always-exit-0 gates is itself unwired, and contains a `>= 0` assertion

**Department:** SCRIPTS + GATES · **Severity: S2**

`script/m62/verify-gates-can-fail.ts` is the detector for a different sub-class: gates that print a
verdict and always exit 0, so a caller reading the exit code cannot distinguish VERIFIED from
KNOWN-GAP. Its own assertion:

```ts
check(
  "the sweep was readable (zero files scanned means the walk failed, not that the tree is clean)",
  files.length > 500 && noExit.length >= 0,      // the second conjunct is always true
  …
)
```

`noExit.length >= 0` cannot fail, so the conjunct contributes nothing; the check is really a single
`files.length > 500`. That half is sound.

**But the gate itself is unreachable:**

```
$ node -e 'const p=require("./package.json");const all=Object.values(p.scripts).join(" && ");
  console.log("referenced:", all.includes("verify-gates-can-fail"))'
referenced: false

$ npx tsx script/m62/verify-gates-can-fail.ts
GATES CAN FAIL: PASS
EXIT=0
```

**Observed:** exit 0, "PASS", and no npm script or CI workflow invokes it.

**Expected:** the one gate whose job is to find always-exit-0 gates is itself in the exact position
it warns about: it runs nowhere, so its exit do not affect a build. It reports `PASS` to a caller
that never calls it. Combined with D1 and D9, three separate gate-hygiene instruments
(`verify-actionability`, `verify-orphan-gates`, `verify-gates-can-fail`) are all outside the CI
path.

---

## D13 — The docs gate cannot catch D7 because it compares the page to the same stale literal

**Department:** OUTDATED DOCS + GATES · **Severity: S2**

D7 records that `docs/tools/bb_health.md` says "14 checks" while the battery runs 19. The obvious
question is "why didn't `verify-tool-docs.ts` catch it?" — the answer is the `manual-block.ts`
shape exactly.

`script/verify-tool-docs.ts` ends with:

```ts
for (const [path, expected] of files) {
  let actual = ""
  try { actual = readFileSync(path, "utf8") } catch {}
  if (actual !== expected) { console.error(`FAIL: ${path} is missing or stale; run npm run docs:generate`); failures++ }
}
```

`expected` is the page **re-rendered from the same `descriptor.ts` literal that contains the stale
count**. So the gate asks "does the committed page match a fresh render of the current descriptor?"
— and it does, because both sides are the same number. The gate is *self-consistent and blind*: it
can catch "someone hand-edited the page and forgot to regenerate", and it can never catch "the
descriptor's prose is wrong".

```
$ grep -n "integrity check battery" src/mcp/tools/bb_health/descriptor.ts
… "run the index integrity check battery (14 checks, each named with its remediation when not ok)" …
$ grep -n "integrity check battery" docs/tools/bb_health.md docs/data/public-tools.json
docs/tools/bb_health.md:65: … (14 checks …)
docs/data/public-tools.json:274: … (14 checks …)
$ npx bb tool bb_health --args '{"integrity":true}'
integrity: 72% (2 errors, 3 warnings, 18 scored + 1 informational checks)
```

**All three surfaces agree with each other and disagree with the tool**, and the gate that guards
that agreement passes by construction. The only gate that compared them against **live output** was
`verify-actionability.ts` (D1) — which is unreachable.

**Expected:** the count is derived from `integrity.checks.length` at render time (the battery already
exposes it), or a gate compares the page against a live call as `verify-tool-page-claims.ts` does for
other claims.

---

## D14 — `bb_health`'s published contract for `healthy` is the OPPOSITE of its code, on all three shipped surfaces

**Department:** OUTDATED DOCS · **Severity: S1**

The tool description every MCP host reads states:

> Every report carries a top-level `healthy` boolean …: **false exactly when the report contains an
> error-severity finding**

That sentence is present on **all three** published surfaces, byte-identically:

```
$ for f in src/mcp/tools/bb_health/descriptor.ts docs/tools/bb_health.md docs/data/public-tools.json; do
    printf "%-45s " "$f"; grep -c "false exactly when the report contains an error-severity finding" "$f"; done
src/mcp/tools/bb_health/descriptor.ts         1
docs/tools/bb_health.md                       2
docs/data/public-tools.json                   2
```

The code says something strictly stronger, and says so in a comment that *names the doc claim as the
old behaviour*:

```ts
// src/mcp/tools/bb_health/handler.ts:79-96
// L2: `healthy` is NOT "no error-severity warning" any more.
// …
// producer ran and produced nothing usable — fails `healthy` alongside severity errors.
const provenVoid = report.integrity?.structuralVoids?.some((v) => v.producerFailed) ?? false
const healthy = !severityError && !provenVoid
```

**Observed:** `healthy` is `false` when **either** an error-severity finding exists **or** a proven
structural void exists (a phase that ran and wrote nothing — e.g. an empty `brain_taint_flow`
beside a mostly-unresolved graph). The doc names only the first.

**Expected:** the published description states both disjuncts, or names the payload field a caller
should inspect (`structuralVoids[]`, which the handler also publishes and which ships in the same
payload).

**The divergence is dateable and one-sided.** The doc sentence has not moved since **2026-11-01**;
the code changed on **2026-12-02**:

```
$ git log -1 --format="%h %ad %s" --date=short -S "false exactly when the report contains an error-severity finding" \
    -- src/mcp/tools/bb_health/descriptor.ts docs/tools/bb_health.md
12ca06129 2026-11-01 DOCUMENTATION CONSOLIDATION: …

$ git log -1 --format="%h %ad %s" --date=short -S "!severityError && !provenVoid" \
    -- src/mcp/tools/bb_health/handler.ts
7b5b82e7d 2026-12-02 fix(index): repair index integrity — scope, bounded resolution, FTS, imports,
          cross-language, honest health
```

**Why S1, and why no gate caught it.** This is the exact `manual-block.ts` class, one layer out: a
caller that reads `healthy:false` and asks "which error fired?" will find no error-severity finding,
because the cause was a *void*. The gate that would compare the sentence to the payload is D13's —
and it re-renders from the same descriptor string, so it agrees with the stale text. The gate that
compares page against **live payload** (`script/verify-tool-page-claims.ts`) covers `C1` probe, `C2`
field paths, `C3` denials and `C4` freshness — **field-path resolution and denial sentences, not
boolean-contract truth**; it has no rule that would compare "false exactly when X" to the code path
that computes it.

---

## D15 — `verify-backbone.ts` scrapes `parallel-indexer.ts` as TEXT, so a comment satisfies the wiring check

**Department:** TEST GATES · **Severity: S2**

Two of the gate's 31 checks do not observe behaviour at all — they regex a source file:

```ts
// validation/index-integrity/verify-backbone.ts:225-226
check("I11 the bounded pass calls the cross-language derivation",
      /applyCrossLanguageEvidence\(rawDb as any, projectId, \{ touchedFileIds \}\)/.test(source), …)
check("I11 the bounded pass calls the macro include-graph binding",
      (source.match(/applyMacroIncludeBinding\(rawDb as any, projectId\)/g) ?? []).length >= 2, …)
```

`source` is `readFileSync(parallel-indexer.ts)`. Both assertions are satisfied by **the call
appearing anywhere in the file's bytes**, including inside a comment, a docstring, a disabled block,
or a string literal — and specifically including the comment block that *documents this fix*
(ledger I11 names the pattern in prose at several sites in that file).

**Proof by the file's own structure:** `parallel-indexer.ts` contains, by design, long prose comment
blocks that quote production code verbatim (the ledger's C1/C6 sections quote SQL; the I11 note and
the `_res_best` commentary quote call shapes). A grep-style check over such a file cannot
distinguish code from commentary. The check's own detail string — `"no scoped call in
runBoundedPostProcessing"` — promises it is asking about *inside one function*, while the predicate
it runs asks about *the whole file*.

**Expected:** either the gate calls the function and observes the effect (the gate does this for
J1/J2/J3, where it reads back `brain_relationship` rows — so the technique exists in the same
file, 100 lines above), or the assertion is removed and the property declared unverified. As
written, this is a gate that passes on a comment — the same shape as a gate that passes on empty
input, which is D10 in this file.

**Why this is filed rather than left to the fixer:** the file's header claims *"A property that
cannot be falsified is not being measured."* These two properties are measured by substring, which
is the one way to be unfalsifiable by a real regression: delete the call, keep the comment, stay
green.

---

## D16 — The published "16 tools" convention is correct, but `docs/tools/` is produced by a generator whose own `docs:generate` script is unreachable

**Department:** SCRIPTS + GATES · **Severity:** S4 *(recorded as measured-sound on the count, and a defect on the recovery path)*

I checked the claim the brief flagged. **The tool count is RIGHT**: the registry yields exactly 16,
the table in `AGENTS.md` has 16 rows, and `docs/tools/` has 16 pages.

```
$ npx tsx /tmp/toolcount.mts
PUBLIC_TOOL_DESCRIPTORS: 16
bb_search, bb_ask, bb_health, bb_patterns, bb_security, bb_visualize, bb_migrate,
bb_analyze, bb_doc, bb_edit, bb_index, bb_graph, bb_impact, bb_cross_language,
bb_annotate, bb_annotations

$ grep -c "^| \`bb_" AGENTS.md
16

$ ls docs/tools/*.md | wc -l
16
```

The defect is the **escape hatch**, not the count. When `verify-tool-docs.ts` reports `FAIL: … is
missing or stale; run npm run docs:generate`, the fix it names does not exist as an executable path:

```
$ node -e 'const p=require("./package.json");const all=Object.values(p.scripts).join(" && ");
  console.log("docs:generate reachable:", all.includes("docs:generate"))'
docs:generate reachable: false
```

`docs:generate` is defined (`package.json`: `bun run script/verify-tool-docs.ts --write`) and is
reachable from **no** aggregate script. So the one instruction the docs gate prints points at a
script that no chain runs — a reader is told "run X" where X exists but is an orphan. Combined with
D13 (the gate cannot see a wrong literal anyway) the recovery loop for a documentation defect is:
gate says "regenerate", the named script is outside every chain, and regenerating would not fix a
wrong prose claim.

**Expected:** the remediation command the gate prints is itself reachable and verified, or the gate
prints the exact invocation (`bun run script/verify-tool-docs.ts --write`) rather than an npm alias
that nothing wires.

---

*End of current file state. Sections are appended as findings are proven.*

---

## Appendix — reproduction scripts

Every finding above names a command that can be re-run. The four scratch scripts under `/tmp` are
reproduced here so the evidence survives the /tmp cleanup that a later session will not notice.

**`/tmp/orphan-files.mjs`** — linear whole-file unreferenced-module scan (backs D2, D5, D6).
Resolves every relative specifier in `src/`, `script/`, `bin/`, `ide/`, `test/`, `validation/` and
reports `src/` modules no other code file imports. Output at measurement: 317 code files, 9
unreferenced, 2,262 lines.

**`/tmp/denylist-probe.mts`** — calls the three production name-admission functions on the same
inputs (backs D2, D3). `isDenylistedSymbolName` (the dead module), `keepSymbol` (parse path),
`makeStoreableName(...).isStoreable` (store path). Printed **54** disagreement rows — 7 names × 8
languages — all of the form `module=false keepSymbol=true storeableName=false`.

**`/tmp/orphan-gate-probe.mjs`** — re-implements both reachability floods (backs D9): the gate's own
(`roots = Object.values(scripts)`) and the honest one (`roots = the scripts CI and npm run verify
actually run`), then diffs the resulting wired sets. Printed **88** verifiers that are wired under
the first definition and unreachable under the second.

**`/tmp/npmreach.mjs`** — npm-script reachability from CI roots (backs D9, D16). Printed: 96 scripts
total, 3 reachable from CI roots, 42 from `npm run verify`, **52 reachable from neither**.

**`/tmp/vacuous.mjs`** — replays `verify-backbone.ts`'s two I2 predicates with `flagged = []`
(backs D10). Printed both invariants `true` while examining **0** rows.

**The two "gate is red" runs are one command each and need no script:**

```
npx tsx script/m64/verify-actionability.ts   # D1  -> EXIT=1, 3 FAIL, "19 checks" vs the asserted 14
npx tsx script/m61/verify-orphan-gates.ts    # D9  -> EXIT=1, 7 FAIL across G1/G2/G3/G5
npx tsx validation/index-integrity/verify-backbone.ts  # D10/D15 -> 31/31 PASS, EXIT=0
npx tsx script/m62/verify-gates-can-fail.ts  # D12 -> "PASS", EXIT=0, invoked by nothing
```

**D3's end-to-end fixture** is two files and one index command:

```
mkdir -p /tmp/namefx && cd /tmp/namefx
printf 'export function self(fn){return fn}\nexport function source_file(p){return p}\nexport function root(){return 1}\nexport function program(){return 2}\nexport function me(){return 3}\nexport function kept(){return 4}\n' > pkg.js
BB_DATA_DIR=/tmp/namedata npx bb index /tmp/namefx --no-setup
sqlite3 -readonly /tmp/namedata/projects/*/brain.db "SELECT name FROM brain_symbol ORDER BY name;"
# -> Widget, kept, kept2        (kept survives; self, source_file, root, program, me are dropped)
```

---

## Method note — how each finding was falsified before filing

Every "dead code" row in this file carries the grep that shows **no importer**, and I ran the grep a
second way (whole-file specifier resolution) rather than trusting one regex: D2, D5 and D6 are all
confirmed by *both* methods and by `git grep` over the whole tracked tree. Three candidates that
`bb_patterns` ranked as orphans were **rejected** by this method and are not filed:

- `populateOverrideCompanion` — ranked orphan #9 by `bb_patterns`, but is dynamically imported at
  `src/ast/parallel-indexer.ts:8604` and called at `:8636`. **False orphan, not filed.**
- `showHubPanel` — ranked #35, called from `ide/vscode/src/hover-commands.ts:252,259`. **Not filed.**
- `swiftDeclarationName` — reported as an orphan by `bb_patterns` at 70 % confidence, but it is
  referenced inside its own module at `swift-declaration-spec.ts:329`. Its *module* is the finding
  (D6); the *function* is not an orphan and is not filed as one.

That last one is worth stating plainly, because it is the same defect this file is about:
`bb_patterns` scored `swiftDeclarationName` as an orphan at 70 % while the symbol is used 200 lines
below its declaration, inside the same file. The orphan detector's blind spot and D4's "0 file(s)
cleared" are the same arm.

Two claims I checked and could **not** falsify, so they are recorded as measured-sound in the
summary above rather than filed: the 16-tool count and the 50-language enumeration.

---

## FIX LOG — AGENT-B (task-16)

### D10 — FIXED (armed + falsified)

| | |
|---|---|
| before | `npx tsx validation/index-integrity/verify-backbone.ts` → `31/31 passed`, EXIT=0 — **with every cross-language row deleted** (`BB_BACKBONE_PLANT_DEFECT=empty-cross-language` on the pre-fix file: `31/31 passed`, EXIT=0). Fixture population measured at **2** flagged rows of 10. |
| after | Same planted defect on the fixed file → **`33/36 passed`, EXIT=1**, with three named failures: `I2 ARMED the cross-language population is NON-EMPTY … flagged=0`, `I2 no row is flagged cross-language without a mechanism`, `I2 every stored bridge mechanism is in the closed vocabulary … (examined 0 flagged row(s))`. Control (no plant) → **`36/36 passed`, EXIT=0**. |
| file:line | `validation/index-integrity/verify-backbone.ts:162-215` (population guard + armed I2 checks), `:139-155` (external plant hook `BB_BACKBONE_PLANT_DEFECT`), `:262-320` (in-process D10 MUTANT and restore), `:322-345` (armed P1 `include-chain` population) |
| what changed | Every negative invariant over `flagged`/`mechanisms` now carries a POPULATION TERM (`flaggedTotal > 0 && …`), so an empty store cannot satisfy it. Two new checks assert the population is non-empty, and a new MUTANT **deletes the population in-process, requires the ORIGINAL predicates to be vacuously true on it (reproducing the defect), requires the ARMED predicates to be false, and requires the store to be restored**. The guard predicate `guardArmed` is extracted so a regression to `>= 0` is caught by that mutant. |

Reproduction (the acceptance test the lead asked for):

```
$ BB_BACKBONE_PLANT_DEFECT=empty-cross-language npx tsx validation/index-integrity/verify-backbone.ts
  [PLANTED DEFECT] empty-cross-language: 2 flagged row(s) -> 0
  FAIL: I2 ARMED the cross-language population is NON-EMPTY … flagged=0
  FAIL: I2 no row is flagged cross-language without a mechanism — []
  FAIL: I2 every stored bridge mechanism is in the closed vocabulary … (examined 0 flagged row(s))
BACKBONE GATE: 33/36 passed
$ echo $?
1
$ npx tsx validation/index-integrity/verify-backbone.ts
BACKBONE GATE: 36/36 passed
$ echo $?
0
```

The pre-fix file, given the *same* plant, printed `BACKBONE GATE: 31/31 passed` and exited 0 — the
gate could not see the defect it existed to reject.

### D15 — FIXED (behavioural, falsified)

| | |
|---|---|
| before | The two I11 wiring checks regex'd `parallel-indexer.ts` as text. **Planted defect:** deleted the real `applyCrossLanguageEvidence(...)` call and left a COMMENT quoting the exact call shape → old gate `BACKBONE GATE: 31/31 passed, EXIT=0`. The old predicate evaluates `true` on the planted file, and the macro predicate counts the comment too (`3` matches). |
| after | Same planted file → new gate **`37/38 passed, EXIT=1`**, failure: `I11 MUTANT the bounded pass RECOMPUTES a destroyed is_cross_language flag — before=2 destroyed=1 healed=0 mech=null`. Restored source → `38/38 passed, EXIT=0`. |
| file:line | `validation/index-integrity/verify-backbone.ts:344-405` |
| what changed | The two substring assertions are replaced by a callable export check plus four behavioural checks that **destroy the derived columns on the fixture's own rows, call the shipped `runBoundedPostProcessing`, and read the columns back**: (1) a destroyed macro binding is rebound through the include graph; (2) the bounded pass records a `crossLanguage` phase outcome; (3) a destroyed `is_cross_language` flag is recomputed, with the destroyed count asserted to be exactly `before - 1` so the plant is proven to have landed. |

Reproduction — the defect the old gate could not see:

```
# plant: replace the real call with a comment quoting it, and a stub that does nothing
$ node -e 'old regex on planted file -> true ; old macro count -> 3'
$ npx tsx validation/index-integrity/verify-backbone.ts       # NEW gate
  FAIL: I11 MUTANT the bounded pass RECOMPUTES a destroyed is_cross_language flag
BACKBONE GATE: 37/38 passed   EXIT=1
$ npx tsx (pre-fix gate) on the same planted tree
BACKBONE GATE: 31/31 passed   EXIT=0
```

### D1 — FIXED (gate GREEN for the first time, and its roster assertion now derives from the battery)

| | |
|---|---|
| before | `npx tsx script/m64/verify-actionability.ts` → **`H64a: KNOWN-GAP (45/48 passed, 7 negatives)`, EXIT=1**. Three failing checks: `the report object still carries all 14 checks — 20 checks`; `a healthy battery still prints its summary line — integrity: 89% (1 errors, 1 warnings, 19 scored + 1 informational checks)`; `and names NO checks when nothing failed`. Reachability: the only npm script naming it is `verify:health-deep`, which **`npm run verify` does not include** (verified by transitively expanding every `npm run X` body from `verify`). |
| after | **`H64a: VERIFIED (50/50 passed, 6 negatives)`, EXIT=0.** |
| file:line | `script/m64/verify-actionability.ts:113-175` (roster derivation + healthy-case restatement), `src/brain/brain-index-health.ts:1554-1583` (R9 false-positive guard, see below) |
| what changed | (1) `checks.length === 14` replaced by three derivations from the battery's own channels: `total === scored + informational`, `scored > 0 && informational > 0` (a 0-scored battery scores 100% by the `ok/max(scored,1)` formula), and every `kind:"informational"` check counted. Measured roster at HEAD: **20 total = 19 scored + 1 informational.** (2) The "healthy fixture must be 100% and silent" premise was **stale and wrong**: the fixture is 3 languages with no cross-language edges, and the battery now correctly WARNs on exactly that shape. Demanding silence would be demanding the battery stop seeing a real void. Restated as the properties that actually matter and are stronger: the printed percentage must equal the battery's own `ok/scored` arithmetic, and the ERROR/WARN lines must be **exactly** the set of non-ok checks (both directions). |

**R9 false positive found and fixed while doing this.** Wiring D1 exposed that
`checkGravityDiscrimination` (the lead's R9 fix) reported **ERROR: "50 of the top 50 symbols by
gravity_score have complexity <= 2 (100%)"** on the gate's 400-file fixture. R9's inference —
"trivial top-gravity population ⇒ the ranking measures mentions" — needs a corpus where
complexity *could* have discriminated. On a corpus whose **maximum complexity of any symbol is
1**, "100% of the top 50 are trivial" is a fact about the code, not about the ranking, and
reporting it is the check inventing a defect from its own input. Added a measurability guard: when
`MAX(complexity)` over the whole corpus is `<= 2`, the check returns **ok** with a description that
says it is NOT MEASURABLE on this corpus rather than a verdict it cannot support. Fixture score went
**89% → 95%** (the remaining warning is the genuine cross-language void above).

### D12 — FIXED (the `>= 0` conjunct is now falsifiable, proven by planting)

| | |
|---|---|
| before | `script/m62/verify-gates-can-fail.ts:127` asserted `files.length > 500 && noExit.length >= 0`. **Planted defect:** inject a phantom `noExit` entry the sweep never produced → old check `ok: … 4670 script(s) scanned; 23 call check()…`, `GATES CAN FAIL: PASS`, EXIT=0. |
| after | Same plant → `FAIL: the sweep was readable … 23 call check() but have no exit mechanism of their own; 1 of those are NOT in the scanned set: script/phantom-gate-that-was-never-scanned.ts`, `GATES CAN FAIL: FAILED (1)`, EXIT=1. Clean tree → `GATES CAN FAIL: PASS`, EXIT=0. |
| file:line | `script/m62/verify-gates-can-fail.ts:125-142` |
| what changed | The second conjunct is now `noExitOutsideSweep.length === 0` — every gate the scan reports must be a file the walk actually produced. A scanner that breaks to `files = []` fails the first conjunct; a scanner that reports paths it never walked fails the second. Both are now reachable falsifications. |

Note on D12's reachability: CI (`ci.yml:88`) deliberately runs only the runner-certified
`verify:fast` subset and `script/m36/verify-verify-fast.ts` **asserts** the CI job must not be
pointed at the full chain, so "not in CI" is the intended state for most gates. The gap that *is*
real is `verify:health-deep` (D1) being in no aggregate — recorded above.

### D11 — FIXED (the `>= 0` link check is now falsifiable, proven on a planted projection bug)

| | |
|---|---|
| before | `script/m13/verify-visualize-e2e-corpus.ts:99` asserted `r.links.length >= 0`. **Planted defect:** a projection bug returning `links: []` while the engine still reports the 3 links it found → old check `ok: has links — 0`. It is `ok` for every possible array, including the empty one produced by exactly this bug. |
| after | Same plant → `FAIL: has links when the engine found any — 0 link(s) returned; engine found 3 before the page cap`. Real graph → `ok — 3 link(s) returned; engine found 3`. |
| file:line | `script/m13/verify-visualize-e2e-corpus.ts:96-125` |
| what changed | Replaced with three falsifiable properties over the engine's own `truncation.originalLinks`: (1) links are returned **whenever the engine found any** — a projection bug that drops them now fails, while an honestly-empty graph still passes; (2) the page never exceeds `maxLinks`; (3) a capped link set is **declared** via `truncation.truncated`. The `originalLinks`-vs-returned pairing is the property that closes the defect: the old check could not distinguish "found none" from "found some and lost them". |

Honest limitation: the three real corpora (rake / graphql-js / rebar3) are **absent** on this
machine, so the check reports `corpus …: present — missing` and the loop body does not execute here.
The falsifiability proof above was therefore run against a purpose-built 2-file fixture driven
through the same `visualizeProject` entry point, which exercises the identical predicate on a real
`originalLinks`/`links` pair.

### D2/D3 — FIXED by the lead (71b37c0eb), GATED here (both directions, falsified)

| | |
|---|---|
| before | `src/ast/symbol-name-rules.ts` imported by NOTHING. Fixture `/tmp/namefx` (pkg.js declaring `self, source_file, root, program, me, kept`) → **1 of 6** pkg.js declarations stored (`kept` only). The five dropped were parsed then silently discarded, `error_report` null, run reported success. |
| after | Same fixture through the real indexer → **6 of 6** stored. Reserved half holds: `self` refused for php, `program` for sql, at all three layers (module / `keepSymbol` / `makeStoreableName`), and `is_cross_language`-independent. |
| file:line | `validation/index-integrity/verify-symbol-name-admission.ts` (new, 16 checks) |
| what changed | New gate. **ADMIT half:** all six stored end to end through `bin/bb`, read back from `brain_symbol`. **REFUSE half:** `self`/php and `program`/sql still refused at the module AND both admission points AND absent from the store. **Per-language half:** `self` and `program` must still be ADMITTED for javascript — this is the exact regression the lead's first flattened-Set attempt caused, and the gate pins it. **Register half:** no measured-and-re-admitted name may be back in `SYMBOL_NAME_UNIVERSAL_DENYLIST` (reads the module's own export, not a copy). |

**Planted-defect proof.** The pre-fix store-path literal was restored in `makeStoreableName`
(the 13-name hand-written `Set`, plus the per-language consultation removed), `npm run build` was
re-run so `dist/` carried the plant, and the gate was run:

```
$ npx tsx validation/index-integrity/verify-symbol-name-admission.ts
  FAIL: D2 the STORE path agrees with the module … self/javascript: module=true store=false; …
  FAIL: D3 `self` is ADMITTED for javascript (a one-language reservation must not leak)
  FAIL: D3 `program` is ADMITTED for javascript
  FAIL: D3 all SIX offending declarations are STORED — dropped: self, source_file, root, program, me (stored 1 of 6)
  FAIL: D3 MUTANT the CURRENT store path drops NONE of them
SYMBOL-NAME ADMISSION GATE: 11/15 passed   EXIT=1
```

That `stored 1 of 6` reproduces the reviewer's measurement exactly. Restoring the fix and rebuilding
gives **`16/16 passed`, EXIT=0**.

**A gate weakness found while proving it, and fixed.** The first RED run passed the end-to-end half
while failing the unit half — because `bin/bb` executes `dist/cli/index.js`, and a `src/`-level plant
that is not rebuilt is invisible to the CLI. The gate would have silently certified the previous
build. It now asserts **`dist` is newer than every source file it measures** and refuses to run the
end-to-end half against a stale build (naming the changed files), so a source-level regression can
never be masked by an old dist.
