/* c/directive-and-macro-name-in-hard-regions-1007.c -- two directives whose macro NAME the parse mangles.
 *
 * (#1007) A `#define` inside an INITIALIZER LIST produces no macro symbol -- and the reason is the
 * GRAMMAR, not the walk: the pinned wasm recovers the whole line as an ERROR node with no `preproc_def` at
 * all (`call-shaped-declarator-912.c:58`, measured `58:0 ERROR "define BINOP(name)"`), so no extractor can
 * reach it. A whole-tree sweep WAS written for this class and then DELETED, because it was INERT: with it
 * disabled the gate's P13a ("every `preproc_def` NODE has a macro symbol") still reads 0 over 416 sqlite
 * files, i.e. the ordinary walk already reaches every directive node the grammar produces. Code no probe
 * can fail on is not evidence. The class is REPORTED as the lane's P13b (114 lines over the 414-file
 * whole population, failing only if the RATE grows).
 *
 * `c1007_in_body_m` is therefore a CONTROL, not a fix: a `#define` written inside a STRUCT BODY does
 * produce a `preproc_def` and IS reached, which is the measurement that proved the sweep unnecessary.
 *
 * (#1008) A directive whose replacement list opens with `{` has NO usable `name` field: the grammar binds
 * it to a token from the replacement list. `#define c1007_empty_m {/* the whole list */ .flags=0U}` yields
 * `name: flags`, and `flags` is a member of `c1007_s` below -- a name that RESOLVES to something else. The
 * old rule refused such a directive entirely, which cost the real symbol; the directive's own grammar is
 * unambiguous (the macro name is the first identifier after `#define`) and that identifier is a NODE
 * inside the ERROR child, so the name is read from the PARSE and not from the text.
 */

struct c1007_s {
	unsigned flags;
	unsigned lineNo;
};

#define c1007_empty_m {/* the whole replacement list */ .flags = 0U, .lineNo = 0U}

struct c1007_entry {
	int tag;
#define c1007_in_body_m(x) ((x) + 1)
	const char *name;
};

static const struct c1007_entry c1007_table[] = {
	{ 1, "one" },
	{ 2, "two" }
};

int c1007_use(void) {
	return (int)c1007_empty_m.flags + c1007_in_body_m(c1007_table[0].tag);
}
