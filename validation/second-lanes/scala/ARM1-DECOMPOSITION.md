# scala ARM 1 — WHAT THE 1,375 "NOT BOUND" ROWS ARE

Criterion 4 baseline reproduced exactly: **DECIDED 17,240 · WRONG 2,473 · 14.345%**, ARM 1
2,010 decided / **1,375 NOT bound** / 1 bound-into-the-wrong-file.

**Verdict: ARM 1 is 100% RESOLVER-SIDE. The analyzer emitted every one of the 1,375 rows with the
correct FQN. Nothing here is fixable in `src/ast/real-scala-analyzer.ts`, and no analyzer change was
made — an analyzer "fix" for this population would be a fabricated row, not a repair.**

Falsifier: `validation/second-lanes/scala/classify-arm1.ts` — GREEN on the store, RED when reverted
(see §5).

---

## 1. The load-bearing test

The oracle scores `arm1Unbound` when the corpus declares `a.b.C` in exactly one file and the store's
row has `target_symbol_id IS NULL`. That one outcome has two very different causes, told apart by a
fact the oracle does not read: **does an `imports` row naming that exact FQN exist at all?**

| class | rows | meaning |
|---|---:|---|
| **ROW EXISTS, exact FQN, UNBOUND** — resolver-side | **1,375** | analyzer did its whole job; a resolution pass never read the row |
| **NO ROW AT ALL** — analyzer-side | **0** | would be fixable in `real-scala-analyzer.ts` |
| **SUM** | **1,375** | matches the oracle's ARM 1 unbound count |

The analyzer-side class is **empty**. Measured, not asserted: the falsifier queries the store for
`(source file, target_external = <exact FQN>, relationship_type='imports')` on every one of the 1,375
rows and finds a match for all of them.

Source file is recovered from the row id, never from a join — scala's imports rows are file-level
(`source_symbol_id` NULL, oracle C1), so every row id has the shape
`<proj>:rel:file:<path>:<target>:imports:<line>`, and the FQN sits inside the id as its own segment.

## 2. The groups, summing to 1,375

By target root:

| root group | rows |
|---|---:|
| `dotty.tools.*` (in-corpus: compiler, tasty, io, languageserver, scaladoc, presentation-compiler) | 1,302 |
| other in-corpus packages (`unsafeNulls`, `tools`, `collection`, `example`, `lib`, `effekt`, `i8847`, …) | 73 |
| **platform-rooted (`scala.`/`java.`/`javax.`/`sun.`)** | **0** |
| **total** | **1,375** |

**Zero of the 1,375 are platform-rooted** — they are not the `scala.*`/`java.*` adjudicated class
(ledger §1.61) and not ARM 3/ARM 4 territory. They are ordinary in-corpus declarations.

By specifier shape:

| shape | rows | note |
|---|---:|---|
| uppercase leaf — a **type** import (`dotty.tools.dotc.core.Contexts`) | 1,145 | |
| lowercase leaf — a **package or member** import (`dotty.tools.dotc.ast.tpd`, `dotty.tools.io`) | 230 | |
| **total** | **1,375** | |

## 3. Why the store cannot bind them — the mechanism, measured

A dotted FQN is not a bare name. The bare-name strategies compare `target_external` against
`brain_symbol.name`; `dotty.tools.dotc.core.Contexts` is never a symbol *name* (the name is
`Contexts`), so no bare-name strategy can match it by construction. The only pass that consumes a
dotted import target is **`resolveDottedTargets`**, and:

```
$ grep -n resolveDottedTargets src/ast/parallel-indexer.ts
157:  resolveDottedTargets,      ← the import
14956:       const dotted = resolveDottedTargets(rawDb as any, projectId, { sourceFileIds })
```

**One call site, on the bounded incremental path. A full index never calls it.** That is defect 2 of
`docs/second-lanes/PROPOSAL-indexer-plumbing.md` verbatim, and this population is its largest
measured instance.

### The hypothesis this decomposition KILLS

The tempting read is "the resolver only binds unambiguous leaves, and these are ambiguous." **False.**
Leaf uniqueness measured against the store:

| leaf declared in | rows |
|---|---:|
| exactly ONE file (strategy 1 would have bound them) | **210** |
| more than one file | 1,151 |
| not in the store at all | 14 |

**The store bound 0 of the 210 unambiguous rows.** Unambiguity is not the missing ingredient — the
pass that reads dotted targets is. A uniqueness-gated fix would move at most 210 rows and would leave
1,165 identical defects in place, which is why the fix is the missing call, not a new gate.

Corroboration from the other side: `dotty.tools.dotc.core.Decorators` — the same package as
`Contexts` — **is** bound (to `compiler/src/dotty/tools/dotc/core/Decorators.scala:Decorators`). So
the store is capable of binding this exact shape; it just reaches some rows and not others, which is
what an unreachable-pass defect looks like rather than a resolution *rule*.

## 4. Handoff: this belongs to the patch, not the analyzer

| class | rows | owner |
|---|---:|---|
| resolver-side (dotted-target pass unreachable on full index) | 1,375 | **defect 2**, `APPLY-ALL-indexer-plumbing.patch` |
| analyzer-side | 0 | — |

Fixing defect 2 is predicted to move this arm materially, and the 210 unambiguous rows give the patch
a falsifiable floor: a working dotted pass that still leaves those 210 unbound is not working.

## 5. The falsifier, and its proven RED

`validation/second-lanes/scala/classify-arm1.ts <brain.db> [arm1-unbound.json]` — exit code is the
verdict.

- **GREEN (exit 0)** on the real store: `1375 emitted-and-unbound · 0 never-emitted · SUM 1375`.
- **RED (exit 1)** when reverted to admit one analyzer-side row: injecting a target the store has no
  row for yields
  `RED: 1 ARM 1 unbound rows have NO store row naming their FQN … "resolver-side" verdict is falsified.`

The RED arm is the document's own claim under test: if the analyzer had genuinely dropped a row, this
file's verdict is wrong and the script says so rather than passing.

Input: `arm1-decompose.ts` is `oracle-scala.ts` with only the ARM 1 offender cap removed and the rows
serialised, so the classification is computed over the oracle's **own** offender set, not a re-derivation.

## 6. Not done, and why

- **No commit.** Write scope honoured.
- **No analyzer change**: the analyzer-side class is empty. Editing `real-scala-analyzer.ts` to make
  these rows bind would either duplicate rows the analyzer already emits or bind them inside the
  analyzer, which is the corpus-fact limitation named in defect 5's own analysis — whether the CORPUS
  declares a dotted FQN is not knowable from one file.
- **`script/index-lock.sh` untouched, no `bb index` run** — every query was `readonly` against a store
  copy.
