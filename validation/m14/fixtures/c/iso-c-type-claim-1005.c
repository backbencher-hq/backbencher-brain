/* c/iso-c-type-claim-1005 — THE TYPE SIDE OF THE ISO-C CLAIM.
 *
 * `ISO_C_LIBRARY_NAMES` is the analyzer's detection list for CALLS, so it holds functions and
 * macros only. The `references` branch's ISO claim was gated on that same set, which meant it could
 * NEVER fire for a type: measured on 120 sqlite `.c` files, `va_list` was unresolved ×72 and ZERO
 * rows on the whole corpus carried `isExternal`. The types of the SAME committed vocabulary
 * (`iso-c-stdlib`, script/m14/citations.ts) now carry the claim too, with their clause in
 * `ISO_C_LIBRARY_TYPE_NAMES`: FILE 7.21.1, size_t / ptrdiff_t / wchar_t 7.19, char16_t / char32_t
 * 7.28, va_list 7.16, the exact-width families 7.20.1.1, intmax_t / uintmax_t / intptr_t /
 * uintptr_t 7.20.1.5, time_t / clock_t 7.27, div_t / ldiv_t 7.20.6.
 *
 * POSITIVES: a type the standard library owns and this file does not declare is CLAIMED.
 * NEGATIVE (a): a listed name this file DECLARES (`time_t` below) must stay UNCLAIMED — the claim
 *               can never excuse a project's own declaration, and the edge itself must survive.
 * NEGATIVE (b): `ssize_t` is in the committed vocabulary but is POSIX, not ISO C; the detection set
 *               deliberately omits it. A lane may claim a SUBSET without asserting a standard that
 *               does not contain the name.
 * NEGATIVE (c): a POSIX type (`fd_set`) is outside the vocabulary and stays unclaimed/unresolved.
 *
 * `size_t` is deliberately NOT exercised here: the grammar lexes it as a `sized_type_specifier`
 * (a primitive), so it produces no `references` row at all — measured, and the reason the corpus
 * has no `size_t` rows for the claim to reach.
 */

#include <stdarg.h>
#include <stdio.h>

/* NEGATIVE (a): this file DECLARES `time_t`; the uses below must stay unclaimed. */
typedef long time_t;

int c1005_va_list_taker(va_list ap) {
  (void)ap;
  return 0;
}

FILE *c1005_file_user(int8_t small, time_t when) {
  (void)small;
  (void)when;
  return 0;
}

/* NEGATIVE (b): POSIX, in the vocabulary, deliberately not in the type set. */
long c1005_ssize_t_user(ssize_t n) {
  return (long)n;
}

/* NEGATIVE (c): POSIX type, outside the vocabulary entirely. */
int c1005_fd_set_user(fd_set *set) {
  (void)set;
  return 0;
}
