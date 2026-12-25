/* include-form-split-1005.c — JOB #1/#2 evidence fixture.
 *
 * Both written forms of `#include` in one translation unit, so a probe can show the
 * analyzer's TARGET SPELLING for each. The corpus has a file named `stdio.h`? No — that is
 * the point: the angle form names a SYSTEM header and must be priced as such, while the
 * quoted form names a file that SHOULD be in the project.
 *
 * The quoted includes below name headers that exist in this repository
 * (src/ast/types.ts is not C; the quoted names here are chosen so the probe's file-existence
 * column can be exercised both ways — `stdio.h` exists nowhere, `types.h` exists nowhere,
 * and `assert.h` is a system header written in quoted form on purpose, which is legal C and
 * is exactly the case where "quoted ⇒ local" is WRONG).
 */
#include <stdio.h>
#include <stdlib.h>
#include <sys/types.h>
#include "src/ast/engine.h"
#include "assert.h"
#include "util.h"

int main(void) {
  return 0;
}
