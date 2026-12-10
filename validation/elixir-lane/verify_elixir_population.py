#!/usr/bin/env python3
"""
AXIS B — a WHOLE-POPULATION wrong rate for elixir, verified per row against the corpus.

The published figure is "0.00% (0 of 194)" — 194 sampled rows out of 4,062 resolved. That is the
smallest denominator in the fleet, and zero-in-194 only bounds the true rate below ~1.55%. This
instrument judges EVERY resolved row instead, so the rate is a measurement rather than a bound.

## WHAT THE SAMPLED INSTRUMENT WAS ACTUALLY MEASURING — three bugs, and the one that mattered most

The old checker (verify_elixir_wrong_rate.py) fixed three real defects and then reported 0.00%.
The three are kept here because they are still true statements about Elixir (and are re-derived,
not copied):

  (a) `Plug.HTMLTest.iodata_escape/1` is module Plug.HTMLTest, function iodata_escape, arity 1.
      Splitting the spelling on [./:] takes the LAST segment, which is "1" — not a name.
  (b) A module name and its file name are different spellings: `Plug.Conn.AlreadySentError` lives
      in `conn.ex` (nested) or `already_sent_error.ex` (CamelCase -> snake_case).
  (c) A nested module is declared INSIDE another file, so the basename says "conn" while the
      module name says "AlreadySentError"; both are correct.

THE FOURTH BUG IS WHY THE OLD NUMBER WAS 0.00% AND NOT A MEASUREMENT. Its decision was
(`verify_elixir_wrong_rate.py:195`):

      if elixir_declares(src, leaf) or leaf in decls.get(tp, set()):

and `decls` is built at line 82-85 from `brain_symbol` — the STORE. For every resolved row the
target symbol is by construction a row of `brain_symbol` in its own file, so the second disjunct is
true for all 2,907 checkable rows unconditionally. A row could only be marked WRONG if the STORE
contradicted itself. Measured: 2,907 of 2,907 rows satisfy it. The instrument was a tautology with
a corpus check bolted on, and the corpus check almost never got to speak. This file removes it:
every verdict below is decided from CORPUS TEXT, and the store contributes only the CLAIM under
test (which file, which line, which name).

## The rule that keeps the number honest
UNVERIFIABLE is NEVER counted as OK. A rate computed by folding unverifiable rows into the good
half is a claim about the instrument, not about the code. Every unverifiable row is named with its
reason.

## Two independent facts per row, because one of them can be satisfiable by accident
  F1  THE CLAIM IS WHERE IT SAYS IT IS. The target symbol must be a real declaration in the target
      file at the recorded line — checked by reading the corpus, not the store.
  F2  THE SITE SAYS IT. The recorded source line must actually contain the spelling the row
      asserts, in the grammatical position that relationship type means. A row whose target is
      real but whose site line has no such reference is a MIS-BINDING, and MIS-BINDING is what a
      wrong rate is supposed to count.
"""

import sqlite3
import sys
import os
import re
import json
import collections

DB = sys.argv[1] if len(sys.argv) > 1 else None
CORPUS = sys.argv[2] if len(sys.argv) > 2 else None
MODE = sys.argv[3] if len(sys.argv) > 3 else "population"   # population | control | pertype
VERBOSE_WRONG = int(sys.argv[4]) if len(sys.argv) > 4 else 0

if not DB or not CORPUS:
    print("usage: verify_elixir_population.py <brain.db> <corpus-root> [mode] [wrong-limit]")
    print("       <corpus-root> is MANDATORY: without it every row reads UNVERIFIABLE and the")
    print("       script would report a clean rate for a check that never ran.")
    sys.exit(2)
if not os.path.isdir(CORPUS):
    print(f"REFUSED — corpus root is not a directory: {CORPUS}")
    sys.exit(2)

con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
con.row_factory = sqlite3.Row

# ═══════════════════════════════════════════════════════════════════════════════════════════════
# CORPUS ACCESS — every verdict reads source text. A file is read once, and a failed read is a
# stated UNVERIFIABLE rather than a silent OK.
# ═══════════════════════════════════════════════════════════════════════════════════════════════
_lines_cache = {}
_read_fail = {}


def src_lines(rel):
    """Corpus lines for a store-relative path, or None if unreadable/absent."""
    if rel in _lines_cache:
        return _lines_cache[rel]
    full = os.path.join(CORPUS, rel)
    try:
        with open(full, encoding="utf-8", errors="replace") as fh:
            v = fh.read().split("\n")
    except OSError as e:
        _read_fail[rel] = f"{type(e).__name__}: {e}"
        v = None
    _lines_cache[rel] = v
    return v


def site_line(rel, lineno):
    ls = src_lines(rel) if rel else None
    if ls is None or not lineno or not (1 <= lineno <= len(ls)):
        return None
    return ls[lineno - 1]


# ═══════════════════════════════════════════════════════════════════════════════════════════════
# SPELLING — (a) and (b) above, applied to the row's own target_external.
# ═══════════════════════════════════════════════════════════════════════════════════════════════
ARITY_RE = re.compile(r"/(\d+)$")


def spelling_parts(spelling):
    """(leaf, arity, qualified-owner) from an Elixir/Erlang declaration spelling.

    `Plug.HTMLTest.iodata_escape/1` -> ("iodata_escape", 1, "Plug.HTMLTest")
    `Plug.init`                     -> ("init", None, "Plug")
    `plug_multipart:parse/2`        -> ("parse", 2, "plug_multipart")
    `call`                          -> ("call", None, None)
    """
    s = (spelling or "").strip()
    if not s:
        return "", None, None
    arity = None
    m = ARITY_RE.search(s)
    if m:
        arity = int(m.group(1))
        s = s[: m.start()]
    # Erlang spells the module with a leading atom colon and a `:` separator.
    if ":" in s:
        owner, leaf = s.rsplit(":", 1)
    elif "." in s:
        owner, leaf = s.rsplit(".", 1)
    else:
        owner, leaf = None, s
    leaf = leaf.strip().lstrip(":")
    return leaf, arity, (owner.strip().lstrip(":") if owner else None)


def camel_to_snake(camel):
    s1 = re.sub(r"(.)([A-Z][a-z]+)", r"\1_\2", camel)
    return re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", s1).lower()


# ═══════════════════════════════════════════════════════════════════════════════════════════════
# F1 — IS THE TARGET A REAL DECLARATION, AT THE RECORDED LINE, IN THE CORPUS?
#
# Written from Elixir's declaration grammar, not from the store's symbol table. A declaration can
# span lines (`def foo(a,\n  b) do`), can omit parens (`def foo do`), can be a behaviour callback
# (`@callback foo(x) :: y`), or can be a struct field (`defstruct [:a, :b]` / `defexception k: v`).
# ═══════════════════════════════════════════════════════════════════════════════════════════════
def window(rel, lineno, before=2, after=2):
    ls = src_lines(rel)
    if ls is None or not lineno:
        return None
    lo = max(0, lineno - 1 - before)
    hi = min(len(ls), lineno + after)
    return "\n".join(ls[lo:hi])


def declares_module_in(rel, module_name, lineno):
    r"""Is `defmodule <...module_name>` at (or wrapping) the recorded line?

    The qualifier part is `(?:[A-Z]\w*\.)*`, NOT `[A-Z][\w.]*`. The greedy form swallowed the
    whole name `AlreadySentError` and then had nothing left to match against, so every nested
    module in conn.ex read as undeclared — 50 correct `instantiates`/`raise` edges called WRONG.
    A nested module is spelled BARE in its own file (`defmodule AlreadySentError do`) and fully
    qualified from outside, so the last segment is what the source has to contain.
    """
    w = window(rel, lineno)
    if w is None:
        return False
    tail = module_name.split(".")[-1]
    # `defprotocol Plug.Exception do` declares the very identity an `implements` edge names, and
    # it is NOT a defmodule. Requiring defmodule called both `defimpl Plug.Exception` edges WRONG.
    if re.search(r"\b(?:defmodule|defprotocol)\s+(?:[A-Z]\w*\.)*" + re.escape(tail) + r"\b", w):
        return True
    # `defimpl Plug.Exception, for: ActionableError do` DECLARES a module too, and Elixir names it
    # `<Protocol>.<full name of the for-type>` — so `Plug.Exception.Plug.DebuggerTest.
    # ActionableError` is exactly the module this line creates. Accepting only defmodule/
    # defprotocol called that symbol (and 3 edges onto it) undeclared.
    return re.search(r"\bdefimpl\b[^\n]*\bfor:\s*(?:[A-Z]\w*\.)*" + re.escape(tail) + r"\b", w) is not None


def declares_function_in(rel, name, lineno):
    """A function/macro/guard/delegate declaration, or a behaviour callback of this name."""
    w = window(rel, lineno)
    if w is None:
        return False
    base = re.sub(r"[?!]$", "", name)
    esc = re.escape(base)
    pat = (
        r"\bdef(?:p|macro|macrop|delegate|guard|guardp)?\s+" + esc + r"[?!]?(?=\s|[\(,\)])"
        r"|@(?:callback|macrocallback|type|typep|opaque)\s+" + esc + r"[?!]?\s*[\(:]"
        r"|@(?:callback|macrocallback|type|typep|opaque)\s+" + esc + r"[?!]?\b"
    )
    return re.search(pat, w) is not None


def struct_field_names(rel):
    """Every field name declared by a defstruct/defexception/@type in the file.

    Bracket-balanced rather than line-based: `defstruct adapter: {...},\n  method: "GET", ...`
    continues for twenty lines in conn.ex, and a line-local regex finds only `adapter`.
    """
    key = ("fields", rel)
    if key in _lines_cache:
        return _lines_cache[key]
    ls = src_lines(rel)
    out = set()
    if ls is None:
        _lines_cache[key] = out
        return out
    text = "\n".join(ls)
    for m in re.finditer(r"\b(?:defstruct|defexception)\b", text):
        i = m.end()
        depth = 0
        seg = []
        while i < len(text):
            ch = text[i]
            if ch in "[({":
                depth += 1
            elif ch in "])}":
                depth -= 1
                if depth < 0:
                    break
            if ch == "\n":
                # a defstruct/defexception literal ends at bracket balance 0 followed by a
                # newline that starts a new top-level form
                if depth <= 0 and re.match(r"\s*(?:def|@|end\b|#)", text[i + 1: i + 40] or ""):
                    break
                if depth <= 0 and re.match(r"\n", text[i + 1: i + 2] or ""):
                    break
            seg.append(ch)
            i += 1
        s = "".join(seg)
        for f in re.finditer(r"(?<![\w:.])([a-z_]\w*[?!]?)\s*:(?!:)", s):
            out.add(f.group(1))
        for f in re.finditer(r"(?<![\w:.]):([a-z_]\w*[?!]?)(?=\s*[,\]\}]|\s*$)", s):
            out.add(f.group(1))
    for m in re.finditer(r"@(?:type|typep|opaque)\s+([a-z_]\w*[?!]?)", text):
        out.add(m.group(1))
    _lines_cache[key] = out
    return out


CHARLIT = re.compile(r"\?(?:\\\\|\\x\{?[0-9A-Fa-f]+\}?|\\[a-z]+|.)")


def _at_char_lit(text, i):
    """Is position `i` the start of an Elixir character literal `?x`?

    A `?` is a character literal only where an EXPRESSION starts. The `?` in a predicate name
    (`quoted?`, `halted?`) is a suffix on an identifier, and treating it as a literal made
    `_skip_char_lit` swallow the following comma — which merged two parameters (`... quoted?, len`
    became one) and reported a correct call as an arity defect (utils.ex:368).
    """
    if i >= len(text) or text[i] != "?":
        return False
    if i > 0 and (text[i - 1].isalnum() or text[i - 1] in "_)]}"):
        return False
    nxt = text[i + 1: i + 2]
    if not nxt:
        return False
    if nxt.isalnum() or nxt == "_":
        return False
    return True


def _skip_char_lit(text, i):
    """Length of the Elixir character literal starting at `text[i]` (a `?`), or 0.

    `?]`, `?[`, `?)`, `?(`, `?{`, `?}` ARE character literals in Elixir, and `defp f(<<?], ?[,
    rest::binary>>, ...)` is a real corpus head (query.ex:245). A bracket counter that does not
    skip them sees a stray `]` and unbalances, which split a 7-parameter head into 8 and reported
    correct recursive calls as arity defects.
    """
    if i >= len(text) or text[i] != "?":
        return 0
    nxt = text[i + 1: i + 2]
    if not nxt:
        return 0
    if nxt == "\\":
        m = re.match(r"\\(?:x\{?[0-9A-Fa-f]+\}?|[a-z]{1,7}|.)", text[i + 1:])
        return 1 + (len(m.group(0)) if m else 2)
    if nxt.isalnum() or nxt == "_":
        return 0        # `?x` only when the next char is not the start of an identifier tail
    return 2


def declared_arity_range(rel, name, lineno):
    """(min_arity, max_arity) of a def head, counting default arguments (`x \\\\ []`).

    Elixir's default arguments mean a declared `def run(conn, plugs, opts \\\\ [])` is callable at
    arity 2 AND 3. A checker that compared arity for equality would call a perfect binding WRONG;
    measured: 188 of 1,282 arity-spelled calls would have been falsely wrong.
    """
    # Elixir formatters wrap a long parameter list across many lines (`defp reduce(\n conn,\n ...`),
    # so the head must be read from the declaration line to the end of the file and then cut at the
    # balanced closing paren. A 3-line window truncated 8-parameter heads to 3 and reported a
    # correct recursive call as an arity defect.
    ls = src_lines(rel)
    if ls is None or not lineno or not (1 <= lineno <= len(ls)):
        return None
    w = "\n".join(ls[lineno - 1:])
    base = re.sub(r"[?!]$", "", name)
    head = re.search(r"\bdef(?:p|macro|macrop|delegate|guard|guardp)?\s+" + re.escape(base) + r"[?!]?\s*(\()?", w)
    if not head:
        return None
    if not head.group(1):
        return (0, 0)   # `def foo do` — zero explicit parameters
    # Walk the parameter list from the opening paren. Elixir's BINARY syntax `<<h, t::binary>>`
    # puts a comma inside a bracket pair that is NOT `([{`, so `<<`/`>>` must be counted too —
    # without them `defp f(<<h, t::binary>>, a, b, c)` split into five parameters instead of four
    # and every recursive binary-pattern call in cookies.ex read as an arity defect.
    start = w.find("(", head.start())
    depth = 0
    i = start
    buf = []
    while i < len(w):
        if _at_char_lit(w, i):
            n = _skip_char_lit(w, i)
            if n:
                buf.append(w[i: i + n])
                i += n
                continue
        two = w[i: i + 2]
        if two == "<<":
            depth += 1
            buf.append("<<")
            i += 2
            continue
        if two == ">>":
            depth -= 1
            if depth == 0:
                break
            buf.append(">>")
            i += 2
            continue
        c = w[i]
        if c in "([{":
            depth += 1
            if depth > 1:
                buf.append(c)
        elif c in ")]}":
            depth -= 1
            if depth == 0:
                break
            buf.append(c)
        else:
            buf.append(c)
        i += 1
    params = "".join(buf)
    if not params.strip():
        return (0, 0)
    # split top-level commas, with the same binary-bracket accounting
    parts, depth, cur = [], 0, []
    j = 0
    while j < len(params):
        if _at_char_lit(params, j):
            n = _skip_char_lit(params, j)
            if n:
                cur.append(params[j: j + n])
                j += n
                continue
        two = params[j: j + 2]
        if two == "<<":
            depth += 1
            cur.append("<<")
            j += 2
            continue
        if two == ">>":
            depth -= 1
            cur.append(">>")
            j += 2
            continue
        c = params[j]
        if c in "([{":
            depth += 1
        elif c in ")]}":
            depth -= 1
        if c == "," and depth == 0:
            parts.append("".join(cur))
            cur = []
        else:
            cur.append(c)
        j += 1
    if "".join(cur).strip():
        parts.append("".join(cur))
    total = len(parts)
    defaults = sum(1 for p in parts if re.search(r"\\\\", p))
    return (total - defaults, total)


# ═══════════════════════════════════════════════════════════════════════════════════════════════
# F2 — THE SITE. Does the recorded source line assert what the row claims, in the grammatical
# position that vector means? Each predicate is the language fact the relationship type encodes.
# ═══════════════════════════════════════════════════════════════════════════════════════════════
def mentions(line, token):
    """Does the line name this identifier as an identifier?

    The lookbehind excludes a word character ONLY. An earlier version also excluded `.`, on the
    theory that `Plug.Conn.Query.encode()` "does not mention encode" — which marked 387 perfectly
    good qualified calls WRONG. A dotted callee is exactly how Elixir spells a remote call; the dot
    is the separator between the module and the function, not evidence against the name.
    """
    return token and line is not None and re.search(r"(?<![\w])" + re.escape(token) + r"(?![\w])", line) is not None


def site_mentions_module(line, module_spelling):
    """A module can appear by its full name or by its last segment if the file aliased it."""
    if line is None or not module_spelling:
        return False
    if module_spelling in line:
        return True
    tail = module_spelling.split(".")[-1]
    return re.search(r"(?<![\w.])" + re.escape(tail) + r"(?![\w])", line) is not None


def site_is_field_read(line, field):
    """`conn.status` — a lower-case receiver dotted with the field and NOT called.

    This is the exact shape the analyzer documents (real-elixir-analyzer.ts, ELIXIR_FIX2-U1): a
    `dot` call with no arguments whose receiver starts lower-case is a field READ; an upper-case
    receiver is a module and belongs to `calls`. A parenthesised `conn.foo()` is an invocation.
    """
    if line is None or not field:
        return False
    # The receiver may be a bare variable (`conn.status`), a call's result
    # (`put_status(conn, nil).status`) or a subscript (`params["name"].body`). All three are
    # member reads; only a trailing `(` after the field makes it an invocation instead.
    return re.search(
        r"(?:[a-z_]\w*[?!]?|[)\]}])\s*\.\s*" + re.escape(field) + r"[?!]?(?!\s*\(|\w)", line
    ) is not None


# ═══════════════════════════════════════════════════════════════════════════════════════════════
# ROW LOADING
# ═══════════════════════════════════════════════════════════════════════════════════════════════
REL_SQL = """
    SELECT r.id AS rid,
           r.relationship_type AS rel,
           r.target_external   AS tgt_ext,
           r.line_number       AS line,
           r.evidence_class    AS ev,
           sf.relative_path    AS src_path,
           ss.name             AS src_name,
           ss.qualified_name   AS src_qname,
           ss.symbol_type      AS src_kind,
           ss.line_start       AS src_ls,
           ss.line_end         AS src_le,
           tf.relative_path    AS tgt_path,
           ts.name             AS tgt_name,
           ts.qualified_name   AS tgt_qname,
           ts.symbol_type      AS tgt_kind,
           ts.line_start       AS tgt_ls,
           ts.scope_kind       AS tgt_scope
      FROM brain_relationship r
      LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
      LEFT JOIN brain_file   sf ON sf.id = ss.file_id
      JOIN  brain_symbol ts     ON ts.id = r.target_symbol_id
      JOIN  brain_file   tf     ON tf.id = ts.file_id
     WHERE r.target_symbol_id IS NOT NULL
     ORDER BY r.relationship_type, r.id
"""


def load_rows():
    return con.execute(REL_SQL).fetchall()


# ═══════════════════════════════════════════════════════════════════════════════════════════════
# THE PER-TYPE JUDGEMENTS. Each returns (verdict, reason). verdict in
#   OK | WRONG | UNVERIFIABLE
# Every WRONG carries the corpus evidence that falsifies it; every UNVERIFIABLE carries the reason
# it could not be judged. Nothing is folded.
# ═══════════════════════════════════════════════════════════════════════════════════════════════
DOC_EXT = (".md", ".yml", ".yaml")
ELIXIR_EXT = (".ex", ".exs")
ERLANG_EXT = (".erl",)
NONCODE_EXT = DOC_EXT + (".json", ".txt", ".toml", ".lock")


def target_lang(path):
    if not path:
        return "unknown"
    if path.endswith(ELIXIR_EXT):
        return "elixir"
    if path.endswith(ERLANG_EXT):
        return "erlang"
    if path.endswith(DOC_EXT):
        return "doc"
    return "other"


def judge_contains(row):
    """Ownership: the target must be nested inside the source symbol.

    Elixir/Erlang: the target's own declaration line must fall inside the source symbol's span.
    Markdown/YAML: the store's spans are degenerate (a heading or a YAML key is one line), so the
    structural fact is the DOTTED PATH — a child's path extends its parent's. Both are corpus
    facts: the path comes from the target's own recorded declaration, and the span comes from the
    source symbol.

    THE PATH COMPARISON MUST USE THE SOURCE'S FULL PATH, not its short name. `.github.workflows.
    ci.jobs.test.env` owns `.github.workflows.ci.jobs.test.env.MIX_ENV`; comparing against the bare
    name `env` matched nothing and called all 51 YAML child edges WRONG. The full path is the
    source symbol's QUALIFIED NAME (published by the store) or, for a top-level YAML document, the
    stored external spelling.
    """
    sp, tp = row["src_path"], row["tgt_path"]
    if sp != tp:
        return "WRONG", f"contains across files: {sp} -> {tp}"
    lang = target_lang(tp)
    if lang == "doc":
        # the CHILD's stored path is on the row; the PARENT's is the source symbol's own path.
        # The CHILD's path is its own QUALIFIED NAME (`Changelog.v1.21.0-dev`), which is the
        # compiler's full address of the symbol. The `tgt_ext` spelling for a markdown row is just
        # the heading text (`v1.21.0-dev`) and carries no parent, so comparing it against the
        # parent path called all 203 markdown ownership edges WRONG.
        child = row["tgt_qname"] or row["tgt_ext"] or ""
        parent = row["src_qname"] or ""
        # parent path: qualified name of the source symbol, else its bare name for a document root
        # A list element's path extends its parent with an INDEX, not a dot:
        # `.github.workflows.ci.jobs.test.steps` owns `.github.workflows.ci.jobs.test.steps[0]`.
        if parent and (child.startswith(parent + ".") or child.startswith(parent + "[")):
            return "OK", "dotted-path child"
        if parent and child == parent:
            return "OK", "self path"
        # a document root is named by the file itself
        if not parent and child.startswith(row["src_name"] or ""):
            return "OK", "document-root child"
        return "WRONG", f"doc child {child!r} does not extend parent {parent!r}"
    tl, sl, sle = row["tgt_ls"], row["src_ls"], row["src_le"]
    if tl is None or sl is None or sle is None:
        return "UNVERIFIABLE", "span or line missing"
    if lang == "elixir":
        # The target must be a real declaration AT THE RECORDED LINE. `defstruct` keys count:
        # conn.ex:223 `cookies: %Unfetched{...}` is a field owned by the module, and requiring a
        # `def`/`defmodule` there called 27 correct ownership edges WRONG.
        w = window(tp, tl) or ""
        if not (declares_function_in(tp, row["tgt_name"], tl)
                or declares_module_in(tp, row["tgt_name"], tl)
                or row["tgt_name"] in struct_field_names(tp)
                or re.search(r"(?<![\w:])" + re.escape(row["tgt_name"]) + r"\s*:(?!:)", w)
                or re.search(r"@(?:type|typep|opaque)\s+" + re.escape(row["tgt_name"]) + r"\b", w)):
            return "WRONG", f"no declaration of {row['tgt_name']!r} at {tp}:{tl}"
    if lang == "erlang":
        # AN ERLANG MODULE'S SPAN DOES NOT ENCLOSE ITS FUNCTIONS. The store records the `-module`
        # attribute as a one-line symbol, so a span test says every function in plug_multipart.erl
        # is outside its own module — 30 correct `contains` edges called WRONG. The containment
        # claim that IS checkable is that the target is declared in this file.
        w = window(tp, tl) or ""
        name = row["tgt_name"] or ""
        if re.search(r"^\s*" + re.escape(name) + r"\s*\(", w, re.M) or re.search(
                r"^\s*-(?:define|type|record|spec|callback)\s*\(?\s*" + re.escape(name), w, re.M):
            return "OK", "declared in the module's file"
        return "WRONG", f"no Erlang declaration of {name!r} at {tp}:{tl}"
    if sl <= tl <= sle:
        return "OK", "nested within source span"
    return "WRONG", f"target line {tl} outside source span {sl}..{sle}"


def judge_calls(row):
    """A call site: the site line must name the callee, and the callee must be declared.

    Locality is the second half of the claim. An UNQUALIFIED call (`do_run(...)`) can only mean a
    function in the same module/file; a qualified one (`Plug.Session.init`) must match the target's
    own module. Either is falsifiable from the corpus.
    """
    leaf, arity, owner = spelling_parts(row["tgt_ext"])
    if not leaf:
        return "UNVERIFIABLE", "empty callee spelling"
    line = site_line(row["src_path"], row["line"])
    if line is None:
        return "UNVERIFIABLE", f"source line unreadable: {row['src_path']}:{row['line']}"
    tp, tl, name = row["tgt_path"], row["tgt_ls"], row["tgt_name"]
    if target_lang(tp) == "elixir":
        if name and re.sub(r"[?!]$", "", name) != re.sub(r"[?!]$", "", leaf):
            return "WRONG", f"leaf {leaf!r} != resolved symbol {name!r}"
        if not declares_function_in(tp, name, tl):
            return "WRONG", f"{name!r} not declared at {tp}:{tl}"
        if arity is not None:
            rng = declared_arity_range(tp, name, tl)
            if rng is not None and not (rng[0] <= arity <= rng[1]):
                return "WRONG", f"arity {arity} outside declared range {rng} for {name!r} at {tp}:{tl}"
    if not mentions(line, leaf):
        return "WRONG", f"site line has no {leaf!r}: {line.strip()[:90]!r}"
    # A CALL MUST TARGET SOMETHING CALLABLE. Elixir's callable kinds are function and macro (a
    # `method` is the store's kind for a `defimpl` callback, which IS callable). `type`/`property`
    # are not: a `@type` is never invoked. The 4 rows that reach here name a `@type` and were
    # resolved at its declaration — `halted`, `assigns`, `req_cookies` are all `@type` lines in
    # conn.ex that no `def` exists for anywhere in the corpus, so the edge cannot be right.
    if row["tgt_kind"] not in ("function", "method", "macro"):
        return "WRONG", (f"calls edge targets a non-callable symbol kind {row['tgt_kind']!r} "
                         f"({row['tgt_name']!r}); no function of that name exists")
    # locality: an unqualified callee must resolve in the same file
    if owner is None:
        if row["src_path"] != row["tgt_path"]:
            return "WRONG", f"unqualified call crosses files: {row['src_path']} -> {row['tgt_path']}"
        return "OK", "local call, same file, declared"
    # a qualified callee must match the target's declaring module
    scope = row["tgt_scope"] or ""
    if scope:
        if not (scope == owner or scope.endswith("." + owner) or owner.endswith("." + scope)):
            return "WRONG", f"callee module {owner!r} != target module {scope!r}"
        return "OK", "qualified call, module matches, declared"
    return "OK", "qualified call, declared"


def judge_uses(row):
    """A member read. Two honest shapes, and the store labels which one it means.

    struct_field_read  — the target IS a field the target file declares (defstruct/defexception
                         key or @type). Verifiable: the field must exist in that file.
    usage_contextual   — a read through a receiver whose struct cannot be proven; the analyzer
                         publishes it at 0.7 rather than dropping it. Verifiable to the weaker
                         claim it actually makes: the SITE must be a field read of that name.
    A `uses` row that is neither is WRONG — that is the shape of a mis-binding.
    """
    leaf = row["tgt_name"] or ""
    line = site_line(row["src_path"], row["line"])
    if line is None:
        return "UNVERIFIABLE", f"source line unreadable: {row['src_path']}:{row['line']}"
    tp = row["tgt_path"]
    k = row["tgt_kind"]
    # (1) the field-declaration shape
    if k in ("property", "type") and target_lang(tp) == "elixir":
        fields = struct_field_names(tp)
        if leaf in fields:
            if not site_is_field_read(line, leaf):
                return "WRONG", f"declared field {leaf!r} but site is not a field read: {line.strip()[:80]!r}"
            return "OK", "declared struct field, read at site"
        return "WRONG", f"{leaf!r} is not a field {tp} declares"
    # (2) the contextual shape: a read whose owner is not proven. The claim is only that this
    #     line READS a member of this name — falsifiable at the site, and no stronger.
    if site_is_field_read(line, leaf):
        return "OK", f"contextual member read ({row['ev'] or 'no evidence class'})"
    return "WRONG", f"target {row['tgt_qname']!r} ({k}) but site is not a member read: {line.strip()[:80]!r}"


def judge_instantiates(row):
    """`%Mod{...}` struct literal or `raise Mod` — Elixir's two construction forms the row means."""
    bad, why = spelling_names_the_target(row)
    if not bad:
        return "WRONG", why
    mod = claimed_module(row)
    line = site_line(row["src_path"], row["line"])
    if line is None:
        return "UNVERIFIABLE", f"source line unreadable: {row['src_path']}:{row['line']}"
    tail = (mod or "").split(".")[-1]
    forms = (
        re.search(r"%\s*(?:[A-Z][\w.]*\s*\.\s*)?" + re.escape(tail) + r"\s*\{", line)
        # `%__MODULE__{...}` constructs the enclosing module — the target here IS that module
        # (wrapper_error.ex:31 raises its own struct). Not accepting it called a correct
        # `instantiates` edge WRONG.
        or (re.search(r"%\s*__MODULE__\s*\{", line) and (row["tgt_name"] or "").endswith(tail))
        or re.search(r"\braise\s*\(?\s*(?:[A-Z][\w.]*\.)?" + re.escape(tail) + r"\b", line)
        or re.search(r"\bstruct\s*\(\s*(?:[A-Z][\w.]*\.)?" + re.escape(tail) + r"\b", line)
        or re.search(r"\bthrow\s*\(?\s*(?:[A-Z][\w.]*\.)?" + re.escape(tail) + r"\b", line)
        or re.search(r"\bException\.exception\s*\(\s*(?:[A-Z][\w.]*\.)?" + re.escape(tail) + r"\b", line)
    )
    tp, tl = row["tgt_path"], row["tgt_ls"]
    if target_lang(tp) == "elixir" and not declares_module_in(tp, mod, tl):
        return "WRONG", f"no defmodule {tail!r} at {tp}:{tl}"
    if forms:
        return "OK", "struct literal / raise at site"
    return "WRONG", f"no instantiation form of {tail!r} at site: {line.strip()[:80]!r}"


def claimed_module(row):
    """The MODULE a row's spelling names, which is not always `leaf`.

    A module spelling IS the name (`Plug.Conn.Unfetched` -> that module), while a member spelling
    carries the owner before the last dot (`Plug.Conn.Unfetched.call/1` -> Plug.Conn.Unfetched +
    call). Splitting a module spelling on '.' produced owner 'Plug.Conn' and leaf 'Unfetched', and
    an earlier version then asked the corpus for a module called 'Conn' and called 34 correct
    `use Plug.Builder` edges WRONG. The target's own KIND decides which reading applies.
    """
    spelling = (row["tgt_ext"] or "").strip()
    _, arity, owner = spelling_parts(spelling)
    spelling_no_ar = ARITY_RE.sub("", spelling).strip()
    if row["tgt_kind"] in ("module", "class", "interface"):
        return spelling_no_ar or row["tgt_name"] or ""
    return owner or row["tgt_name"] or ""


def spelling_names_the_target(row):
    """Does the row's SPELLING actually denote the symbol it resolved to?

    Rule 1 of this lane: plant the target symbol AND the spelling, because an instrument that
    trusts one of them silently tests nothing. The resolved symbol must be the thing the spelling
    says. This is the ONE check every judge runs, so a row whose two channels disagree can never
    be reported OK — the falsification control proved it: `contains`, `exports` and `uses` all
    returned OK on a row whose spelling had been rewritten to a name nothing declares, because
    those three judges only ever read the resolved symbol.

    Three spellings exist in this store and all three are covered:
      * a MEMBER  (`Plug.init`, `call`, `halted`)        -> the leaf must be the symbol's name
      * a MODULE  (`Plug.Conn.Unfetched`)                -> the full path must be the name, a
                                                            suffix of it, or its qualified form
      * a PATH    (`.github...include[0]`, doc headings) -> the stored path must equal the
                                                            symbol's qualified name
    """
    sp = (row["tgt_ext"] or "").strip()
    if not sp:
        return True, ""
    leaf, arity, owner = spelling_parts(sp)
    name = row["tgt_name"] or ""
    qname = row["tgt_qname"] or ""
    full = ARITY_RE.sub("", sp).strip()
    k = row["tgt_kind"]
    bare = re.sub(r"[?!]$", "", name)
    # a PATH spelling (dotted or indexed) is the symbol's own qualified address
    if qname and full == qname:
        return True, ""
    if k in ("module", "class", "interface"):
        if full == name or name.endswith("." + full) or qname.endswith(full):
            return True, ""
        # a nested module is written BARE inside its parent module's file
        if "." not in full and full == name.split(".")[-1]:
            return True, ""
        return False, f"spelling {full!r} != resolved symbol {name!r}"
    # A FENCED CODE BLOCK inside markdown is published as a synthetic symbol named
    # `code_block.<lang>` (with a `#N` ordinal when a document has several), and its own stored
    # path IS that name. The dotted leaf `elixir#2` is a suffix of `code_block.elixir#2`, not a
    # different symbol — a doc block is not a member access.
    if re.sub(r"[?!]$", "", leaf) != bare:
        if not (full.endswith(bare) or bare.endswith(full)):
            return False, f"spelling leaf {leaf!r} != resolved symbol {name!r}"
    return True, ""


def judge_directed_use(row, verb, ctor_ok=True):
    """`use Mod` / `import Mod` / `@behaviour Mod` — the verb must be ON the line."""
    bad, why = spelling_names_the_target(row)
    if not bad:
        return "WRONG", why
    mod = claimed_module(row)
    tail = mod.split(".")[-1]
    line = site_line(row["src_path"], row["line"])
    if line is None:
        return "UNVERIFIABLE", f"source line unreadable: {row['src_path']}:{row['line']}"
    if verb in ("@behaviour", "defimpl"):
        hit = (re.search(r"@behaviours?\s+" + re.escape(tail) + r"\b", line)
               or re.search(r"@behaviours?\s+" + re.escape(mod) + r"\b", line)
               or re.search(r"\bdefimpl\s+" + re.escape(mod), line))
    elif verb == "use":
        hit = (re.search(r"^\s*use\s+" + re.escape(tail) + r"\b", line)
               or re.search(r"^\s*use\s+" + re.escape(mod) + r"\b", line))
    else:  # import
        hit = (re.search(r"^\s*import\s+" + re.escape(tail) + r"\b", line)
               or re.search(r"^\s*import\s+" + re.escape(mod) + r"\b", line))
    tp, tl = row["tgt_path"], row["tgt_ls"]
    if target_lang(tp) == "elixir" and not declares_module_in(tp, mod, tl):
        return "WRONG", f"no defmodule {tail!r} at {tp}:{tl}"
    if hit:
        return "OK", f"{verb} on the site line"
    return "WRONG", f"no {verb} {tail!r} on site line: {line.strip()[:80]!r}"


def judge_exports(row):
    """A module's public surface: the target must be DECLARED IN THE SAME FILE, and be public.

    Elixir's defp is module-private, so an `exports` edge naming a defp target would be a real
    defect. This checks the visibility the verb asserts.
    """
    tp, tl, name = row["tgt_path"], row["tgt_ls"], row["tgt_name"]
    if row["src_path"] != tp:
        return "WRONG", f"exports across files: {row['src_path']} -> {tp}"
    if target_lang(tp) == "erlang":
        # ERLANG'S PUBLIC SURFACE IS ITS -export ATTRIBUTE. `parse_headers/2` is public iff the
        # file's -export(...) list carries it. This is a decidable claim, so 11 rows that were
        # merely "not Elixir" are judged rather than set aside.
        ls = src_lines(tp) or []
        exp = " ".join(ls)
        name = row["tgt_name"] or ""
        # arity from the target's own recorded parameters, else any arity
        if re.search(r"-export\s*\(\s*\[[^\]]*\b" + re.escape(name) + r"\s*/\d+", exp):
            return "OK", f"{name!r} in the -export list"
        if re.search(r"-export\s*\(\s*\[[^\]]*\b" + re.escape(name) + r"\s*/", exp):
            return "OK", f"{name!r} in the -export list"
        # A TYPE is exported through -export_type, which is a DIFFERENT attribute: plug_multipart
        # exports `headers/0` by `-export_type([headers/0])` (line 34) and never by -export.
        if re.search(r"-export_type\s*\(\s*\[[^\]]*\b" + re.escape(name) + r"\s*/", exp):
            return "OK", f"{name!r} in the -export_type list"
        return "WRONG", f"{name!r} absent from every -export/-export_type list in {tp}"
    if target_lang(tp) != "elixir":
        return "UNVERIFIABLE", f"exports on non-Elixir target {tp}"
    w = window(tp, tl)
    if w is None:
        return "UNVERIFIABLE", f"target line unreadable: {tp}:{tl}"
    k = row["tgt_kind"]
    # `class`/`interface` are the store's kinds for a protocol (`defprotocol Plug.Exception`
    # publishes as `interface`) and for a `defimpl` module — both are modules in Elixir's model.
    if k in ("module", "class", "interface"):
        if declares_module_in(tp, name, tl):
            return "OK", "module/protocol/impl declaration"
        return "WRONG", f"no defmodule/defprotocol/defimpl {name!r} at {tp}:{tl}"
    if k in ("property", "type"):
        if name in struct_field_names(tp) or re.search(r"@(?:type|typep|opaque)\s+" + re.escape(name) + r"\b", w):
            return "OK", "type/struct-field surface"
        return "WRONG", f"{name!r} is not a declared type/field of {tp}"
    # function/macro: must be a PUBLIC def (not defp) or a behaviour callback
    base = re.sub(r"[?!]$", "", name)
    if re.search(r"@(?:callback|macrocallback)\s+" + re.escape(base) + r"\b", w):
        return "OK", "@callback surface"
    # A macro IS public surface (`defmacro __using__` is the canonical one), and so is a
    # `defdelegate`. Only `defp`/`defmacrop` are private.
    if re.search(r"^\s*(?:def|defmacro|defdelegate|defguard)\s+" + re.escape(base) + r"[?!]?(?=\s|[\(,\)])", w, re.M):
        return "OK", "public def/macro/delegate"
    if re.search(r"^\s*(?:defp|defmacrop|defguardp)\s+" + re.escape(base), w, re.M):
        return "WRONG", f"exports names a private def: {name!r} at {tp}:{tl}"
    return "WRONG", f"{name!r} not declared public at {tp}:{tl}"


def judge_overrides(row):
    """Elixir's override: a `def` whose name matches a `@callback` the behaviour declares."""
    bad, why = spelling_names_the_target(row)
    if not bad:
        return "WRONG", why
    tp, tl, name = row["tgt_path"], row["tgt_ls"], row["tgt_name"]
    w = window(tp, tl)
    if w is None:
        return "UNVERIFIABLE", f"target line unreadable: {tp}:{tl}"
    base = re.sub(r"[?!]$", "", name)
    if not re.search(r"@(?:callback|macrocallback)\s+" + re.escape(base) + r"\b", w) and not re.search(
            r"\bdef\s+" + re.escape(base) + r"[?!]?(?=\s|[\(,\)])", w):
        return "WRONG", f"no callback/def {name!r} at {tp}:{tl}"
    line = site_line(row["src_path"], row["line"])
    if line is None:
        return "UNVERIFIABLE", f"source line unreadable: {row['src_path']}:{row['line']}"
    if not re.search(r"\bdef\s+" + re.escape(base) + r"[?!]?\b", line):
        return "WRONG", f"override site is not a def of {base!r}: {line.strip()[:80]!r}"
    return "OK", "def overrides a declared callback"


def effective_src_path(row):
    """The source file for a row, including a FILE-LEVEL row with no source symbol.

    One resolved row has `source_symbol_id` NULL: conn.ex:1 references Plug.Conn.Unfetched as an
    `alias`, and the store records that against the FILE. The path is recoverable from the
    relationship id's `:rel:file:<path>:` segment, so the corpus is still the authority and the
    row is judged rather than written off as unreadable.
    """
    p = row["src_path"]
    if p is not None:
        return p
    m = re.search(r":rel:file:([^:]+):", row["rid"] or "")
    return m.group(1) if m else None


def judge_references(row):
    """A qualified reference: the module must be named on the site line (alias/import/use/bare)."""
    bad, why = spelling_names_the_target(row)
    if not bad:
        return "WRONG", why
    mod = claimed_module(row)
    sp = effective_src_path(row)
    line = site_line(sp, row["line"])
    if line is None:
        return "UNVERIFIABLE", f"source line unreadable: {sp}:{row['line']}"
    if target_lang(row["tgt_path"]) == "doc":
        # A MARKDOWN CROSS-REFERENCE is a real reference and it is verifiable: the anchor slug
        # must appear as a link target in the source document. `[Supervised handlers]
        # (#supervised-handlers)` in README.md:148 is exactly that. Calling these UNVERIFIABLE
        # would have thrown away 4 decidable rows.
        slug = re.sub(r"[^a-z0-9]+", "-", (row["tgt_name"] or "").lower()).strip("-")
        hay = "\n".join(src_lines(sp) or [])
        if slug and re.search(r"\]\(#" + re.escape(slug) + r"\)", hay):
            return "OK", f"markdown anchor #{slug} linked from this document"
        return "WRONG", f"no anchor link #{slug} in {sp}"
    if site_mentions_module(line, mod):
        return "OK", "module named on the site line"
    return "WRONG", f"no {mod!r} on site line: {line.strip()[:80]!r}"


JUDGES = {
    "contains": judge_contains,
    "calls": judge_calls,
    "uses": judge_uses,
    "exports": judge_exports,
    "instantiates": judge_instantiates,
    "imports": lambda r: judge_directed_use(r, "import"),
    "mixes_in": lambda r: judge_directed_use(r, "use"),
    "implements": lambda r: judge_directed_use(r, "@behaviour"),
    "overrides": judge_overrides,
    "references": judge_references,
}


# ═══════════════════════════════════════════════════════════════════════════════════════════════
def judge_row(row):
    """THE ONE per-row decision. Both the population run and the falsification control call this,
    so a plant cannot be tested against a different (weaker) path than the population uses."""
    rel = row["rel"]
    judge = JUDGES.get(rel)
    if judge is None:
        return "UNVERIFIABLE", f"no judgement defined for relationship type {rel!r}"
    try:
        # THE SPELLING CHANNEL IS CHECKED FOR EVERY ROW, not only the types whose judge happens
        # to read it. A row whose spelling and resolved symbol disagree is a mis-binding whatever
        # the type, and this is what makes the control's falsified-spelling plant detectable on
        # all ten types.
        aligned, why = spelling_names_the_target(row)
        if not aligned:
            return "WRONG", why
        return judge(row)
    except Exception as e:  # a checker crash is not a clean row
        return "UNVERIFIABLE", f"judge raised {type(e).__name__}: {e}"


def run(rows):
    stat = collections.defaultdict(lambda: collections.Counter())
    wrongs = []
    unv = collections.defaultdict(list)
    for row in rows:
        rel = row["rel"]
        v, reason = judge_row(row)
        stat[rel][v] += 1
        if v == "WRONG":
            wrongs.append((rel, row, reason))
        elif v == "UNVERIFIABLE":
            unv[rel].append((row, reason))
    return stat, wrongs, unv


def describe(row):
    return (f"{row['rel']:12s} {row['src_path']}:{row['line']} -> "
            f"{row['tgt_path']}:{row['tgt_ls']} sym={row['tgt_name']!r} "
            f"({row['tgt_kind']}) ext={row['tgt_ext']!r}")


def main():
    pop = con.execute(
        "SELECT COUNT(*) t, SUM(target_symbol_id IS NOT NULL) r FROM brain_relationship"
    ).fetchone()
    rows = load_rows()
    print(f"store            : {DB}")
    print(f"edges            : {pop['t']:,}")
    print(f"resolved         : {pop['r']:,}  ({pop['r']/max(pop['t'],1)*100:.1f}%)")
    print(f"corpus root      : {CORPUS}")
    print(f"rows judged      : {len(rows):,}   (the WHOLE resolved population, no sampling)")
    print()

    stat, wrongs, unv = run(rows)

    # ── per-type table ────────────────────────────────────────────────────────────────────────
    print("─" * 100)
    print(f"{'relationship':14s} {'rows':>6s} {'OK':>6s} {'WRONG':>6s} {'UNVERIF':>8s}  {'WRONG RATE':>11s}   {'decided':>8s}")
    print("─" * 100)
    tot = collections.Counter()
    for rel in sorted(stat, key=lambda r: -sum(stat[r].values())):
        c = stat[rel]
        n = sum(c.values())
        dec = c["OK"] + c["WRONG"]
        rate = f"{c['WRONG']/dec*100:10.2f}%" if dec else "        n/a"
        print(f"{rel:14s} {n:6d} {c['OK']:6d} {c['WRONG']:6d} {c['UNVERIFIABLE']:8d}  {rate}   {dec:8d}")
        tot.update(c)
    n = sum(tot.values())
    dec = tot["OK"] + tot["WRONG"]
    print("─" * 100)
    print(f"{'TOTAL':14s} {n:6d} {tot['OK']:6d} {tot['WRONG']:6d} {tot['UNVERIFIABLE']:8d}  "
          f"{(f'{tot[chr(87)+chr(82)+chr(79)+chr(78)+chr(71)]/dec*100:10.2f}%' if dec else 'n/a'):>11s}   {dec:8d}")
    print()
    if dec:
        print(f"OVERALL WRONG RATE   {tot['WRONG']/dec*100:.2f}%   "
              f"({tot['WRONG']} wrong of {dec} decided rows)")
        print(f"                     {tot['UNVERIFIABLE']} rows could not be judged "
              f"({tot['UNVERIFIABLE']/max(n,1)*100:.1f}% of the population) — never counted as OK")
        cover = n / max(pop["r"], 1) * 100
        print(f"POPULATION COVERAGE  {n:,} of {pop['r']:,} resolved rows = {cover:.1f}%")
    print()

    if wrongs:
        print(f"WRONG ROWS ({len(wrongs)}) — each one is a corpus fact, verify at source:")
        lim = VERBOSE_WRONG if VERBOSE_WRONG else len(wrongs)
        for rel, row, reason in wrongs[:lim]:
            print(f"  [{rel}] {describe(row)}")
            print(f"          {reason}")
        if lim < len(wrongs):
            print(f"  ... {len(wrongs)-lim} more")
        print()

    if unv:
        print("UNVERIFIABLE — grouped by reason (never counted as OK):")
        byreason = collections.Counter()
        for rel, lst in unv.items():
            for row, reason in lst:
                r2 = re.sub(r"\d+", "N", reason)[:80]
                byreason[(rel, r2)] += 1
        for (rel, r2), c in byreason.most_common(25):
            print(f"  {c:5d}  {rel:12s} {r2}")
        print()

    # ── machine-readable summary for the document ────────────────────────────────────────────
    summary = {
        "store": DB,
        "corpus": CORPUS,
        "edges": pop["t"],
        "resolved": pop["r"],
        "rows_judged": n,
        "per_type": {
            rel: {
                "rows": sum(stat[rel].values()),
                "ok": stat[rel]["OK"],
                "wrong": stat[rel]["WRONG"],
                "unverifiable": stat[rel]["UNVERIFIABLE"],
                "wrong_rate": (stat[rel]["WRONG"] / (stat[rel]["OK"] + stat[rel]["WRONG"]))
                if (stat[rel]["OK"] + stat[rel]["WRONG"]) else None,
            }
            for rel in stat
        },
        "overall": {
            "ok": tot["OK"],
            "wrong": tot["WRONG"],
            "unverifiable": tot["UNVERIFIABLE"],
            "decided": dec,
            "wrong_rate": (tot["WRONG"] / dec) if dec else None,
        },
        "wrong_rows": [
            {
                "type": rel,
                "src": f"{row['src_path']}:{row['line']}",
                "tgt": f"{row['tgt_path']}:{row['tgt_ls']}",
                "symbol": row["tgt_name"],
                "kind": row["tgt_kind"],
                "spelling": row["tgt_ext"],
                "reason": reason,
            }
            for rel, row, reason in wrongs
        ],
    }
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "population-result.json")
    with open(out, "w", encoding="utf-8") as fh:
        json.dump(summary, fh, indent=2)
    print(f"machine-readable summary written to {out}")

    # exit code 1 when any row is WRONG, so a control that plants a defect cannot pass silently
    return 0 if tot["WRONG"] == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
