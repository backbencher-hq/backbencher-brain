# JAVA — THE 9 `errorprone` ROWS: WHICH OF THE TWO POSSIBILITIES

Read-only measurement, 2026-12-15. Store idle (WAL 0 bytes, no `.index.lock`, mtime unchanged).
Corpus read from `.corpus2/guava` via the absolute `path` column in `brain_file`.

---

## THE ANSWER: possibility (2) — the files genuinely contain no import

**All nine `package-info.java` files are exactly 2 lines and contain no `import` clause.** Every one
reads:

```java
@com.google.errorprone.annotations.CheckReturnValue
package com.google.common.collect.testing;      // (or .features / .google / .suites / .testers)
```

The annotation is written **fully qualified**, so the source never needs an import. This is legal and
common Java: `package-info.java` carries package-scope annotations, and a fully-qualified annotation
name requires no import line.

| file | bytes | lines | has `import`? |
|---|---:|---:|---|
| `guava-testlib/.../collect/testing/package-info.java` | 95 | 2 | **no** |
| `.../collect/testing/features/package-info.java` | 104 | 2 | **no** |
| `.../collect/testing/google/package-info.java` | 102 | 2 | **no** |
| `.../collect/testing/suites/package-info.java` | 102 | 2 | **no** |
| `.../collect/testing/testers/package-info.java` | 103 | 2 | **no** |
| × the same four again under `android/` | 95–104 | 2 | **no** |

**So the store's 0 `brain_import` rows for these nine is CORRECT, not a defect.** The analyzer did not
fail to extract anything: there was nothing to extract.

## Proof it is (2) and not (1) — the CONTRAST CASE in the same corpus

Guava also ships `package-info.java` files that **do** have imports, and they behave exactly as they
should:

```
guava-testlib/src/com/google/common/testing/package-info.java   (907 bytes, 26 lines)
```

```java
...
@CheckReturnValue
@NullMarked
package com.google.common.testing;

import com.google.errorprone.annotations.CheckReturnValue;   // line 25
import org.jspecify.annotations.NullMarked;                 // line 26
```

**Measured:**
- `brain_import` holds **2 rows** for this file (lines 25, 26) — the analyzer DOES read imports from
  `package-info.java`.
- The corresponding annotation rows for this file are already `isExternalTarget = 1` (claimed) —
  they are **not** in the GAP.

**This is the discriminator.** If the analyzer did not extract annotations from `package-info.java`
(possibility 1), the 26-line file's annotations would also be unclaimed. They are claimed. And the
9 rows' own existence — emitted as `relationshipType: "annotation"` with
`annotatedKind: "package_declaration"` — proves extraction worked on the nine as well.

**Possibility (1) is refuted. There is no analyzer emission gap here.**

## Why the 9 nonetheless sit in the GAP — and it is NOT the reason I gave last round

My previous note said the proof "cannot be stated" because there is no import evidence. That is true
but incomplete, and the complete reason is more useful:

**These 9 rows are excluded from the external-claim branch by a KIND list, not by a missing proof.**
`java-external-declaration.ts` claims an external target only when the row's
`metadata.relationshipType` is in `IMPORT_KINDS` — and `annotation` is not in that set. Measured: the
precise project-declaration rule already proves all nine external —

| test on `com.google.errorprone.annotations.CheckReturnValue` | result |
|---|---|
| its own package `com.google.errorprone.annotations` declared by the project? | **no** |
| any prefix a project TYPE? (`com.google`, `com.google.errorprone`, `com.google.errorprone.annotations`) | **all no** |

So the narrowed rule I shipped last round WOULD declare all 9 external if the kind were admitted.

**I am still not writing it, and the reason is now sharper than "no import evidence":** widening
`IMPORT_KINDS` is a change to a shared pass that would re-evaluate **57,301 annotation rows**, not 9.
That is a different piece of work with its own falsification, and the lead's instruction is explicit —
do not write a policy for these. **The correct disposition remains: 9 genuinely-unclosable by policy
write, and a NAMED ANALYZER-ADJACENT ITEM for a future pass** (admit `annotation` to the import-kind
list, gated on the precise rule, measured over all 57,301 rows).

## Answer to the lead's question, plainly

- **(1) emission fix?** **NO.** The analyzer reads annotations from `package-info.java` correctly; the
  contrast case proves it.
- **(2) no import to find?** **YES, for all 9.** The files are 2 lines with a fully-qualified
  annotation.
- **Is the external claim provable?** **Yes, but through a DIFFERENT proof shape than the import
  path** — the fully-qualified annotation name carries its own package, so the claim rests on
  "the project declares nothing in that package", which the precise rule already answers. That is a
  kind-list widening, not an evidence gap, and it is one item for a future pass.

**Java's 17 stands: 9 are unclosable by policy write, and the reason is now measured and named.**

---

## SECOND CHECK — java re-verified counting by `bindingBasis`, not `bindingPolicy`

The fleet rule is that the indexer's normalisation can rewrite `bindingPolicy` after the early
passes, so counts must be taken by `bindingBasis`.

**Java is unaffected.** Re-derived with `bindingBasis` ANDed into the GAP predicate:

| derivation | edges | resolved | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|
| `gapSql()` (policy + external marker) | 804,824 | 302,072 | 280,926 | 221,809 | **17** |
| **also requiring `bindingBasis IS NULL`** | 804,824 | 302,072 | 280,926 | 221,809 | **17** |

**Every figure is identical.** The reason java is rewrite-proof: the 302,072 resolved rows carry
`bindingBasis` and no `bindingPolicy` at all (measured: `contains-structural` 88,789 ·
`structural-declared-both-ends` 59,965 · `r2-bare-name-same-file` 52,372 · `i13-ranked` 45,626 ·
`r1-qualified-name` 22,586 · …), so a policy-keyed instrument and a basis-keyed instrument agree on
every row. Java has no row whose bucket depends on which key is read.

**Certification re-confirmed under the corrected counting rule: 804,824 = 302,072 + 280,926 +
221,809 + 17. 10/10 unchanged.**
