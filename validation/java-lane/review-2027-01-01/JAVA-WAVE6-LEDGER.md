# Java analyzer — WAVE-6 ledger (2027-01-01)

**Branch:** `java-wave6-2027-01-01` · **Worktree:** `.agents/worktrees/java-wave6-2027-01-01`
**Base:** `main` at `d6773242e` (after the wave-5 merge; fixtures 130 after this wave).

**Mission:** the wildcard-import owner decision (`WILDCARD-OWNER-DESIGN.md`, JAVA-W5-D-001):
decide what evidence can honestly resolve a receiver whose type comes from a type-import-on-demand
(`import java.util.*` → `Map`, `List`) and implement the evidence-bearing part.

## The decision (see `validation/java-lane/review-2026-12-31/WILDCARD-OWNER-DESIGN.md`)

`import java.util.*;` names a PACKAGE, not a type: no `imports` edge binds `Map`, so the
receiver-import claim (`receiverImport`, verified against the file's `importedBindings` evidence)
has nothing to verify against. The one checkable fact is JLS 7.5.2: a type-import-on-demand brings
every accessible TOP-LEVEL type of the package into scope — so `import java.util.*` + a `Map` that
a JDK type catalog lists under `java.util` proves the owner is the JDK type, provided the file
does not itself declare a type of that name (JLS 6.4.1), no single-type import binds it, and no
non-JDK wildcard competes for the name.

## Implemented (JAVA-W6-D-001)

- `src/ast/java-jdk-types.ts` — the JDK catalog: 168 `java.*`/`javax.*` packages, 3,915 public
  top-level types, generated from the installed OpenJDK 17 (`jimage extract`, provenance and
  regeneration command in the header). `jdkPackageDeclares(pkg, name)`.
- `real-java-analyzer.ts` — `JavaReceiverTypeIndex.wildcardPackages` records the file's
  non-static on-demand imports (`import java.util.*` → `java.util`); `attachJavaWildcardOwnerClaims`
  emits `metadata.wildcardOwner = { owner, packages }` (+ `wildcardOwnerPackages`) on `calls`
  (dotted receiver) / `uses` (field access) rows whose owner is a public top-level type of one of
  the file's JDK wildcard packages and passes the fail-closed guards: complete project index · owner
  is a plain identifier · not declared in this file · not single-type imported · not declared
  anywhere in the complete project index · no non-JDK wildcard in the file · target is a plain
  identifier ≠ owner.
- `script/m14/incoming-rule.ts` — new claim kind `wildcardOwner` + `verifyWildcardOwnerClaim`:
  the file must wildcard-import EVERY package the claim lists (the gate's own evidence map, built
  from the run's `imports` edges with `isWildcard: true`), the owner/target must be plain
  identifiers distinct from one another; rides the binding family (`bindingVerified`), readable
  only at `decls === 0`, so it never displaces a declaration answer.
- `script/m14/incoming-gate.ts` — builds `wildcardImportsByFile` from the run's own wildcard
  `imports` edges and attaches it to `ProjectFacts`; three self-test control arms (verified · wrong
  package refuted · no evidence unverified) and the routing control.
- Fixture `java/wildcardownerproject/WildcardOwner` (suite 129 → **130**).

## Verified

- `java-probe.ts` + an indexed store probe (`import java.util.*; List xs; xs.add("a")`): the `calls`
  row carries `wildcardOwner {owner:"List", packages:["java.util"]}`; the gate reads it
  `bindingVerified`; the negative case (a same-package `Map` class declared in the file's project)
  resolves to the project symbol and carries NO claim; a 2-file project with `org.other.Thing`
  wildcard-imported gives no claim for a non-JDK owner.
- `npx tsc --noEmit` 0 · fixtures 130/130 · bridge-contract 58/58 · bridge-langs 81/81 ·
  resolution-fixes 48/48 · regex policy PASS · gate self-test PASS.

## Scope of the movement

The claim is JDK-only and conservative by design: on a 300-file sample of the wave-5 baseline the
strict JDK-catalog rule (with the guards) covers **414 of 2,171** wildcard-owner rows (19%); the
larger part of the class — third-party wildcards (`org.eclipse.swt.widgets.*`, `org.jkiss.dbeaver.*`,
`org.eclipse.jface.*`) — needs a per-project dependency/classpath catalog, which is D-001c and not
in this wave (a project has no such manifest in the index today).


## The `decls === 0` guard was wrong (found by the first whole-population arm)

The first full arm (`.tmp-java-w6/arm.txt`): 3,668 rows carried `wildcardOwner` but still read
`unresolved`. Cause: my claim branch was gated on `decls === 0` (copied from `ownerMemberAbsent`),
but the receiver-import claim it mirrors (`importedBinding`) is NOT gated on decls — the file-scoped
binding occupies its name, so a project declaration sharing the TARGET's name (`size`, `add`, `put`
are declared everywhere) is not the target of this row. Fixed in `519b032dc`: the `wildcardOwner`
claim is the SOLE AUTHORITY for its edges (like `importedBinding`).

Measured on the clojure repo arm after the fix: `bindingVerified` 1,100 → **1,322** (+229),
`unresolved` 1,514 → **1,287** (−227), `wildcardOwner channel: 229 rows` (self-test PASS).
The fresh whole-population after-arm (`.tmp-java-w6/arm-after.txt`) is running; numbers appended
below when it lands.

Confidence note on this claim (the honest limit): it proves the receiver is a JDK type from a
wildcard import (JLS 7.5.2 + the JDK catalog + no local/shadowing declaration + no competing
non-JDK wildcard). It does NOT prove the member EXISTS on that JDK type (the row is a `calls`/`uses`
member leaf; the catalog has types, not members) — the claim states the RECEIVER's origin, not that
the method exists. That is the same level of statement a `receiverImport` claim makes.
