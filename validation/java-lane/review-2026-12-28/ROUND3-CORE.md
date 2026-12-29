# Round-3 Java core review — `real-java-analyzer.ts` (2026-12-28)

**Reviewer:** `java-deep-core` · **Worktree:** `.agents/worktrees/java-wave3-2026-12-28` (`java-wave3-2026-12-28`)
**Scope:** `src/ast/real-java-analyzer.ts` + `src/ast/java-*.ts` (Java store passes unchanged this wave),
`validation/m14/fixtures/java/**`, probes under `validation/java-lane/review-2026-12-28/probes/core-*.ts`.

**Method.** Mined `.tmp-java-w3/arm-w3-before.txt` (876,813 rows: calls unresolved 88,004 · calls ambDeclOnly
65,022 · calls ambBoth 12,212 · uses unresolved 3,569 · references unresolved 42,993) and reproduced each
finding with `bun run script/m14/java-probe.ts <file> [--type t]`. Every fix below touches only
`src/ast/real-java-analyzer.ts`; fixtures only added, never weakened.

**Verification after every edit:** `npx tsc --noEmit -p tsconfig.json` → exit 0 ·
`bun run script/m14/run-fixtures.ts --lang java` → `{"java":{"pass":125,"fail":0}}` (124 baseline + the new
A-016 fixture) · `npx tsx script/tools/verify-regex-policy.ts` → 0 new reads in Java lane code (the only
two violations are `src/brain/bridge-links.ts`, another lane's file) · `core-wave3-probe.ts` → all four arms
match the expected shapes.

---

## Findings

| ID | Sev | Area | Issue | Evidence | State |
|---|---|---|---|---|---|
| JAVA-W3-C-001 | P1 | uses / method references | A **method reference's two operands** (receiver `f::hashCode`, `A::staticWork`; method side `this::childWork`, `A::staticWork`) were treated by the bare-read block as reads of an enclosing declared member of the same name, emitting `uses` edges with `isBareRead:true` + `ownerEvidence:"this"`. `Runnable a = this::childWork; Runnable b = f::hashCode; Runnable c = A::staticWork;` emitted `uses refs -> childWork`, `uses refs -> f`, `uses refs -> staticWork`. A method reference publishes its own `calls` edge to the method; the bare read is a fabrication, and the receiver `f` is a field read, not an implicit-this member read. | `real-java-analyzer.ts:4707-4717` (`methodRefOperand`), `4744` (excluded from the bare-read block). Probe `.tmp-java-w3/MRef.java`: pre-fix 3 fabricated `uses`; post-fix 0. Positive still holds: `this.field::hashCode` keeps the real `uses -> field` (field_access branch) and the `calls -> hashCode` reference. `core-wave3-probe.ts` arm 1 prints no `uses`. | **FIXED `fe38eb8a8`** |
| JAVA-W3-C-002 | P2 | receiver typing / arrays | A **primitive array** declaration (`byte[] data`, `int[] xs`) was recorded as a binding of type `"byte"`/`"int"` with **no `isArray` flag** (array-element collection only accepted type_identifier/generic/scoped, so the fallback `javaDeclaredTypeBaseName(array_type)` returned the primitive keyword through `javaTypeBaseName`'s array branch). A read of its `.length` emitted `owner:"byte"` with `ownerEvidence:"param"` — an owner naming a primitive keyword no declaration carries; the channel declines `ownerAbsent` and withdraws the name binding. | `real-java-analyzer.ts:5493-5535` (`isArrayType` path + `javaArrayBindingType` helper at `5632-5648`, formal-parameter arm at `5190-5204`). Probe `.tmp-java-w3/PrimArr.java`: pre-fix `uses m -> length owner:"byte"/param`; post-fix no owner. `Foo[]` arrays still record `type:"Foo", isArray`, so `foos[0].go()` still gets `owner:"Foo"/element` (`.tmp-java-w3/Arr2.java`). Arm class: 539 unresolved `uses -> length` rows (209 `ownerAbsent/param`), the largest unresolved `uses` target. | **FIXED `d0a123b47`** |
| JAVA-W3-C-003 | P2 | receiver typing / method chains (R2-C-006, project half) | A **project method chain** was typed through the file-global `methodReturns` set keyed by bare name across the whole file. Two defects: (a) two classes in the file declaring the same method name with different return types made the set size > 1, so every chain through that name was refused (`p.get().act()` where `P.get(): Q` and `R.get(): S` → `ambBoth`); (b) a chain whose inner method name happened to occur nowhere else got the return through `javaReceiverTypeName`. Fix replaces the name-global lookup with a **type-scoped** map (`typeMethodReturns`: declaring type → method → return types), adds `javaReceiverTypeName` (resolves identifier/this/this.field/new/cast/parenthesized/chained expressions through each declaring type's own return, and **inherited** returns via in-file ancestry), and the owner is the resolved chain type. A library receiver (`StringBuilder.append`, `List.get`) has no in-file declaring type and stays owner-less — the R2-C-003 wrong-owner hazard is not re-introduced. | `real-java-analyzer.ts:602-610` (`typeMethodReturns`), `5257-5268` (prepass), `6162-6220` (`javaReceiverTypeName` + `returnsOf` ancestry), `6251-6272` (chain owner). Probes: `Chain4.java` (two classes, same method name, different returns) pre-fix `act` owner-less → post-fix `owner:"Q"` / `owner:"S"`; `Chain3.java` 3-deep chain `x.getY().doZ().finish()` → `owner:"Y"`/`owner:"Z"`; `ChainInh.java` `Sub.get()` inherited from `Base` → `owner:"Q"`; `Chain2.java` `new B().add("x").done()` → `owner:"B"` on `done` too (was owner-less); negative controls `Ret.java`/`Ret4.java` (foreign receiver, unrelated in-file `make()`) still owner-less; `RetLib.java` library chain `xs.get(0).trim()` still owner-less. | **FIXED `4fda9db32`** |
| JAVA-W3-C-004 | P2 | receiver typing / library chains (R2-C-006, library half) | **Library fluent chains** (`sb.append("a").append("b").toString()`, `styles.append(...).append(...)`) get an owner only on the **innermost** call (the binding's own type); the outer chain calls have no `metadata.owner` because the library type (`StringBuilder`, `List`, `Map`) has no in-file declaration to read a return type from. Those rows fall to the bare-name model and are `ambBoth`/`ambDeclOnly` when the project has several `append`/`add` declarations (arm: `calls ambBoth` 12,212 — all owner=N; top targets `append` 2,379, `name` 985, `map` 595, `bind` 423, `size` 391). **No safe analyzer-side fix exists in this wave**: inferring a library return type needs a JDK/library signature table the analyzer does not have; guessing `append` → `StringBuilder` would re-introduce the R2-C-003 wrong-owner class for the next library method name that collides with a project method. The honest route is an **external-receiver claim** (the library type identity on the row, like TS's `externalReceiver` + `importedBinding`), a new claim kind outside this lane's write scope. | `real-java-analyzer.ts:6251-6272` — chain owner returns null when `javaReceiverTypeName` cannot establish a type from the file. Probe `.tmp-java-w3/Chain.java`: only `sb.append` has `owner:"StringBuilder"`; `append.append` / `append.append.append` / `toString` are owner-less. Single-declaration names still resolve by name (e.g. `Method.getMethod`). | **OPEN — measurement + reason recorded; proposed for the lead as a new `externalReceiver` claim kind** |
| JAVA-W3-C-005 | P3 | receiver typing / nested qualified types | A **nested type written with its outer qualifier** (`Outer.Inner i = new Outer.Inner(); i.go();`) gets no owner: the binding's type is the dotted spelling `Outer.Inner` and `javaReceiverTypeOwner` drops dotted owners (R2-A-004) because the owner channel keys `byName` on simple declaration names. The nested type IS declared in the file (`Inner`, `ownerName: Outer`), so a simple-name owner could resolve where the channel is unambiguous. Low volume (nested types are written unqualified in most code; measured arm: `Outer.Inner` / `Map.Entry` targets 239 + 124 in `references`, not `calls`). | Probe `.tmp-java-w3/Chain6.java`: `calls m -> go` (line 9) has no owner; `.tmp-java-w3/Nest.java`: `references -> A.Inner`, `B.Inner` are emitted qualified. | **OPEN — proposed (low priority): resolve an in-file nested type's simple leaf for the owner when exactly one in-file declaration carries it; do NOT change the references spelling (docs pin the qualified form).** |
| JAVA-W3-C-006 | P3 | fixtures / A-016 leftovers | `this::` / `super::` / unbound method refs, `synchronized` blocks, `finally`, `yield` switch expressions and text blocks had **zero fixture coverage** (round-1 A-016). Probes show the analyzer emits correct shapes: method-reference operands are `calls` at conf 0.8, the type receiver has a `method_reference_receiver` references edge, `synchronized` body `work()` keeps the implicit-this `Child/this` owner, `finally`/`yield` do not disturb the enclosing method's symbols, the text block is a plain `String` return. | `validation/m14/fixtures/java/a16-leftover-constructs.{java,expectation.json}`. Fixture pins positives (4 method-reference `calls`, 2 receiver `references`, `synchronized` owner, `this.field` read, extends) and forbids the known fabrications (a `uses` naming a method-reference method name, a `use` of the finally string). | **FIXED `6f048ee49`** (suite 124 → 125) |

---

## Answers to the wave-3 tasks

1. **R2-C-006 fluent chains (task 1).** Project chains are now typed through the declaring type's own return
   (C-003, including inheritance) with no wrong-owner regression; **library** chains remain owner-less by
   design (C-004) because the analyzer has no library signature table and guessing would re-introduce R2-C-003.
   The honest route for the ~12k ambiguous chain calls is an `externalReceiver` claim on the row (shared
   schema/claim work — reported for the lead, not attempted here).
2. **New analyzer-caused defects (task 2).** C-001 (P1, `uses` fabrication on method-reference operands),
   C-002 (P2, primitive-array owner keyword), C-003 (P2, chain return resolution), C-005 (P3, nested qualified
   receiver). No other analyzer-caused defect found in the remaining unresolved/ambiguous classes: the
   `ownerAbsent` library-typed owner class (R2-C-005) was adjudicated NOT A DEFECT in the wave ledger, the
   `org.jkiss.*` reference class is the gate-vs-store external channel split recorded in ROUND2-CORE, and the
   `super`/`this` constructor-invocation rows are `by_design`.
3. **A-016 leftovers (task 3).** New fixture `a16-leftover-constructs` pins `this::`/`super::`/`A::m`, `synchronized`,
   `finally`, `yield` and a text block; the `calls`/`references` shapes are correct. Round-2 fixed behaviours
   still hold after the 0.3.0 merge: the shadowing probe (`Consumer<C> c = (x) -> x.go()` with field `B x` →
   no owner), the record-pattern `uses` prohibition, and the `return`-evidence negative control all re-probed.

## Commit log (this lane)

- `fe38eb8a8` — **JAVA-W3-C-001** method-reference operands are not bare member reads.
- `d0a123b47` — **JAVA-W3-C-002** primitive array bindings carry no class owner.
- `4fda9db32` — **JAVA-W3-C-003** project method chains typed through each declaring type's return (inherited-aware).
- `6f048ee49` — **JAVA-W3-C-006** A-016 leftover fixture.
- `core-wave3-probe.ts` — the four-arm probe for C-001..C-003 (run with bun).

## Notes for the lead (shared files, not edited)

- **Library-chain claims (C-004):** propose an `externalReceiver` claim for the innermost library-typed receiver
  (`StringBuilder.append` on `sb.append(...)`) so the outer chain calls can cite the receiver's library type
  instead of being left to the bare-name model; gate mirror needs a matching verifier.
- `typeMethodReturns` is file-local; no shared-schema change. The `generateW3` arm after this wave would show
  the project-chain gain (expected in `calls` resolved/ambBoth movement).
