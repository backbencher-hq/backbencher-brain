/* c/anonymous-aggregate-declarator-name-1011.c -- an anonymous aggregate's only handle is its
 * DECLARATOR, and every arm of a condition contributes members.
 *
 * TWO defects, both found by running the lane's own gate over a WHOLE population instead of its
 * 40-file slice, and both measured on the corpus:
 *
 *   #1009  `#ifdef A … #elif B … #else … #endif` NESTS in the pinned grammar (`#else` is a CHILD of
 *          `#elif`, which is a child of the `#ifdef`), so the walker that descended ONE level
 *          published the `#elif` arm and silently dropped the `#else` arm. In jemalloc's
 *          `test/include/test/mtx.h:8-16` the dropped member is `pthread_mutex_t lock` -- the POSIX
 *          compilation, the one this box builds. `c1011_mtx_t` below is that shape.
 *
 *   #1011  every anonymous aggregate in one body shared the placeholder `anonymous_struct`, so two of
 *          them produced ONE owner name with duplicate members (P8 convicted
 *          `sqlite3_geopoly_init.anonymous_struct.zName`, `Sqlitetest1_Init.anonymous_struct.zName`
 *          and `.xProc`). Naming the type after the object it defines (`gTab`, `lFirst`, `lSecond`) is
 *          the only SOURCE-derived handle the source gives it, and it is the same discipline #951
 *          applied to inline members and #961 to function-local tags.
 *
 * An arm member is marked CONDITIONAL on its edge (#1010), because the arms are mutually exclusive and
 * a repeated name across them is legal C in every compilation.
 */

static const struct { int a; } gTab[] = { {1} };

typedef struct {
#ifdef C1011_WIN
	int win_lock;
#elif defined(C1011_MAC)
	int mac_lock;
#else
	int posix_lock;
#endif
} c1011_mtx_t;

int c1011_two(void) {
	static const struct { int a; } lFirst[] = { {1} };
	static const struct { int a; } lSecond[] = { {2} };
	return gTab[0].a + lFirst[0].a + lSecond[0].a;
}
