# C — D7 DISPOSITION (the CLAIMED wall)

D7's rule (§18.1 b) says a CLAIMED wall needs a claim kind the ARBITER can verify or refute from
evidence it already has, an own column (`extOK`, never merged into `resolved`), refuted claims counted
as failures, and positive AND negative fixtures. This page records what the C lane claims, how the
claim is verified, and what has been measured at the closing commit.

## D-IMPLEMENTABLE-1 — the claim kind

C uses the family's existing **namespace claim** (`metadata.languageNamespace`), not a new mechanism:
the target's ROOT is checked against the roots the edge itself declares, so a citation is verified by
its SPELLING and can be refuted only by its own list. A C standard-library name is a bare symbol, so the
claim cites exactly its target (`languageNamespace: [target]`) — a valid SUBSET of the committed
vocabulary, reviewable on the edge itself.

The vocabulary is `ISO_C_STDLIB` in `script/m14/citations.ts` (id `iso-c-stdlib`, source ISO/IEC 9899).
The lane may declare a subset of it and never a superset; `ISO_C_STDLIB_CITATION_ROOTS` in the analyzer
is that subset, and it was verified equal to the vocabulary at the closing commit (113 roots ≡ 113,
zero symmetric difference).

## What is claimed, and the two gates on it

| claim | gate | why it cannot excuse a project's own name |
| --- | --- | --- |
| `calls` to an ISO C function (`strlen`, `malloc`, `memcpy`, …) | the target must have NO declaration in the file, and there must be no function pointer in play | a file that declares the name forfeits the claim — pinned as NEGATIVE (a) in `c/iso-c-citation-997` |
| `references` to an ISO C TYPE (`FILE`, `va_list`, `time_t`, the exact-width families, …) | the same, on the type branch | same; the type branch was UNREACHABLE until the closing wave (measured: `va_list` ×72 unresolved, ZERO `isExternal` rows on the corpus) and now claims FILE 7.21.1 / size_t, ptrdiff_t, wchar_t 7.19 / char16_t, char32_t 7.28 / va_list 7.16 / 7.20.1.1 / 7.20.1.5 / time_t, clock_t 7.27 / div_t, ldiv_t 7.20.6 |

Measured effect of the type-side claim: **130 sqlite / 49 jq / 38 redis rows moved from `unresolved`
into `extOK` with 0 `extFAIL`** (closing census artifacts). `ssize_t` is deliberately NOT claimed: the
vocabulary lists it, but it is POSIX rather than ISO C, and a lane may claim a subset without asserting
a standard that does not contain the name.

## The `extOK` / `extFAIL` columns at the closing commit

| corpus | `calls` extOK | `references` extOK | extFAIL |
| --- | --- | --- | --- |
| sqlite 120 `.c` | 4,069 | 130 | **20** |
| jq 45 `.c` | 984 | 49 | **10** |
| redis 120 `.c` | 1,580 | 38 | **3** |

Every `extFAIL` is a claim refuted by the project's own key space, and they are named rather than
averaged: one `localtime` (the project declares its own) and 19 `strerror` rows refuted by a struct
MEMBER of that name in `sqlite/autosetup/jimsh0.c` — the arbiter counts declarations by name across
kinds, and a property is not a callable. The redis residue is the same shape. No claim is made on a
name the claim itself cannot defend.

## Fixtures and mutants that pin the wall

- `c/iso-c-citation-997` — three positives cited exactly; three negatives uncited (a LISTED name this
  file declares, an UNLISTED BSD name, a third-party name). Contract probe: `c-citation-probe.ts`
  **PASSED** at the closing commit.
- `c/iso-c-type-claim-1005` — the type side, with the grammar bound stated (size_t/int8_t/ssize_t lex
  as primitives and produce no row at all) and two negatives (`time_t` declared in-file, `fd_set` POSIX).
  Mutant `c-lane/1005-iso-type-claim-unreachable` restores the call-list-only gate, which is the pre-fix
  code exactly, and is CAUGHT.
- The lane gate's own control: an external claim on a name the key space declares MUST land `extFAIL`
  (`c-resolution-census.ts --control`, 10 checks, PASS on all three corpora).

## Status

**CLAIMED and CLOSED for the C lane.** The one honest limit: the repo's citation vocabulary set has no
POSIX, Win32, JNI or Tcl entry, so the largest remaining unresolved class (Tcl API 996 rows on sqlite,
JNI 78, POSIX/system types; jemalloc's internal API on redis) cannot be claimed without a charter-level
vocabulary addition. Those rows are COUNTED per corpus in `docs/analyzers/c.md` rather than absorbed
into a rate or excused by a claim the vocabulary cannot back.
