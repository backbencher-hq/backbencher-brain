# scala `references` — the class C census, extracted from the lane's own dump

**SOURCE**: `scala-refs-classC-cats-effect-2026-11-29.txt` — 10,637 residual rows, whole cats-effect
(462 of 462 files, one repo, `--dump`). Extracted by the Lead after the lane's session was killed, so
the analysis survives the transcript.

## Outcome split

| outcome | rows |
| --- | --- |
| unresolved | 8,051 |
| **ambBoth** | **2,345** |
| externalVerified | 158 |
| ambDeclOnly | 83 |

Dotted targets: **1,855 (17.4%)** — roots: `cats` 768 · `scala` 358 · `java` 155 · `org` 118 ·
`Outcome` 60 · `js` 56 · `munit` 46 · `unsafe` 33.

## The bare-target mass

| target | rows | note |
| --- | --- | --- |
| `Unit` | 894 | scala primitive |
| `Int` | 670 | scala primitive |
| **`IO`** | **634** | **declared IN THE PROJECT — all 634 are `ambBoth`** |
| `Long` | 318 | scala primitive |
| `Throwable` | 281 | scala primitive |
| `Boolean` | 269 | scala primitive |
| `String` | 242 | scala primitive |
| `*` | 230 | **not a name — a lane defect to explain** |
| `Option` | 180 | scala stdlib |
| `List` | 149 | scala stdlib |

## Class C, verified: `IO` is declared twice and the collision is the companion pair

Checked by hand rather than assumed:

- `IO` is declared at `core/shared/src/main/scala/cats/effect/IO.scala` — **inside the project**.
- `grep -E "^(final |sealed |abstract |private )*(class|object|trait) IO\b"` over cats-effect returns
  **2 declarations**: the `IO` class and its companion `object IO`.
- Every one of the 634 rows reads **`ambBoth`**, i.e. ambiguous in both directions.

⇒ This is the documented SDJ-18/SDJ-12 shape and it is **not** a missing-declaration problem: a class and
its companion object are **one identity, not two rivals**. `IO` alone is 634 of the 2,345 `ambBoth` rows.

**The narrowing to test** (mirroring the gate's shipped `implementsClassLike` precedent, which narrows an
`implements` row's candidates to class-like declarations because "a member of the same name is not a
rival"): when a `references`/`calls` target names a member and the rival declarations are one `object`
plus one `class` **of the same name**, that pair is a single identity. The number that decides it is not
how many rows resolve but **how many would move to a different WRONG answer** — a rule that resolves
2,345 and mislabels 400 is not obviously good.

## The two other classes, priced but not yet decided

- **Bare platform primitives** (`Unit`/`Int`/`Long`/`Throwable`/`Boolean`/`String`) = **2,673 rows**.
  These are `scala.*` primitives declared nowhere in cats-effect. The `scala` root was refused for
  DOTTED paths because scala3 declares inside that namespace — but these are BARE, and the claim shape
  that made groovy's `decorates` safe is `strict-absent` (honoured only where the run declares nothing).
  **The deciding measurement is how many of the 2,673 are declared nowhere in the project.**
- **`*` — 230 rows.** A target that is a literal `*` is not a name; it is a lane defect of the same kind
  as kotlin's `Global`. It needs a cause, not a claim.
