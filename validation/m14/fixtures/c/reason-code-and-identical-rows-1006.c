/* c/reason-code-and-identical-rows-1006
 *
 * TWO METADATA/FORM CONTRACTS THE PAYLOAD WAS BREAKING, both measured before the fix:
 *
 * 1. THE REASON CODE MUST BE TRUE. `references` carried
 *    `type-position-declaration-outside-this-file` for types the SAME FILE declares — 344 such rows
 *    over 60 sqlite `.c` files, 42 over 45 jq, 9 over 60 redis — because the reason was derived from
 *    the USE gate (`!isResolvableUseTarget`) rather than from a declaration lookup. The shapes that
 *    broke it are all here: a typedef alias whose declarator is a bare identifier
 *    (`typedef long long wide_t;`), a function-LOCAL type published under its qualified name
 *    (`fn.Local`), and a struct tag used by a same-named member declaration.
 *
 * 2. IDENTICAL ROWS ARE NOT TWO FACTS. Two calls to one callee on ONE line produced two rows with the
 *    same type, source, target, line and metadata: byte-identical, so they cannot express "two call
 *    sites" and can only inflate a count or read as a duplicate-emission bug. Measured before the
 *    fix: 57 rows over 60 sqlite files, 271 over 45 jq (Bison-heavy), 19 over 60 redis.
 */

typedef long long wide_t; /* the ALIAS declarator is a bare identifier */

wide_t g_wide; /* a reference whose reason must be `type-position-or-in-file-type` */

static int helper(int v) {
  return v + 1;
}

int two_calls_one_line(int x) {
  return helper(x) + helper(x + 1); /* two call sites, one line -> ONE edge */
}

int local_type_used(void) {
  struct Local {
    int v;
  };
  struct Local loc; /* the local type is published as `local_type_used.Local` */
  return loc.v;
}

struct Tag {
  struct Tag *next;
};
