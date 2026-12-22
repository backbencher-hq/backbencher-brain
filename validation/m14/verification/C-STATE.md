# C — LANE STATE

Written 2026-12-04 on branch `main`, HEAD `bf199c0b0` + the correction below.
Everything here is re-derivable from **tracked files alone**; every number names the artifact that
carries it and the command that re-measures it. Nothing lives only in a chat log.

`docs/analyzers/c.md:575` cited `C-STATE.md` §3 for the export-marker fixture class **before this file
existed** — a citation to a document that was never written. That is the provenance defect this file
exists to close, and §3 below is the section it pointed at.

---

## 1. Population

```
BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories   (199 repos)
admitted: .c + .h, extensions c,h  (the router's ONE table; the declaration's own `meta.population`)
population: parsed=20824/20824 admitted=20824 exts=c,h index=no
measuredEdges: 1,572,278   (meta.measuredEdges)
```

The lane's admitted extension set is **`c,h`** — `.h` is shared with the C++ lane, so a run must use
exactly `'c,h'` and no other spelling. The declaration is `index=no`: the analyzer sees one file at a
time and the arbiter holds the project.

**There is no whole-population gate log for C in the tree.** The brief for this pass named "7 usable
logs matching `validation/m14/measurements/c*`"; those seven are
`clean-gate-2026-11-29.txt` (a `clean` lane run, no `population:` line at all), five
`clojure-gate-*.txt` and `css-arm-r100.txt`. **`kind-block.mjs` REFUSES all seven for C** — the
`clean` log for having no population, the other six because their `incoming gate — <lang>` header names
another lane. The declaration was derived by `script/m14/sliced-declaration.ts` from **80 disjoint
slices** (`meta.instrument`), and those slice files are not in the tree. ⇒ **any count in this lane is
currently sourced from the declaration's own committed measurement, not from a log a reader can re-run
in place.** That is a real limitation and it is stated rather than papered over.

## 2. Clause 6 — all 14 kinds answered for

```
$ node script/m14/kind-audit.mjs | grep '^c '
c               13       1       0        <- prod, notExp, SILENT   (was 10 / 0 / 4)
$ node script/m14/kind-audit.mjs | tail -3
ANSWERED ALL 14 (silent about none): 10 of 50   (8 at the time of this lane's change; other lanes landed after)
```

| kind | edges | ruling |
| --- | ---: | --- |
| calls | 595,194 | count |
| contains | 527,917 | count |
| uses | 266,902 | count |
| references | 102,995 | count |
| imports | 41,796 | count |
| part_of | 18,871 | count |
| exports | 6,548 | count |
| extends | 6,138 | count |
| overrides | 4,763 | count |
| implements | 584 | count |
| instantiates | 570 | count |
| decorates | 0 | `produced` — expressible, NOT produced (§2.2) |
| mixes_in | 0 | `produced` — expressible, NOT produced (§2.2) |
| renders | 0 | `notExpressible`, **UNREFUTED** (§2.2) |

The four "silences" had **three different causes**. Only one was a language fact.

### 2.1 `contains` was never a production gap — it was never *stated*

527,917 edges, the largest kind in the lane, and no entry in `causeRulings`. Clause 6 read it as
unanswered, correctly. Sourced after checking the declaration's arithmetic: all 14 per-type closures
satisfy `edges = resolved + external + ambiguous + otherUnresolved + unclassed`, and the fleet identity
holds exactly — `1,572,278 = 1,113,582 + 39,784 + 179,410 + 239,502 + 0`. The artifact's summary field
`closure.otherUnresolved` reads 239,500 against the summed 239,502 (a 2-edge difference in the
summary), which is why the **per-type rows** were sourced, not the summary.

### 2.2 The grammar decided two of the three zeros, and refuted the obvious ruling

Both `c.md` and the pass brief propose a blanket `notExpressible` for `decorates` and `mixes_in`.
**C's own grammar refutes both.** Measured over `getParser("c").language` — **326 node types**:

| kind | refuter | matching node names |
| --- | --- | --- |
| `renders` | **false** | — (0 candidates) |
| `decorates` | **true** | `attribute_specifier`, `attribute_declaration`, `attributed_declarator`, `attributed_statement`, `preproc_directive`, `__attribute__`, … (10) |
| `mixes_in` | **true** | `#include`, `preproc_include`, `preproc_include_token2` (3) |

A raw parse of a file carrying `__attribute__((noreturn))` + `__declspec(dllexport)` yields
`attribute_specifier=2, ms_declspec_modifier=1, __attribute__=2`. **C is not incapable of decoration in
the grammar's terms**, so `notExpressible` for `decorates` is false.

- **`decorates` = producer gap.** `grep -c 'RelationshipType.Decorates' src/ast/real-c-analyzer.ts` = **0**.
  Attributes are consumed only to *suppress* false call edges (`ATTRIBUTE_NODES`, `real-c-analyzer.ts:337`)
  and for export detection — never published as a decoration.
- **`mixes_in` = producer state, and the reason is the narrow claim.** `#include` is **file inclusion**
  (a textual splice before any type is formed); a mixin contributes **members into a type's method
  resolution**. Those nodes are already emitted as `imports` (41,796 measured).
- **`renders` = `notExpressible`, UNREFUTED.** No template language, component tree or markup sink;
  `#include` splices text at compile time and emits `imports`.

**The distinction that matters:** *"the grammar can hold it and our producer never writes it"*
(`count: 0` + `produced`) is a **different state** from *"the language cannot say it"*
(`notExpressible`). Collapsing them is what clause 6 exists to prevent, and for `decorates` the
collapse would also have been **false**.

### 2.3 Verified by execution, both directions

```
node script/m14/kind-audit.mjs | grep '^c '   ->  c  13  1  0        (silent was 4)
gate --repo=jq                                 ->  clause 6 ok
CONTROL A  contains=999999, population set to MATCH the run
   -> cause "contains" states count 999999, but this run MEASURED 633    -> clause 6 FAIL
CONTROL B  decorates declared notExpressible
   -> cause "decorates" is declared NOT EXPRESSIBLE, but this language's OWN GRAMMAR carries a
      candidate node for it                                            -> clause 6 FAIL
```

⚠ **Control A was VACUOUS on its first attempt.** Planting a wrong count on a slice whose population
differs from the declared one leaves clause 6 reading `ok` — correctly, because R114c gates the
comparison on population match, so the plant was never examined. **A green light that could not have
gone red is not evidence.** Control A counts only because the declared population was set to the
slice's own fingerprint.

## 3. Fixtures (the section `docs/analyzers/c.md:575` cited before this file existed)

```
$ npx tsx script/m14/run-fixtures.ts --lang c
summary: {"c":{"pass":63,"fail":0}}
fixture baseline gate: no regressions
```

**63 pass / 0 fail.** The three export-marker fixtures that page listed as still failing —
`export-linkage-marker-989`, `export-marker-class-965`, `exports-attribute-989` — **now PASS**, each
verified individually. The "44 pass / 3 fail" figure was stale; `c.md` is corrected to point here.

## 4. What this does NOT claim

- **Clause 6 audits declarations, not truth.** It asks whether each kind is answered for, never whether
  the answer is right. `kind-audit.mjs`'s own header says so.
- **The refuter can refute, never prove.** `renders` is **UNREFUTED**, not proven inexpressible.
- **Clause 3 is still FAILING and this pass did not move it.** On a 77-file `jq` slice: clause 1 FAIL
  (4,820 ambiguous/unresolved of 15,026 edges), clause 3 FAIL (`zero rulings over a 4,820-edge
  residual` — the run's population is not the declared one, so the lane's whole-population rulings
  cannot be checked there; R114c is explicit that a slice is not evidence against a whole-population
  claim in either direction). BOOM conditions 1 and 2 (fixtures, mutants) are green; **3 and 4 are not
  established by this pass.**
- **No whole-population C log exists in the tree** (§1), so a reader cannot re-run the counts in place.
  Producing one is the remaining work, and it needs the arm token. **The command the brief named for it
  cannot produce one** — see §5.

## 5. The whole-population arm, and two instrument defects found trying to run it

The population is **23,467 `.c`/`.h` files across 50 repositories** (`git ls-files` per checkout,
`.c,.h`, the router's one table). `zig` alone is **13,806** of them (59%), `pb-grpc` 2,655, `otp` 1,067.

### 5.1 `chunked-incoming.cjs` cannot feed `kind-block.mjs` — the brief's substitution is unsound

The brief offers `node script/m14/chunked-incoming.cjs c 'c,h' --json` as the way to take a fresh
whole-population run. **It emits JSON aggregates and never a gate log**: its single `console.log` is
`{instrument, lang, ext, repos, measured, unmeasured, failed, totals, perRepo}` — there is no `TABLE 1`
header and no top-level `population:` line, which are exactly the two things `kind-block.mjs` REFUSES
without (exit 1 and exit 5). So that command can measure, but its output can never source a clause-6
block. The instrument that DOES feed `kind-block.mjs` is the gate itself, in disjoint `--offset` chunks:

```
export BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories
npx tsx script/m14/incoming-gate.ts c 'c,h' 2000 --offset=0 --repo=zig
```

Verified by execution: that command produced `validation/m14/measurements/c-arm/zig-0000-2000.txt`
(22,843 B, `population: 2000 parsed of 2000 sampled … CHUNK`) and `kind-block.mjs` reads it.

### 5.2 The arm is not finishable inside one turn, and the progress is kept

A 788-file repo took **2m08s**; a 2,000-file zig chunk fits with room. The **13,806-file zig repo needs
seven such chunks**, and each background runner was **reaped at turn end** (measured three times: the
`chunked-incoming` run left a **0-byte** `run1.json`, the repo loop stopped after 12 small repos /
49 files covered, and the largest-repo-first loop stopped with `zig.txt` still 0 B). Per the standing
rule, **a 0-byte log under exit 0 is UNMEASURED and was never read as a zero** — those artifacts were
deleted rather than committed.

Kept: **`validation/m14/measurements/c-arm/zig-0000-2000.txt`**, one real disjoint chunk (2,000 files,
`kind-block.mjs` reads it).

⚠ **AND TWO SLICE FILES WERE PRODUCED AND THEN DESTROYED BY ME.** A background arm finished with
`ok zig 26365B` and `ok pb-grpc 17823B` and was cut off on `otp`; while clearing what I believed were
stale artifacts I ran `rm -rf validation/m14/measurements/c-arm`, which removed both along with the
directory. They were never tracked and are **not recoverable**. The loss is not material to this
pass — condition 6 does not depend on them, and the arm was killed on instruction — but it is recorded
because an artifact deleted by the lane that produced it is exactly the kind of quiet disappearance
this programme keeps finding, and the honest record is that they existed and are gone.

**Price to close §1: ~7 more zig chunks + 49 smaller repos ≈ 45–60 minutes of arm time, resumable by
`--offset`, and it needs the arm token held across that window.**

### 5.3 R105's prune has an unhandled branch — it cannot clear a head that never had a daemon

The queue was blocked for this whole pass by a head of `javascript` with **no `javascript` process
anywhere** and **no `.tmp-lead/arm-token.daemon-javascript` file**. R105 added the prune, but its
condition is `if [ -f "$head_beat" ]` (`script/m14/arm-token.sh:334`) — a head that never started a
beat daemon has **no beat file at all**, so the prune block is skipped entirely and the head is
unconditional. That is R105's own defect surviving in the one branch it did not cover: a lane queued
but never granted never wrote a beat.

Proven both directions by execution, without editing the queue:

```
head has a STALE beat file   -> "pruning the DEAD QUEUE HEAD 'javascript' … 7200s old"  -> pruned, take succeeds
head has NO beat file        -> take REFUSES "not at the head" forever                  -> wall
```

**Fix (not made here — `arm-token.sh` is shared and the Lead owns it):** the prune should treat a
missing beat file like a stale one, e.g. `if [ ! -f "$head_beat" ] || [ "$head_age" -gt … ]`, so a head
that never beat is reclaimable by the same TTL rule. I did not hand-edit the queue or the script.
