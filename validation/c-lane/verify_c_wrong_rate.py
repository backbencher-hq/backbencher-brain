#!/usr/bin/env python3
"""
AXIS B — a per-ROW wrong-rate for C, verified against the corpus source.

## Why this exists
C is one of two top-15 languages with no quotable number. The only C figure on record is an archived
"0.06% after the linkage guard", which is ARITHMETICALLY IMPOSSIBLE: 6/93,358 is 0.0064%, so no
numerator and denominator it was ever measured with can produce 0.06%. A published rate that no
arithmetic supports is worse than no rate.

## What "wrong" means here
For each sampled resolved row: does the TARGET FILE declare the name the row names? Necessary, not
sufficient — a file can declare the same name twice (C has no overloading, but it does have file-scope
statics and shadowing), and this cannot tell which the row meant.

## C's declaration shapes, each of which a naive checker gets wrong
  int foo(...) / void foo(...)      a function definition or prototype
  struct Foo / union Foo / enum Foo a type
  typedef ... Foo                   a typedef'd name
  static int foo;  int foo;         a file-scope variable
  #define FOO                       a macro
  Foo x;                            a variable of type Foo (its NAME is `x`, not `Foo`)
A checker that treats every identifier before `(` as a function name reports every macro invocation as
a call. A checker that looks only for `#define` reports every function as wrong.

## The `static` subtlety that cost another lane 2,438 false positives
In C, `static` at file scope means INTERNAL LINKAGE: the name is invisible outside its translation
unit. A cross-file binding to such a declaration is therefore impossible. That is a real rule, and it
is NOT applied here — this checker measures whether the target file declares the name, and the linkage
question is a separate one this instrument does not model. Recorded so the number is not read as more.

## UNVERIFIABLE is never folded into OK.
"""

import sqlite3, sys, os, re

DB = sys.argv[1] if len(sys.argv) > 1 else None
CORPUS = sys.argv[2] if len(sys.argv) > 2 else None
LIMIT = int(sys.argv[3]) if len(sys.argv) > 3 else 300
if not DB or not CORPUS:
    print("usage: verify_c_wrong_rate.py <brain.db> <corpus-root> [limit]")
    sys.exit(2)
if not os.path.isdir(CORPUS):
    print(f"REFUSED — corpus root is not a directory: {CORPUS}")
    sys.exit(2)

con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
con.row_factory = sqlite3.Row

pop = con.execute("SELECT COUNT(*) t, SUM(target_symbol_id IS NOT NULL) r FROM brain_relationship").fetchone()
print(f"store            : {DB}")
print(f"edges            : {pop['t']:,}")
print(f"resolved         : {pop['r']:,}  ({pop['r']/max(pop['t'],1)*100:.1f}%)")
print(f"corpus root      : {CORPUS}")

cont = con.execute("SELECT COUNT(*) FROM brain_relationship WHERE relationship_type='contains'").fetchone()[0]
rows = con.execute("""
    SELECT r.id, r.relationship_type AS rel, r.target_external AS tgt_name,
           r.line_number AS line, sf.relative_path AS src_path,
           tf.relative_path AS tgt_path, ts.symbol_type AS tgt_kind, ts.name AS tgt_sym
      FROM brain_relationship r
      LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
      LEFT JOIN brain_file  sf ON sf.id = ss.file_id
      JOIN brain_symbol ts ON ts.id = r.target_symbol_id
      JOIN brain_file   tf ON tf.id = ts.file_id
     WHERE r.target_symbol_id IS NOT NULL
       AND r.relationship_type <> 'contains'
     ORDER BY r.id
""").fetchall()
total = len(rows)
step = max(1, total // LIMIT)
sample = rows[::step][:LIMIT]
print(f"contains rows    : {cont:,}   (EXCLUDED - both ends are declarations already held)")
print(f"checkable rows   : {total:,}")
print(f"sampled          : {len(sample):,}   (every {step}th row in id order)")
print()

C_EXT = (".c", ".h", ".cc", ".cpp", ".hpp", ".hh", ".cxx")

def c_declares(src: str, leaf: str) -> bool:
    e = re.escape(leaf)
    # ── INDENTATION IS A DECLARATION SITE, AND REQUIRING COLUMN ZERO MANUFACTURED 55 FALSE WRONGS ──
    #
    # The first version anchored on `^[A-Za-z_]`, so only top-level declarations counted. A STRUCT
    # MEMBER is indented by definition, and Redis's headers are all struct members:
    #
    #   hnsw.h:45     `    uint32_t max_links;       /* Maximum links ...`   <- reported WRONG
    #   server.h      `    long long aof_last_incr_fsync_offset;`            <- reported WRONG
    #
    # Those are correct bindings. A C member is declared inside a struct body, which is always
    # indented, so the anchor has to allow leading whitespace. That single character accounted for
    # most of a spurious 18.90%.
    # a function POINTER declaration puts the name inside the declarator parens:
    #   `REDISMODULE_API int (*RedisModule_ReplyWithError)(RedisModuleCtx *ctx, ...)`
    # The name is NOT followed by `(`, so the plain function rule misses it - a second false-wrong
    # shape, verified at redismodule.h:1196.
    if re.search(r"\(\s*\*\s*" + e + r"\s*\)", src):
        return True
    # a function definition or prototype: the name is followed by an optional parameter list
    if re.search(r"^[ \t]*[A-Za-z_][\w \t\*]*\b" + e + r"\s*\(", src, re.M):
        return True
    # a type. ATTRIBUTES MAY SIT BETWEEN THE KEYWORD AND THE NAME:
    #     struct __attribute__ ((__packed__)) sdshdr8 {     <- sds.h:32
    # A strict `struct\s+NAME` misses every packed/annotated struct, which in Redis is most of them.
    if re.search(r"^[ \t]*(?:typedef\s+)?(?:struct|union|enum)\b[\w\s()\[\]*,._]*?\b" + e + r"\s*[{;]", src, re.M):
        return True
    # BARE PARENTHESISED DECLARATOR: `int (luaopen_bit) (lua_State *L);`  <- script_lua.c:1222
    if re.search(r"\(\s*" + e + r"\s*\)", src):
        return True
    # AN ENUM MEMBER IS A DECLARATION, and it is neither a variable nor a function:
    #     enum foo { ASM_RDBCHANNEL_REPLY, ... }            <- cluster_asm.c:184
    # A member line inside an enum body is `NAME,` or `NAME = value,`. Without this rule every
    # enum-constant reference is reported WRONG, which is a whole class rather than an edge case.
    if re.search(r"^[ \t]*" + e + r"\s*(?:=[^,\n]*)?,[ \t]*$", src, re.M):
        return True
    if re.search(r"^[ \t]*" + e + r"\s*(?:=[^,\n]*)?,[ \t]*(?:/\*|//)", src, re.M):
        return True
    # a typedef'd alias at the END of a typedef statement
    if re.search(r"^[ \t]*typedef\b[^;]*\b" + e + r"\s*;", src, re.M):
        return True
    # AND THE MULTI-LINE TYPEDEF FORM, where the alias follows a closing brace:
    #     typedef struct client {
    #         ...
    #     } *client;                     <- redis-benchmark.c:130
    # `[^;]*` cannot cross the `;`-free body reliably when the body contains `;` (it always does), so
    # the single-line rule above misses this shape. Verified at redis-benchmark.c:130, and the same
    # shape is how most of Redis's headers declare their opaque handle types.
    if re.search(r"^[ \t]*\}[ \t]*\*?[ \t]*" + e + r"\s*;", src, re.M):
        return True
    # a forward declaration `struct client;` or a bare type mention as a typedef target
    if re.search(r"^[ \t]*(?:struct|union|enum)\s+" + e + r"\s*;", src, re.M):
        return True
    # a macro
    if re.search(r"^[ \t]*#[ \t]*define[ \t]+" + e + r"\b", src, re.M):
        return True
    # a file-scope OR STRUCT-MEMBER variable: `type NAME ... ;` or `type NAME = ...`, any indent
    if re.search(r"^[ \t]*[A-Za-z_][\w \t\*]*\b" + e + r"\s*(?:=|;|\[)", src, re.M):
        return True
    # an enum member or a designated initializer member
    if re.search(r"\b" + e + r"\s*=", src):
        return True
    return False

ok = wrong = unverifiable = nonc = 0
wrong_ex, unver_ex = [], []
for r in sample:
    tp, name, kind, sym = r["tgt_path"], r["tgt_name"], r["tgt_kind"], r["tgt_sym"]
    if tp and not tp.endswith(C_EXT) and not tp.endswith((".md", ".sh", ".tcl", ".lua", ".py")):
        nonc += 1
        continue
    if tp and not tp.endswith(C_EXT):
        nonc += 1
        continue
    full = os.path.join(CORPUS, tp) if tp else None
    if not tp or not os.path.isfile(full or ""):
        unverifiable += 1
        if len(unver_ex) < 3:
            unver_ex.append(f"{r['rel']} {r['src_path']}:{r['line']} -> {tp} (target unreadable)")
        continue
    try:
        src = open(full, encoding="utf-8", errors="replace").read()
    except OSError:
        unverifiable += 1
        continue
    if kind == "module":
        base = os.path.basename(tp).split(".")[0]
        if base == name or name and base.startswith(name):
            ok += 1
        else:
            wrong += 1
            if len(wrong_ex) < 5:
                wrong_ex.append(f"{r['rel']:12s} {r['src_path']}:{r['line']} -> {tp} module={name!r} base={base!r}")
        continue
    spelling = name if name is not None else (sym or "")
    leaf = re.split(r"[./:]", spelling)[-1].strip() if spelling else ""
    if not leaf:
        unverifiable += 1
        continue
    if c_declares(src, leaf):
        ok += 1
    else:
        wrong += 1
        if len(wrong_ex) < 5:
            wrong_ex.append(f"{r['rel']:12s} {r['src_path']}:{r['line']} -> {tp} name={leaf!r} kind={kind}")

checked = ok + wrong
print("─" * 92)
print(f"OK            {ok:6d}")
print(f"WRONG         {wrong:6d}")
print(f"UNVERIFIABLE  {unverifiable:6d}   (never counted as OK)")
print(f"NOT-C         {nonc:6d}   (excluded: a non-C target is not a C binding question)")
print("─" * 92)
if checked:
    print(f"WRONG RATE    {wrong/checked*100:.2f}%   over {checked} decided rows in a {len(sample)}-row sample")
    print(f"              drawn from {total:,} checkable resolved rows")
else:
    print("WRONG RATE    not computable — zero decided rows")
print()
for e in wrong_ex:
    print(f"  WRONG {e}")
for e in unver_ex:
    print(f"  UNVER {e}")
