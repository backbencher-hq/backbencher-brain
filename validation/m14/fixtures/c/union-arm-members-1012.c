/* c/union-arm-members-1012 -- a UNION's arm members, which the struct path published and this
 * path did not.
 *
 * #957 fixed the STRUCT extractor: a member written inside `#ifdef` / `#else` is a real member and
 * both arms are published, because the preprocessor is textual (C-D2) and the analyzer cannot know
 * which arm a project compiles with. The UNION extractor was left iterating named children and
 * handling only `field_declaration`, so an arm member was silently dropped there:
 *
 *   typedef union {
 *     lua_Number n;
 *   #ifdef LUA_NUMBER_DOUBLE
 *     uint64_t b;
 *   #else
 *     UBits b;
 *   #endif
 *   } BitNum;
 *
 * published `contains BitNum -> n` and NOTHING for `b` (redis/deps/lua/src/lua_bit.c:47-54, the
 * POSIX build's own member). Found by the differential's `contains` truth, which walks arms.
 *
 * The second defect in the same code: the arms NEST in the pinned grammar -- `#ifdef > #elif >
 * #else` -- so a one-level descent reaches the `#elif` arm and stops. The third arm below is what
 * makes that visible.
 *
 * And a member inside an arm is CONDITIONAL. Publishing it with the union's own conditional state
 * makes two arms that name one member look like two unconditional declarations of that name, which
 * is not legal C in any compilation and is what the lane gate's P8 convicts.
 */
typedef unsigned long ubits_t;
typedef double num_t;

typedef union {
  num_t n;
#ifdef HAVE_WIDE_BITS
  unsigned long long wide;
#elif defined(HAVE_NARROW_BITS)
  unsigned int narrow;
#else
  ubits_t same;          /* the #else arm, the arm a one-level descent drops */
#endif
  int always;            /* CONTROL: an unconditional member beside the arms */
} c1012_num;

/* CONTROL: a union with NO arms must be untouched -- one member, no placeholder owner. */
typedef union {
  int plain;
  float other;
} c1012_plain;

/* CONTROL: a STRUCT with the same arms, the path #957 already covered. A union-only fix must not
 * regress it, and a fix that handled only one of the two kinds must fail one of these rows. */
typedef struct {
  num_t n;
#ifdef HAVE_WIDE_BITS
  unsigned long long wide;
#else
  ubits_t same;
#endif
  int always;
} c1012_struct;

int c1012_consume(c1012_num value, c1012_struct record) {
  return value.always + record.always;
}
