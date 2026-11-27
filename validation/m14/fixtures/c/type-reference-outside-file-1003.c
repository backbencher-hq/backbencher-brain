/* A TYPE NAMED IN A DECLARATION IS A TYPE — whether or not THIS file declares it.
 *
 * C has no implicit type declaration (6.2.1 / 6.7.2): `foreign_t *p` cannot compile unless
 * `foreign_t` is declared in the translation unit, i.e. in this file or in one of the headers it
 * includes. The emission gate required the name to be declared IN THE FILE, so every type that came
 * from a header was silent — measured over 60 sqlite `.c` files: 5,772 file-local occurrences
 * published, 2,560 project-type and 2,251 other occurrences not, against 5,553 emitted edges.
 *
 * `foreign_t` is declared nowhere in this file on purpose: that is the shape the fix covers, and the
 * edge carries `reasonCode: type-position-declaration-outside-this-file` so a consumer can see WHICH
 * warrant it has. `local_t` is the control: a type this file declares keeps the original reason code,
 * and `foreign_t` must never become a SYMBOL here (a declaration is not an edge).
 */
#include "types.h"

typedef struct local_s { int x; } local_t;

void uses_foreign(foreign_t *p, local_t *q)
{
  (void)p;
  (void)q;
}
