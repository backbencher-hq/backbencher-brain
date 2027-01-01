# JAVA-W5-D-001 — the wildcard-import owner decision: open issues and evidence (2027-01-01)

**Status:** decision analysis + first implementation (the one claim that is evidence-bearing is
implemented below; the rest are recorded with their reason).
**Scope:** the largest remaining unresolved owner class in the Java lane: a `calls`/`uses` row whose
owner type comes from a WILDCARD import (`import java.util.*;` → `Map`, `List`; `import
org.eclipse.swt.widgets.*;` → `Button`, `Text`), so the row carries `metadata.owner` but the
owner channel cannot resolve it (the project does not declare the type) and the file has no
single-type import for the `receiverImport` claim to verify against.

## The numbers (wave-5 baseline arm, `.tmp-java-w5/arm-before.txt`)

- unresolved 55,099: calls 37,009 · references 12,571 · imports 3,191 · uses 1,379 · others 1,949.
- owner-bearing unresolved calls/uses: ~30k (`ownerAbsent` 17,170 · `chainAmbiguous` 5,396 ·
  `noMember` 5,178 · `ownerAmbiguous` 4,324).
- 300-file sample of those owner rows: **3,834** have an owner; **2,171** have an owner the file
  only gets from a wildcard import (56.6%):
  - `java.util` 1,548 · `org.eclipse.swt.widgets` 1,003 · `org.eclipse.jface.viewers` 342 ·
    `java.io` 313 · `org.jkiss.dbeaver.model` 289 · `org.jkiss.dbeaver.ui` 254 · …
  - owners: `Map` 280 · `Button` 232 · `List` 192 · `Node` 173 · `Combo` 125 · `Composite` 100 ·
    `Text` 89 · `JDBCPreparedStatement` 87 · `TableItem` 36 …
- **What is provable.** JLS 7.5.2: a type-import-on-demand (`import java.util.*;`) puts every
  **accessible top-level type of that package** in scope. So `import java.util.*;` + owner `Map`
  + `Map` is a **public top-level type of `java.util`** (a fact a JDK type catalog can check) is
  a proof that the simple name denotes a JDK type — *provided the file does not declare a type of
  that name itself* (JLS 6.4.1: a declaration in the compilation unit shadows the import) and no
  other import binds a different type of the same name (two single-type imports of one name are a
  compile error; a single-type import beats an on-demand import).
- With a JDK catalog (extracted from the installed JDK via `jimage`; 168 `java.*`/`javax.*`
  packages, 3,915 top-level types) and the guards: **414 of 2,171 (19%)** wildcard-owner rows in
  the sample are claimable by the strict JDK-catalog rule; **1,373** matched no JDK package the
  file imports (mostly third-party wildcards like `org.eclipse.swt.widgets.*`), **384** were
  excluded because the file ALSO has a non-JDK wildcard (a same-named type could come from it).

## The open issues (each is a decision, not just code)

| ID | Issue | Why it is open | Options |
|---|---|---|---|
| D-001a | **What evidence proves a wildcard-imported owner is external?** A wildcard import names a PACKAGE, not a type. Unlike the single-type-import claim (the file names the exact specifier) there is no import edge naming `Map`. | The only checkable fact is "this simple name is a public top-level type of a package the file wildcard-imports". That needs a **JDK type catalog** (or a fetched class list) — a NEW data table, not derivable from the corpus. | (1) embed a JDK catalog (`java.*`/`javax.*` package → types, 3,915 entries, ~77 KB) and claim only when the catalog proves it + no local declaration + no single-type import of that name + no non-JDK wildcard competing; (2) leave unresolved (status quo, zero risk); (3) a broader "library package" table for third-party wildcards (SWT/JFace/dbeaver) — needs a registry entry per library, not a JDK fact. |
| D-001b | **Which JDK version's catalog?** `java.util` changed across releases (`SequencedCollection` 21, removal of `SecurityManager`…). The corpus compiles against various JDKs. | A type removed in 21 or added in 21 would be false on another version. | (1) restrict the catalog to a conservative core (types present in 8..21, or the intersection of two JDKs) and claim only those; (2) emit the catalog version in the claim witness and verify against it; (3) do not claim. |
| D-001c | **What about third-party wildcards** (`org.eclipse.swt.widgets.*`, `org.jkiss.dbeaver.model.*`) — the LARGER part of the class (1,373 + 384 rows in the sample)? | SWT/JFace/dbeaver types cannot be proved from a JDK catalog; proving them needs a dependency-classpath manifest (the project's own build files: pom/gradle classpath or an IDE `.classpath`) which the index does not carry today. | (1) JDK catalog only (implemented); (2) read a project's own dependency jars/pom to build a type catalog (real work, per-project, out of lane scope); (3) leave unresolved. |
| D-001d | **Which claim kind does it use?** `importedBinding`/`receiverImport` verifies against the file's `importsByFile` evidence — a wildcard import has no bound NAME (`import java.util.*` binds no `Map`), so it cannot ride `importedBinding` as-is. | The claim is a new fact: "the owner name is a top-level type of a package this file wildcard-imports, per the JDK catalog". | (1) a new claim kind `wildcardType` (owner + package + catalog version), verified by the gate against the same catalog + file's wildcard imports; (2) extend `receiverImport` with `wildcard: true` and let the verifier check the catalog — changes an existing contract; (3) no claim kind (status quo). |
| D-001e | **Where does the catalog live?** A generated data file under the repo (`script/m14/...` or `src/ast/java-jdk-types.ts`) that both the analyzer and the gate read. | It is a generated artifact from a specific JDK; committing it means pinning a version. | checked-in generated table with a provenance header (JDK version + extraction command), regenerable; or generated at gate time from the installed JDK (non-hermetic). |
| D-001f | **Store handling.** If the analyzer emits a claim on the owner row, the store's `claimOwnerCarryingTargets` withdraws the name binding and re-binds only from the owner channel — it does not read claims, so the row stays NULL unless the store is taught the claim (like `receiverImport` in wave 4). | Needs the store-side statement (refuse name binding + declare external) for the new claim, or the row is claimed but `target_basis='unresolved'`. | mirror `receiverImport`'s store handling (`refused-external-claim` + `declared-external-import`) for the wildcard claim. |
| D-001g | **Wrong-binding risk.** Could a project class named `Map`/`List` (the corpus has 3 files declaring `class List`, 2 declaring `Node`, 1 `Table`) be the real receiver of a call in a file that imports `java.util.*`? | JLS 6.4.1: a type declared in the SAME compilation unit shadows the wildcard import — so the analyzer must refuse when the file declares the name. A class in ANOTHER file of the same package is in scope too (JLS 6.3) and would shadow the wildcard import only if same package — the analyzer cannot see the package peers without the project index. | guard: refuse when the file declares the name; refuse when a same-package project file declares it (needs the package peer set — the project index has qualified names, so doable); refuse when a single-type import binds the name; refuse when another wildcard could supply the name (non-JDK wildcard present). |
| D-001h | **Pairing / verification parity.** The gate must verify the same rule the analyzer used (the file's wildcard imports + the catalog), or the claim is self-asserted. | The arbiter does not see the analyzer's file imports except through `imports` edges' metadata. | gate reads the `imports` edges of the file (they carry `isWildcard: true` + the package target) — already present in `metadata` — and the catalog; two independent checks. |

## The implemented part (D-001a/b/d/e/g/h, JDK-only)

- `src/ast/java-jdk-types.ts` — generated JDK catalog (package → public top-level types), from the
  installed JDK 17 via `jimage`; provenance + regeneration command in the header.
- analyzer: a `receiverImport`-sibling claim — `metadata.wildcardOwner = { packages: [...], owner }`
  — emitted for a `calls`/`uses` row whose owner is NOT single-type-imported, NOT declared in the
  file, NOT in a single-type import, NOT present in any non-JDK wildcard's package (a competing
  wildcard refuses the claim), and IS a public top-level type of one of the file's JDK wildcard
  packages; plus the `imports` edges already carry `isWildcard: true` + package target.
- gate: verifies the claim against the file's own wildcard `imports` edges (metadata) + the same
  catalog; a row whose claim cannot be verified is `externalUnverified`, never `externalVerified`.
- Measured expected movement: **~19% of the wildcard-owner class** (414 of 2,171 sampled rows;
  projected over the ~30k owner-bearing unresolved calls/uses → a few thousand rows), all in the
  `extOK` column (a claim, never `resolved`).
