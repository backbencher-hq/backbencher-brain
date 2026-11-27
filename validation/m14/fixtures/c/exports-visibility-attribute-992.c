/* #992: the FIVE SPELLINGS battery for `exports` in C, in one file.
 *
 * `exports` in C reads a marker that says the boundary is visible OUTSIDE the
 * translation unit. Four of the five spellings are not macros at all, and the
 * pre-#992 code could see none of them: it read five project-convention macro
 * NAMES (#963) plus a macro this same file defines to a replacement list opening
 * with `extern` (#989). sqlite writes the marker as a bare KEYWORD ATTRIBUTE in
 * 65 files with no macro in sight.
 *
 * THE NEGATIVES ARE THE LARGER HALF. Each names a shape that LOOKS like an export
 * boundary and is not; a text-matching implementation publishes every one of them
 * and asserts the INVERSE of what the source says -- `dllimport` is a symbol
 * coming IN from a DLL, `visibility("hidden")` is a symbol kept OUT of the export
 * table, `__declspec(align(128))` is an attribute that says nothing about linkage
 * (and whose own text, `__declspec( align(128)`, is the shape that convicts a
 * text reader), and `static` is INTERNAL linkage -- sqlite's CMPP_PRIVATE prefixes
 * 52 declarations that way.
 *
 * Controls: #989's structural rule over a macro defined to `extern` must survive,
 * and Form C (the `#ifdef _WIN32` block sqlite writes around its entry points)
 * must keep working through the line-anchored scan that reads it.
 */

#include <stddef.h>

/* ---- Form 1: the attribute ON the declaration, `__declspec`. ---- */
__declspec(dllexport) int c992_declspec_decl(void);

/* ---- Form 2: the attribute on a DEFINITION. ---- */
__declspec(dllexport) int c992_declspec_def(void)
{
    return 1;
}

/* ---- Form 3: the attribute AFTER the type, before the declarator. ---- */
int __declspec(dllexport) c992_declspec_after_type(void);

/* ---- Form 4: the GCC spelling, `visibility("default")`. ---- */
__attribute__((visibility("default"))) int c992_visibility_default(void);

/* ---- Form 5: the GCC spelling of a Windows marker name. ---- */
__attribute__((dllexport)) int c992_attr_dllexport(void);

/* ---- Form 5b: the marker is a MACRO THIS FILE DEFINES to a visibility
       attribute with no linkage keyword in it -- #989's structural rule
       cannot see it (it looks for `extern`), so this half is #992's. ---- */
#define C992_VIS_EXPORT __attribute__((visibility("default")))
C992_VIS_EXPORT int c992_macro_visibility(void);

/* ---- CONTROL: #989's structural rule -- a macro defined to `extern`. ---- */
#define C992_PUBLIC extern
C992_PUBLIC int c992_still_works(void);

/* ---- CONTROL: Form C, the preprocessor-guarded entry point. ---- */
#ifdef _WIN32
__declspec(dllexport)
#endif
int c992_preproc_guarded(void);

/* ================== NEGATIVES ================== */

/* the OPPOSITE marker: the symbol comes IN from a DLL */
__declspec(dllimport) int c992_imported(void);

/* the OPPOSITE visibility: kept OUT of the export table */
__attribute__((visibility("hidden"))) int c992_visibility_hidden(void);

/* attributes that say nothing about linkage */
__attribute__((noinline)) int c992_attr_noinline(void);
__declspec(noinline) int c992_noinline(void);
__attribute__((used)) int c992_used_only(void);
__declspec(align(128)) int c992_aligned_var;

/* INTERNAL linkage -- sqlite's CMPP_PRIVATE shape, 52 declarations */
#define C992_PRIVATE static
C992_PRIVATE int c992_private(void);
