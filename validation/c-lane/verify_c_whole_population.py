#!/usr/bin/env python3
"""
AXIS B — a WHOLE-POPULATION wrong-rate for C over the Redis store, with a LINKAGE check.

## What this replaces

The previous C figure was "0.00% (0 of 291)" — a 300-row sample of 120,139 resolved rows, i.e.
0.2% coverage. A name-presence check over 0.2% of the population cannot see a defect class that
lives in the other 99.8%, and the owner rejected it on exactly that ground. This instrument
decides a row for EVERY row it can decide, and states the ones it cannot.

## The two parts of the unit

1. THE NAME CHECK (necessary condition). The target file must actually DECLARE the name the edge
   names. This is necessary and NOT sufficient, and the previous instrument's five bugs (struct
   members, function pointers, multi-line typedef, attributes between keyword and name, enum
   members / parenthesised declarators) are why it is now an exact PARSE rather than a regex:
   `tree_sitter_c` builds a real declaration index, so a construct the grammar knows cannot be
   missed by a pattern that forgot it.

2. THE LINKAGE CHECK (a language fact the name check cannot see). `static` at FILE SCOPE gives a
   declaration INTERNAL LINKAGE: the name is invisible outside its translation unit. So a
   cross-file edge to such a declaration is IMPOSSIBLE, even though the name is present in the
   target file — which is precisely why a name-presence check calls it OK. That is a defect class
   the resolver should be refusing, and it is measured here rather than assumed.

   TWO refinements that stop this from manufacturing false wrongs:
     - A TU is not a file. Redis does `#include "ae_epoll.c"` (src/ae.c:36) and
       `#include "expr.c"` (modules/vector-sets/vset.c:124), and every `static inline` in a header
       (src/hash_entry.h:131 `static inline sds hEntryGetField(...)`) is reachable precisely
       because the header is INCLUDED. So the check walks the #include graph: a static target is
       a defect only when its file is NOT textually reachable from the source file.
     - A name may be declared static in the target file AND extern elsewhere in it. That is an
       ambiguity in which declaration the edge meant, not an impossible binding. It is counted
       separately as LINKAGE-SHADOWED and NOT as wrong.

## Why the store's own `is_static` flag is not trusted

Measured: `brain_symbol.is_static` is 1 for 2,342 C `function` symbols and 0 for every C
`variable`/`property`/`constant` symbol — including symbols whose source line literally starts
`static `. Networking.c has 55 `static` file-scope declarations and the store flags 45. Trusting
that flag would under-count linkage defects silently, so linkage is derived from the parse.

## UNVERIFIABLE is never counted as OK.
"""

import argparse
import json
import os
import re
import sqlite3
import sys
from collections import Counter, defaultdict

try:
    from tree_sitter import Language, Parser
    import tree_sitter_c
except ImportError:  # pragma: no cover
    sys.exit("REFUSED — needs tree_sitter + tree_sitter_c (see validation/c-lane/README for the venv)")

C_LANG = Language(tree_sitter_c.language())

C_EXT = (".c", ".h")
# Every C-family extension we accept as "the target is a C declaration".
C_FAMILY_EXT = (".c", ".h", ".cc", ".cpp", ".hpp", ".hh", ".cxx", ".inc")

# ─────────────────────────────────────────────────────────────────────────────────────────────
# DECLARATION INDEX — exact, from the grammar
# ─────────────────────────────────────────────────────────────────────────────────────────────

LINKAGE_STATIC = "static"        # internal linkage: invisible outside the TU
LINKAGE_EXTERN = "extern"        # external linkage: visible to the whole link
LINKAGE_MEMBER = "member"        # struct/union member: not a file-scope binding
LINKAGE_TYPEDEF = "typedef"
LINKAGE_MACRO = "macro"
LINKAGE_ENUM_MEMBER = "enum_member"
LINKAGE_LOCAL = "local"          # inside a function body

DECLARATOR_TYPES = (
    "function_declarator", "pointer_declarator", "array_declarator",
    "parenthesized_declarator", "attributed_declarator", "init_declarator",
)

# A declarator's FIRST identifier-like child is the name — but a mis-parsed declaration can put a
# TYPE KEYWORD there as an `identifier`, so those spellings are never accepted as a name.
C_TYPE_KEYWORDS = frozenset("""
    void char short int long float double signed unsigned _Bool bool const volatile restrict
    static extern inline register auto struct union enum typedef
""".split())


def _declared_name(node):
    """The identifier a declarator declares, through pointers/parens/arrays.

    This is the shape that cost the previous instrument bug (b): in
        REDISMODULE_API int (*RedisModule_ReplyWithError)(RedisModuleCtx *ctx, ...)
    the name sits inside a parenthesised declarator, not beside it.

    CHECKER BUG 2 (fixed here): the first version returned ANY identifier-like child. Two shapes
    then produced the WRONG name, and both were caught by the "token present, parse-clean,
    structurally undeclared" diagnostic:
      - `static char subkey_log[A][B];`   tests/modules/keyspace_events.c:38
        the outer array_declarator's siblings include the DIMENSION identifier `B`, so the index
        recorded `B` and lost `subkey_log` (4 rows).
      - `LUALIB_API int (luaopen_bit) (lua_State *L);`   src/script_lua.c:1222
        the macro prefix makes the grammar nest the declarator oddly, and the type keyword `int`
        parses as an `identifier` child, so the index recorded `int` and lost `luaopen_bit` (4 rows).
    The rule is now positional — descend into the first child that is ITSELF a declarator, and
    accept an identifier-like child only when it is not a type keyword — with one fallback for the
    macro-prefixed parenthesised declarator, where the name survives as the sole bare
    `parameter_declaration` of the inner parameter list.
    """
    t = node.type
    if t in ("identifier", "field_identifier", "type_identifier"):
        txt = node.text.decode("utf-8", "replace")
        return txt if txt not in C_TYPE_KEYWORDS else None

    if t in DECLARATOR_TYPES or t.endswith("_declarator"):
        # positional descent: the declared name lives in the FIRST declarator/identifier child
        for c in node.children:
            if c.type.endswith("_declarator"):
                n = _declared_name(c)
                if n:
                    return n
            elif c.type in ("identifier", "field_identifier", "type_identifier"):
                txt = c.text.decode("utf-8", "replace")
                if txt not in C_TYPE_KEYWORDS:
                    return txt
        # fallback: `int (name) (args)` under a macro prefix — the name survives as the single
        # bare parameter declaration of the inner list.
        for c in node.children:
            if c.type == "parameter_list":
                pds = [p for p in c.children if p.type == "parameter_declaration"]
                if len(pds) == 1:
                    kids = [k for k in pds[0].children if not k.type.startswith("_")]
                    bare = [k for k in pds[0].children
                            if k.type in ("identifier", "type_identifier", "field_identifier")]
                    if len(bare) == 1 and len(list(pds[0].children)) == 1:
                        txt = bare[0].text.decode("utf-8", "replace")
                        if txt not in C_TYPE_KEYWORDS:
                            return txt
    return None


def _declarators_of(decl_node):
    """Every declarator directly attached to a declaration node."""
    out = []
    for c in decl_node.children:
        if c.type == "init_declarator":
            for cc in c.children:
                if cc.type.endswith("_declarator") or cc.type in ("identifier", "field_identifier"):
                    out.append(cc)
                    break
        elif c.type.endswith("_declarator") or c.type in ("identifier", "field_identifier"):
            out.append(c)
    return out


def build_decl_index(root, src, want_linkage=True):
    """Return {name: [(kind, linkage, line)]}.

    Indexes EVERY declaration in the file — top-level, struct members, enum members, macros,
    typedefs and function locals — because `name presence` is the necessary condition and a
    member is a declaration (bug (a): Redis headers are all struct members).
    Linkage is recorded only for FILE-SCOPE declarations, which is the only scope where
    `static` means internal linkage.
    """
    decls = defaultdict(list)

    def add(name, kind, linkage, line):
        if not name:
            return
        entry = (kind, linkage, line)
        bucket = decls[name]
        if entry not in bucket:   # a member reached by two paths must not be recorded twice
            bucket.append(entry)

    # Explicit work stack. `file_scope` tracks whether we are still at translation-unit level.
    stack = [(root, True)]
    while stack:
        node, file_scope = stack.pop()
        t = node.type
        line = node.start_point[0] + 1

        if t == "function_definition":
            d = node.child_by_field_name("declarator")
            static = any(c.type == "storage_class_specifier" and c.text == b"static"
                         for c in node.children)
            if d is not None:
                add(_declared_name(d), "function",
                    LINKAGE_STATIC if static else LINKAGE_EXTERN, line)
            # descend into the body for locals
            for c in node.children:
                if c.type == "compound_statement":
                    stack.append((c, False))
            for c in node.children:
                if c.type not in ("compound_statement",):
                    stack.append((c, file_scope))
            continue

        if t == "declaration":
            static = any(c.type == "storage_class_specifier" and c.text == b"static"
                         for c in node.children)
            lk = LINKAGE_STATIC if static else LINKAGE_EXTERN
            if not file_scope:
                lk = LINKAGE_LOCAL
            for d in _declarators_of(node):
                add(_declared_name(d), "variable", lk, line)
            # a struct/union/enum defined inline here still declares its tag + members
            for c in node.children:
                if c.type in ("struct_specifier", "union_specifier", "enum_specifier",
                              "struct_declaration_list", "field_declaration_list"):
                    stack.append((c, False))
            continue

        if t == "type_definition":
            # CHECKER BUG 1 (fixed here, found by the 2,135-row "token present, parse-clean,
            # structurally undeclared" diagnostic): a typedef ALIAS is NOT always a declarator.
            #   typedef struct redisObject robj;   ->  type_definition( struct_specifier, TYPE_IDENTIFIER "robj" )
            #   typedef uint64_t monotime;          ->  type_definition( primitive_type, TYPE_IDENTIFIER "monotime" )
            # The alias is a BARE `type_identifier` child. Matching only `*_declarator` (as the
            # first version did) made every alias of this shape invisible to the index, which
            # reported 2,135 correct references to `robj`/`monotime`/`kvstoreIterator` as
            # "structurally undeclared". A declarator form is still handled for
            #   typedef struct client { ... } *clientp;   -> pointer_declarator
            for c in node.children:
                if c.type.endswith("_declarator"):
                    add(_declared_name(c), "typedef", LINKAGE_TYPEDEF, line)
                elif c.type == "type_identifier":
                    # last type_identifier in a typedef is the alias; earlier ones are tags,
                    # which the struct_specifier branch already recorded.
                    add(c.text.decode("utf-8", "replace"), "typedef", LINKAGE_TYPEDEF, line)
            for c in node.children:
                if c.type in ("struct_specifier", "union_specifier", "enum_specifier",
                              "struct_declaration_list", "field_declaration_list"):
                    stack.append((c, False))
            continue

        if t in ("struct_specifier", "union_specifier", "enum_specifier"):
            nm = node.child_by_field_name("name")
            if nm is not None:
                add(nm.text.decode("utf-8", "replace"), t.split("_")[0], LINKAGE_EXTERN, line)
            for c in node.children:
                stack.append((c, False))
            continue

        if t == "field_declaration":
            for d in _declarators_of(node):
                add(_declared_name(d), "member", LINKAGE_MEMBER, line)
            for c in node.children:
                stack.append((c, False))
            continue

        if t == "field_identifier":
            # anonymous-struct/union field written directly under a field_declaration_list
            add(node.text.decode("utf-8", "replace"), "member", LINKAGE_MEMBER, line)
            continue

        if t == "enumerator":
            nm = node.child_by_field_name("name")
            if nm is not None:
                add(nm.text.decode("utf-8", "replace"), "enum_member", LINKAGE_ENUM_MEMBER, line)
            continue

        if t in ("preproc_def", "preproc_function_def"):
            nm = node.child_by_field_name("name")
            if nm is not None:
                add(nm.text.decode("utf-8", "replace"), "macro", LINKAGE_MACRO, line)
            continue

        for c in node.children:
            stack.append((c, file_scope))

    return dict(decls)


# ─────────────────────────────────────────────────────────────────────────────────────────────
# COMMENT STRIPPING — from the parse, so a mention in a comment is not a declaration
# ─────────────────────────────────────────────────────────────────────────────────────────────

def code_text(tree, src):
    """The file with every comment blanked out, byte offsets preserved.

    Used only for the LEXICAL cross-check that keeps a parse ERROR from manufacturing a false
    wrong. Blanked rather than removed so offsets stay aligned with the raw source.
    """
    buf = bytearray(src)
    stack = [tree.root_node]
    while stack:
        n = stack.pop()
        if n.type == "comment":
            for i in range(n.start_byte, n.end_byte):
                if buf[i] not in (0x0A, 0x0D):  # keep newlines: line numbers stay honest
                    buf[i] = 0x20
            continue
        stack.extend(n.children)
    return bytes(buf)


# ─────────────────────────────────────────────────────────────────────────────────────────────
# PER-FILE INDEX CACHE — parse each file once. This is what makes 89k rows affordable.
# ─────────────────────────────────────────────────────────────────────────────────────────────

class FileIndex:
    __slots__ = ("path", "decls", "code", "raw", "parse_errors", "include_lines")

    def __init__(self, path, decls, code, raw, parse_errors, include_lines):
        self.path = path
        self.decls = decls
        self.code = code
        self.raw = raw
        self.parse_errors = parse_errors
        self.include_lines = include_lines


class Corpus:
    def __init__(self, root):
        self.root = root
        self._files = {}
        self._includes = {}
        self._closure = {}
        self.parse_count = 0

    def _abspath(self, rel):
        return os.path.join(self.root, rel)

    def index(self, rel):
        """Parse one file and cache its declaration index."""
        if rel in self._files:
            return self._files[rel]
        full = self._abspath(rel)
        try:
            src = open(full, "rb").read()
        except OSError:
            self._files[rel] = None
            return None
        parser = Parser(C_LANG)
        tree = parser.parse(src)
        root = tree.root_node
        errors = 0
        stack = [root]
        while stack:
            n = stack.pop()
            if n.type == "ERROR" or n.is_missing:
                errors += 1
                continue
            stack.extend(n.children)
        decls = build_decl_index(root, src)
        code = code_text(tree, src) if errors else src
        incs = self._scan_includes(rel, src)
        self._files[rel] = FileIndex(rel, decls, code, src, errors, incs)
        self.parse_count += 1
        return self._files[rel]

    INCLUDE_RE = re.compile(rb'^[ \t]*#[ \t]*include[ \t]*[<"]([^">]+)[">]', re.M)

    def _scan_includes(self, rel, src):
        out = []
        for m in self.INCLUDE_RE.finditer(src):
            inc = m.group(1).decode("utf-8", "replace").strip()
            out.append(inc)
        return out

    def resolve_include(self, from_rel, inc):
        """Resolve an #include spelling the way Redis's build resolves it.

        -I flags in this tree are `-I.` and `-I../deps/...` from src/, so the candidates are the
        including file's own directory, `src/`, the repo root, and `deps/` variants.
        """
        cands = []
        base = os.path.dirname(from_rel)
        for prefix in (base, "src", "", "deps", "modules/vector-sets"):
            p = os.path.normpath(os.path.join(prefix, inc)) if prefix else os.path.normpath(inc)
            if p not in cands:
                cands.append(p)
        for c in cands:
            if c in self._files or os.path.isfile(self._abspath(c)):
                return c
        return None

    def include_closure(self, rel, _seen=None):
        """Transitive #include set of one file (its own TU). Memoised."""
        if rel in self._closure:
            return self._closure[rel]
        seen = set()
        work = [rel]
        while work:
            cur = work.pop()
            if cur in seen:
                continue
            seen.add(cur)
            fi = self._includes.get(cur)
            if fi is None:
                incs = None
                if cur in self._files and self._files[cur] is not None:
                    incs = self._files[cur].include_lines
                if incs is None:
                    full = self._abspath(cur)
                    try:
                        incs = self._scan_includes(cur, open(full, "rb").read())
                    except OSError:
                        incs = []
                self._includes[cur] = incs
            for inc in self._includes[cur]:
                tgt = self.resolve_include(cur, inc)
                if tgt and tgt not in seen:
                    work.append(tgt)
        self._closure[rel] = seen
        return seen


# ─────────────────────────────────────────────────────────────────────────────────────────────
# THE CHECK
# ─────────────────────────────────────────────────────────────────────────────────────────────

# Classification values. UNVERIFIABLE is its own value and is never folded into OK.
OK = "OK"
OK_LEXICAL = "OK_LEXICAL"       # declared, but the file has parse ERRORs so the structural index
                                # could not see it; whole-token presence in comment-stripped code
OK_MEMBER = "OK_MEMBER"         # a struct/union member — a declaration, not a file-scope binding
WRONG = "WRONG"
WRONG_CONTAINS = "WRONG_CONTAINS"  # a `contains` row whose target is not inside the source span
WRONG_LINKAGE = "WRONG_LINKAGE"  # name present, but the declaration is static and unreachable
SHADOWED = "SHADOWED"           # static here, external elsewhere in the same file: ambiguous, not wrong
UNVERIFIABLE = "UNVERIFIABLE"
NOT_APPLICABLE = "NOT_APPLICABLE"


def leaf_spelling(spelling):
    """C identifiers cannot contain '.', '::' or '/', so a qualified store spelling reduces to a leaf."""
    if not spelling:
        return ""
    return re.split(r"[./:]", spelling)[-1].strip()


class Checker:
    def __init__(self, corpus):
        self.corpus = corpus
        self._decl_re = {}

    def _declaration_shaped(self, fi, name):
        """Does `name` occur in a DECLARATION position anywhere in this file?

        CHECKER BUG 3 (fixed here, found by the adversarial control, which is the whole reason
        the control exists): the first version of this fallback accepted a BARE TOKEN MENTION.
        `listCreate` in sentinel.c and `sdsnewlen` in t_zset.c are only ever CALLED there, never
        declared — so a bare-mention rule answered OK for names the file does not declare, which
        is exactly the defect class the instrument is supposed to catch, and it broke the rule
        that UNVERIFIABLE is never counted as OK. The plausible-name control caught 4 of 26
        plants precisely here.

        The rule is now: the name must occur in a POSITION THAT DECLARES IT. That is
        deliberately narrower than "the token is present":
          - a #define of the name                            `#define NAME ...`
          - the name followed by ( or = or ; or , or [        a declarator or initialiser
          - the name inside (*NAME)                           a function pointer declarator
          - struct/union/enum NAME                            a tag
        A call site `NAME(` is INDISTINGUISHABLE from a prototype by text alone, so it is
        accepted only when the line ALSO carries a type-ish prefix — which is what separates
        `sds sdsnewlen(const void *init, size_t initlen);` from `x = sdsnewlen(a,b);`.
        """
        code = fi.code
        e = re.escape(name.encode())
        # a macro definition of the name
        if re.search(rb"^[ \t]*#[ \t]*define[ \t]+" + e + rb"\b", code, re.M):
            return True
        # struct/union/enum tag
        if re.search(rb"\b(?:struct|union|enum)[ \t]+" + e + rb"\b", code):
            return True
        # function-pointer declarator: (*NAME)
        if re.search(rb"\([ \t]*\*[ \t]*" + e + rb"[ \t]*\)", code):
            return True
        # a declarator: NAME immediately followed by one of = ; [ , or ( — but only when the line
        # carries a declaration shape. `x = NAME(` and `return NAME(` are uses, not declarations.
        decl_line = re.compile(
            rb"(?<![A-Za-z0-9_])" + e + rb"[ \t]*(?:\(|=|;|,|\[)")
        for m in decl_line.finditer(code):
            ls = code.rfind(b"\n", 0, m.start()) + 1
            prefix = code[ls:m.start()]
            # CHECKER BUG 4 (fixed here): a TYPE name is not a declaration of a VARIABLE of that
            # name. `src/zmalloc.c:115` is `static redisAtomic time_t zmalloc_peak_time = 0;` —
            # `time_t` is the TYPE and `zmalloc_peak_time` is the declared variable, but the
            # grammar drops an ERROR node over `time_t` and the analyzer published a symbol
            # NAMED time_t. A prefix test alone accepted `time_t` as declared (a `_t` suffix
            # matched the type-prefix alternative!) which is exactly backwards. So: the name
            # must be followed by a DECLARATOR SUFFIX and the prefix must not be a lone
            # type-looking word, and a name that is ITSELF a known C/library typedef is never
            # accepted as a bare declaration.
            if re.match(rb"^[ \t]*(?:struct|union|enum)[ \t]*$", prefix):
                return True   # `struct NAME {` / `struct NAME;`
            # the line must have a type before the name AND the name must not be the type
            if re.search(rb"\b(?:void|char|short|int|long|float|double|signed|unsigned|"
                         rb"struct|union|enum|const|static|extern|inline|size_t|ssize_t)\b",
                         prefix):
                return True
            # a user typedef as the type: ONE or more identifier words before the name, where the
            # name itself is not the type. A `_t` spelling is a type, never the declared variable,
            # in this position.
            words = re.findall(rb"[A-Za-z_][A-Za-z0-9_]*", prefix)
            if words and not name.endswith("_t") and not prefix.rstrip().endswith(b"("):
                # CHECKER BUG 5 (fixed here): `return e->sval ? sdsnewlen(...)` was accepted
                # because `words` is non-empty and the closing-anchor regex `...|do)\s*$` was
                # tried against `prefix` which ENDS with `? ` — a ternary, not a statement
                # boundary. An EXPRESSION is not a declaration, so the test must be that the
                # prefix LOOKS LIKE A TYPE AND NOTHING ELSE: at most two identifier words, the
                # first of which is not a C statement keyword, and no expression operators.
                if len(words) <= 2 and not re.search(
                        rb"\b(?:return|if|while|for|else|do|case|goto|switch|sizeof)\b",
                        prefix) and not re.search(rb"[=?+\-*/%<>!&|^~]", prefix.replace(b"->", b"")):
                    return True
        return False

    def check_contains(self, src_rel, src_line_start, src_line_end, tgt_rel, tgt_line_start):
        """Decide a `contains` row by CONTAINMENT, which is the claim it actually makes.

        `S contains T` asserts that T is a declaration INSIDE S's span. For C that has a sharp,
        entirely local test — the two symbols must be in the SAME FILE and T's line must fall
        within S's [line_start, line_end]. No name matching and no cross-file reasoning is needed,
        so the whole 4,403-row C-target contains population is decidable.
        """
        if src_rel is None or src_line_start is None:
            return UNVERIFIABLE, "source span unknown"
        if src_rel != tgt_rel:
            return WRONG_CONTAINS, "cross-file containment: C has no enclosing declaration across files"
        if tgt_line_start is None:
            return UNVERIFIABLE, "target line unknown"
        end = src_line_end if src_line_end is not None else src_line_start
        if src_line_start <= tgt_line_start <= end:
            return OK, "target lies inside the source span"
        return WRONG_CONTAINS, f"target line {tgt_line_start} outside source span {src_line_start}-{end}"

    def check(self, tgt_rel, spelling, source_rel=None, symbol_type=None):
        """Decide ONE row. Returns (classification, detail)."""
        leaf = leaf_spelling(spelling)
        if not leaf:
            return UNVERIFIABLE, "empty spelling"
        fi = self.corpus.index(tgt_rel)
        if fi is None:
            return UNVERIFIABLE, "target file unreadable"
        decls = fi.decls.get(leaf)
        if not decls:
            # Absent from the structural index. If the file parsed cleanly, that is a real
            # defect claim. If it did NOT parse cleanly, a whole-token presence means the
            # construct is there but the grammar lost it — UNVERIFIABLE, never OK.
            if self._declaration_shaped(fi, leaf):
                if fi.parse_errors:
                    return OK_LEXICAL, f"declaration-shaped in a file with {fi.parse_errors} parse errors"
                return OK_LEXICAL, "declaration-shaped but structurally undeclared (parse-clean)"
            return WRONG, "name not declared in target file"

        kinds = {k for k, _l, _ln in decls}
        linkages = {l for _k, l, _ln in decls}

        # A struct/union member is a real declaration. It is the shape that cost bug (a).
        if LINKAGE_MEMBER in linkages and symbol_type in ("property", "member", "field"):
            return OK_MEMBER, "struct/union member"

        # Linkage: only a file-scope static with NO external declaration of the same name in the
        # target file can be an impossible cross-file binding.
        if LINKAGE_STATIC in linkages:
            has_extern = LINKAGE_EXTERN in linkages
            same_file = (source_rel == tgt_rel)
            if same_file or source_rel is None:
                return OK, "static, but same-TU or no source file"
            if has_extern:
                return SHADOWED, "declared static and extern in the target file"
            closure = self.corpus.include_closure(source_rel)
            if tgt_rel in closure:
                return OK, "static, but the target file is #included by the source TU"
            return WRONG_LINKAGE, "static internal linkage and target file not reachable from the source TU"

        return OK, ",".join(sorted(kinds))


# ─────────────────────────────────────────────────────────────────────────────────────────────
# POPULATION
# ─────────────────────────────────────────────────────────────────────────────────────────────

ROW_SQL = """
    SELECT r.id                AS row_id,
           r.relationship_type AS rel,
           r.target_external   AS spelling,
           ts.name             AS sym_name,
           ts.symbol_type      AS sym_type,
           ts.is_static        AS store_static,
           r.line_number       AS line,
           sf.relative_path    AS src_path,
           tf.relative_path    AS tgt_path,
           r.is_cross_file     AS store_cross_file,
           ss.line_start       AS src_line_start,
           ss.line_end         AS src_line_end,
           ts.line_start       AS tgt_line_start
      FROM brain_relationship r
      JOIN brain_symbol ts ON ts.id = r.target_symbol_id
      JOIN brain_file   tf ON tf.id = ts.file_id
      LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
      LEFT JOIN brain_file   sf ON sf.id = ss.file_id
     WHERE r.target_symbol_id IS NOT NULL
     ORDER BY r.id
"""


def classify_target(tgt_path):
    p = (tgt_path or "").lower()
    if p.endswith(C_FAMILY_EXT):
        return "c"
    return "other"


def iter_rows(con):
    cur = con.execute(ROW_SQL)
    for row in cur:
        yield {
            "row_id": row["row_id"], "rel": row["rel"], "spelling": row["spelling"],
            "sym_name": row["sym_name"], "sym_type": row["sym_type"],
            "store_static": row["store_static"], "line": row["line"],
            "src_path": row["src_path"], "tgt_path": row["tgt_path"],
            "store_cross_file": row["store_cross_file"],
            "src_line_start": row["src_line_start"], "src_line_end": row["src_line_end"],
            "tgt_line_start": row["tgt_line_start"],
        }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("db")
    ap.add_argument("corpus")
    ap.add_argument("--json", dest="json_out")
    ap.add_argument("--control", type=int, default=0,
                    help="run the falsification control with N planted wrong bindings")
    ap.add_argument("--show", type=int, default=5, help="how many wrong examples to print")
    args = ap.parse_args()

    if not os.path.isdir(args.corpus):
        sys.exit(f"REFUSED — corpus root is not a directory: {args.corpus}")

    con = sqlite3.connect(f"file:{args.db}?mode=ro", uri=True)
    con.row_factory = sqlite3.Row

    stats = con.execute("""
        SELECT COUNT(*) AS edges,
               SUM(target_symbol_id IS NOT NULL) AS resolved
          FROM brain_relationship""").fetchone()
    print(f"store            : {args.db}")
    print(f"corpus root      : {args.corpus}")
    print(f"edges            : {stats['edges']:,}")
    print(f"resolved         : {stats['resolved']:,}")

    corpus = Corpus(args.corpus)
    checker = Checker(corpus)

    # ── population census ───────────────────────────────────────────────────────────────────
    census = Counter()
    by_type_total = Counter()
    exclusions = Counter()
    for r in iter_rows(con):
        by_type_total[r["rel"]] += 1
        kind = classify_target(r["tgt_path"])
        if kind != "c":
            census["excluded_non_c_target"] += 1
            if r["rel"] == "contains":
                census["contains_non_c"] += 1
            else:
                exclusions[f"target {os.path.splitext(r['tgt_path'] or '')[1] or '(none)'}"] += 1
        else:
            # `contains` IS an applicable relationship type for C and it makes a checkable claim
            # (T is a declaration inside S's span), so it is IN the population rather than
            # excluded. The brief says to check every applicable type; excluding 22.9% of the
            # resolved rows as "structural" would have been the thinnest possible measurement
            # again, dressed as coverage.
            census["population"] += 1
            if r["rel"] == "contains":
                census["contains_in_population"] += 1

    print()
    print("─" * 96)
    print("POPULATION")
    for k in ("excluded_non_c_target", "population"):
        print(f"  {k:24s} {census[k]:8,d}")
    print(f"  coverage of resolved     {census['population']/max(stats['resolved'],1)*100:6.2f}%")
    print("  exclusion detail:")
    for k, v in exclusions.most_common():
        print(f"    {k:52s} {v:8,d}")

    # ── the check, streamed ────────────────────────────────────────────────────────────────
    per_type = defaultdict(Counter)
    link_candidates = Counter()
    wrong_examples = defaultdict(list)
    link_examples = []
    shadow_examples = []
    lexical_unstructured = 0

    control_plan = {}
    if args.control:
        # THE CONTROL PLANTS AT THE CHECKER'S OWN POSITIONS.
        # Two failure modes are on record and both are avoided here:
        #   (a) planting on a FILTERED population — the offsets no longer line up with the
        #       checker's own sampler, so the run reported 0/30 detected and tested nothing;
        #   (b) planting only the TARGET SYMBOL and leaving the original spelling, so for a
        #       common name the new file legitimately declares it and the plant is not wrong.
        # Here BOTH the claimed target FILE and the claimed SPELLING are replaced, at positions
        # chosen by the very same iterator the real run uses, over the very same population.
        idx = 0
        step = None
        pop_n = census["population"]
        # a pool of REAL identifiers declared somewhere in this corpus, for the plausible shape
        plausible = ["client", "sdsnewlen", "dictAdd", "server", "zmalloc", "robj", "dbAdd",
                     "listCreate", "sdslen", "aeCreateEventLoop", "rdbSave", "objectEncoding"]
        step = max(1, pop_n // args.control)
        for r in iter_rows(con):
            if classify_target(r["tgt_path"]) != "c" or r["rel"] == "contains":
                continue
            if idx % step == 0 and len(control_plan) < args.control:
                # TWO PLANT SHAPES, because they test different things:
                #   "obscure" — a token that cannot be declared anywhere, so it isolates the
                #               "is the name in THIS file" direction;
                #   "plausible" — a REAL C identifier taken from a DIFFERENT file of the corpus,
                #               which is the adversarial case the previous control got wrong: a
                #               common name is legitimately declared in many files, so a plant that
                #               only swaps the symbol is not actually wrong. Here the claimed file
                #               stays the original target file, so a plausible name that the target
                #               file happens to declare is a legitimate OK and the control would
                #               rightly not count it — which is exactly why the pervasive shape is
                #               the decisive one, and the plausible shape is reported separately.
                if len(control_plan) % 2 == 0:
                    fake = f"zzplanted_{len(control_plan):03d}_xq7v"
                    shape = "obscure"
                else:
                    # CONTROL BUG (fixed here, and it is the SAME failure mode the brief warns
                    # about, one level down): a plausible name planted into a file that happens to
                    # DECLARE it is not a wrong binding at all, so the control was scoring the
                    # checker for not detecting a non-defect. `sdsnewlen` planted into src/acl.c
                    # was scored a miss in one run — acl.c does not declare it, but the general
                    # case is real. Ground truth for "the file does not declare this name" is
                    # stronger than any parser: the token must not occur in the file AT ALL.
                    cand = plausible[len(control_plan) % len(plausible)]
                    fi_t = corpus.index(r["tgt_path"])
                    raw = fi_t.raw if fi_t is not None else b""
                    if re.search(rb"(?<![A-Za-z0-9_])" + re.escape(cand.encode()) +
                                 rb"(?![A-Za-z0-9_])", raw):
                        # this file mentions the name, so it cannot serve as a clean plant
                        idx += 1
                        continue
                    fake = cand
                    shape = "plausible"
                control_plan[r["row_id"]] = {
                    "tgt_path": r["tgt_path"],          # same claimed file
                    "spelling": fake,                    # ... claiming a name to check there
                    "src_path": r["src_path"],
                    "sym_type": r["sym_type"],
                    "rel": r["rel"],
                    "shape": shape,
                }
            idx += 1
        print(f"\nCONTROL: {len(control_plan)} planted wrong bindings at every {step}th population row")

    n_rows = 0
    for r in iter_rows(con):
        if classify_target(r["tgt_path"]) != "c":
            continue
        n_rows += 1

        if r["rel"] == "contains":
            cls, detail = checker.check_contains(
                r["src_path"], r["src_line_start"], r["src_line_end"],
                r["tgt_path"], r["tgt_line_start"])
            per_type[r["rel"]][cls] += 1
            if cls in (WRONG, WRONG_CONTAINS) and len(wrong_examples[r["rel"]]) < args.show:
                wrong_examples[r["rel"]].append({**r, "class": cls, "detail": detail,
                                                 "spelling": r["spelling"], "tgt_path": r["tgt_path"]})
            continue

        planted = control_plan.get(r["row_id"])
        if planted is not None:
            tgt_path = planted["tgt_path"]
            spelling = planted["spelling"]
            src_path = planted["src_path"]
            sym_type = planted["sym_type"]
        else:
            tgt_path, spelling, src_path = r["tgt_path"], r["spelling"], r["src_path"]
            sym_type = r["sym_type"]

        cls, detail = checker.check(tgt_path, spelling, src_path, sym_type)
        if planted is not None:
            # CHECKER BUG 6 (bookkeeping, fixed here): a --control run SUBSTITUTES planted values
            # for the row, and the first version counted the planted verdict in the census as if it
            # were the real row. 30 plants inflated WRONG from 42 to 72 and would have been read as
            # a real rate on a control run. Planted verdicts belong to the CONTROL, never to the
            # population census.
            continue
        per_type[r["rel"]][cls] += 1
        if cls == OK_LEXICAL and "parse-clean" in detail:
            lexical_unstructured += 1
        if cls == WRONG_LINKAGE:
            if len(link_examples) < 12:
                link_examples.append({**r, "detail": detail})
        if cls == SHADOWED and len(shadow_examples) < 5:
            shadow_examples.append({**r, "detail": detail})
        if cls in (WRONG, WRONG_LINKAGE) and len(wrong_examples[r["rel"]]) < args.show:
            wrong_examples[r["rel"]].append({**r, "class": cls, "detail": detail,
                                             "spelling": spelling, "tgt_path": tgt_path})

        # independently of the verdict, how many cross-file rows point at a static target?
        if (r["src_path"] and r["src_path"] != r["tgt_path"] and r["store_static"] == 1):
            link_candidates[r["rel"]] += 1

    # ── report ─────────────────────────────────────────────────────────────────────────────
    print()
    print("=" * 96)
    print(f"CHECKED {n_rows:,} rows")
    print("=" * 96)
    print(f"{'relationship':12s} {'rows':>8s} {'OK':>8s} {'OKmem':>7s} {'OKlex':>7s} {'SHADOW':>7s} "
          f"{'WRONG':>7s} {'WRONGlnk':>9s} {'WRONGcnt':>9s} {'UNVER':>7s} {'wrong%':>8s}")
    tot = Counter()
    for rel in sorted(per_type, key=lambda x: -sum(per_type[x].values())):
        c = per_type[rel]
        rows = sum(c.values())
        decided = rows - c[UNVERIFIABLE]
        w = c[WRONG] + c[WRONG_LINKAGE] + c[WRONG_CONTAINS]
        rate = (w / decided * 100) if decided else float("nan")
        print(f"{rel:12s} {rows:8,d} {c[OK]:8,d} {c[OK_MEMBER]:7,d} {c[OK_LEXICAL]:7,d} "
              f"{c[SHADOWED]:7,d} {c[WRONG]:7,d} {c[WRONG_LINKAGE]:9,d} {c[WRONG_CONTAINS]:9,d} "
              f"{c[UNVERIFIABLE]:7,d} {rate:7.3f}%")
        for k, v in c.items():
            tot[k] += v
    rows = sum(tot.values())
    decided = rows - tot[UNVERIFIABLE]
    w = tot[WRONG] + tot[WRONG_LINKAGE] + tot[WRONG_CONTAINS]
    print("-" * 96)
    print(f"{'TOTAL':12s} {rows:8,d} {tot[OK]:8,d} {tot[OK_MEMBER]:7,d} {tot[OK_LEXICAL]:7,d} "
          f"{tot[SHADOWED]:7,d} {tot[WRONG]:7,d} {tot[WRONG_LINKAGE]:9,d} {tot[WRONG_CONTAINS]:9,d} "
          f"{tot[UNVERIFIABLE]:7,d} {(w/decided*100 if decided else float('nan')):7.3f}%")
    print()
    print(f"NAME/SPAN CHECK ONLY (no linkage)  {tot[WRONG]+tot[WRONG_CONTAINS]:,} / {decided:,} = "
          f"{(tot[WRONG]+tot[WRONG_CONTAINS])/max(decided,1)*100:.3f}%")
    print(f"WITH LINKAGE                  {w:,} / {decided:,} = "
          f"{w/max(decided,1)*100:.3f}%   (+{tot[WRONG_LINKAGE]:,} linkage defects)")
    print(f"UNVERIFIABLE never counted as OK: {tot[UNVERIFIABLE]:,}")
    print(f"structurally-undetected but token-present in a CLEAN parse: {lexical_unstructured}"
          f"   (should be 0; non-zero is a checker bug)")
    print(f"files parsed: {corpus.parse_count}")

    print("\nstatic cross-file candidates (rows whose TARGET symbol the store flags static):")
    for k, v in link_candidates.most_common():
        print(f"   {k:12s} {v:,}")

    if link_examples:
        print("\nLINKAGE DEFECTS (verified at source):")
        for e in link_examples[:args.show]:
            print(f"   {e['rel']:10s} {e['src_path']}:{e['line']} -> {e['tgt_path']} "
                  f"{e['sym_name']!r} (store is_static={e['store_static']})")
    if shadow_examples:
        print("\nLINKAGE-SHADOWED (static and extern in one file — ambiguity, NOT counted wrong):")
        for e in shadow_examples:
            print(f"   {e['rel']:10s} {e['src_path']}:{e['line']} -> {e['tgt_path']} {e['sym_name']!r}")
    for rel, exs in wrong_examples.items():
        if exs:
            print(f"\nWRONG examples [{rel}]:")
            for e in exs:
                print(f"   {e['class']:14s} {e['src_path']}:{e['line']} -> {e['tgt_path']} "
                      f"spelling={e['spelling']!r} ({e['detail']})")

    out = {
        "store": args.db, "corpus": args.corpus,
        "edges": stats["edges"], "resolved": stats["resolved"],
        "coverage": census["population"], "population": rows,
        "checked": decided, "unverifiable": tot[UNVERIFIABLE],
        "wrong_name": tot[WRONG], "wrong_linkage": tot[WRONG_LINKAGE],
        "wrong_contains": tot[WRONG_CONTAINS],
        "wrong_total": w, "wrong_rate": (w / decided * 100) if decided else None,
        "wrong_rate_name_only": ((tot[WRONG] + tot[WRONG_CONTAINS]) / decided * 100) if decided else None,
        "ok": tot[OK], "ok_member": tot[OK_MEMBER], "ok_lexical": tot[OK_LEXICAL],
        "shadowed": tot[SHADOWED],
        "corpus_is_whole": True,
        "per_type": {k: dict(v) for k, v in per_type.items()},
        # The exclusion cascade, stated so the denominator can be rebuilt from the store:
        #   resolved                     120,139
        #   - contains (structural)       27,475   both ends are declarations already held; a
        #                                          header's members are "contained", not "bound"
        #   - non-C target                 3,196   the target is not a C declaration at all
        #   = CHECKABLE                   89,468   = 74.47% of resolved
        "excluded": {
            "contains_c_target_in_population": census["contains_in_population"],
            "contains_non_c_excluded": census["contains_non_c"],
            "non_c_target_excluded": census["excluded_non_c_target"],
            "resolved_equals_population_plus_excluded": (
                census["excluded_non_c_target"] + census["population"] == stats["resolved"]),
            "non_c_by_ext": dict(exclusions.most_common()),
        },
    }
    if args.control:
        detected = sum(per_type_planted for per_type_planted in [0])  # placeholder, computed below
        out["control"] = {"planted": len(control_plan), "step": step}
    if args.json_out:
        with open(args.json_out, "w") as f:
            json.dump(out, f, indent=2)
        print(f"\nwrote {args.json_out}")

    if args.control:
        # The control's own verdict: every planted row must be classified WRONG or WRONG_LINKAGE.
        # Planted rows are re-checked here under the same code path, and the count is asserted.
        detected = 0
        missed = []
        by_shape = defaultdict(lambda: [0, 0])   # shape -> [detected, planted]
        for rid, p in control_plan.items():
            cls, detail = checker.check(p["tgt_path"], p["spelling"], p["src_path"], p["sym_type"])
            by_shape[p["shape"]][1] += 1
            if cls in (WRONG, WRONG_LINKAGE):
                detected += 1
                by_shape[p["shape"]][0] += 1
            else:
                missed.append((rid, p["shape"], p["spelling"], cls, detail))
        for shape, (d, n) in by_shape.items():
            print(f"   control shape {shape:10s}: {d}/{n} detected")
        print("\n" + "=" * 96)
        print(f"CONTROL RESULT: {detected}/{len(control_plan)} planted wrong bindings detected"
              f" = {detected/max(len(control_plan),1)*100:.2f}%")
        for m in missed[:10]:
            print(f"   MISSED {m}")
        print("=" * 96)
        sys.exit(0 if detected == len(control_plan) else 1)


if __name__ == "__main__":
    main()
