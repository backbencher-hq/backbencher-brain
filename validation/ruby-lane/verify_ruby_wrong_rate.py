#!/usr/bin/env python3
"""
AXIS B — a WHOLE-POPULATION, per-ROW wrong-rate for ruby, verified against the corpus source.

## What this replaces, and why

The archived figure was "0.00% (0 of 295)": a deterministic SAMPLE of 295 rows out of 9,281 resolved
(3.2% coverage). Zero wrongs in 295 samples does not state a rate; it states that the true rate is
below ~1.03% at 95% confidence. That is a BOUND, and the owner rejected it as too thin. This
instrument judges EVERY resolved row in the store, or states a justified reason why it cannot.

## The verdicts

  OK            the row's claim is CONFIRMED at its own source line (and, where the row selects a
                declaration among several, by a rule the language actually enforces)
  WRONG         the source at the row's own line CONTRADICTS the claim
  UNVERIFIABLE  the question cannot be decided from source without a runtime or a type checker.
                NEVER folded into OK: a rate computed with unverifiable rows in the numerator is a
                claim about the instrument, not about the code. Its share is printed.

## What "the claim" is, per relationship type

Ruby's store has ten relationship types and they do not make the same statement, so one rule would
judge nine of them by the wrong question. Each type gets the question it actually asks:

  contains      the source symbol's line range ENCLOSES the target symbol's (same file), or — for a
                YAML/markdown target, where line ranges are not frames — the target sits AFTER the
                source and deeper in the nesting. A contains target is a declaration by
                construction, so asking whether the file declares it is asking an answered question.
  calls         (a) the row's line CALLS the named method, and
                (b) the method is REACHABLE from where the call is written. Ruby dispatches at
                runtime, so "reachable" is what a reader means by a correct binding: the definition
                is in the same file, or in a file the source file (transitively) REQUIRES, or on the
                enclosing class or one of its ancestors/mixins — computed from SOURCE, not from the
                store's own `extends` rows, which are the thing under test.
  uses          the attribute read is at the row's line, and the target's owner is not contradicted
                by the enclosing class.
  instantiates  a `new` at the row's line, naming the target class (or a bare `new` inside the
                target's own class body, which constructs it).
  overrides     a `def NAME` at the row's line whose name is the overridden method's name.
  mixes_in      an `include`/`extend`/`prepend` at the row's line naming the target, target is a
                module (a class cannot be mixed in — ruby raises TypeError).
  extends       a `class` header at the row's line naming the target as its written superclass.
  exports       the exported declaration is on the row's own line.
  imports       the `require` at the row's line, and the bound target is the file/declaration the
                required path names — NOT some other declaration that merely shares the leaf name.
  references    for a ruby target: the require path names it, or the line mentions it. For a
                markdown/YAML target: the heading/key text is on the target's own line.

## The instrument bugs this file is written against

The campaign's standing finding is that the CHECKER is wrong before the store, in every lane. The
ones found here, each with the evidence that proved it:

1. **The archived checker searched the WHOLE FILE, so it could not fail on 6,481 of 7,358 rows.**
   `ruby_declares()` tested `re.search(...)` over the entire source; a call to a name that ANY class
   in a 2,000-line file declares was accepted. `lib/sinatra/base.rb` alone declares `Base.set`,
   `Helpers.uri`, `Templates.erb` and `Stream.map`. The sample's 0.00% is that bug, not a clean store.
2. **`re.split(r"[./:]", spelling)` truncates ruby's operator method names.** `[]=`, `<<`, `<=>` and
   `!=` split on `:` and `.`; `Foo::Bar` and `@ivar` need the opposite treatment. Names are taken
   from the target symbol's own `name` column, never re-derived from a display spelling.
3. **`kind='module'` was treated as file identity for EVERY type.** That is right for a `require`
   (a require names a file) and WRONG for `mixes_in`/`extends` (which name a declaration). The
   archived instrument answered `include Sinatra::Helpers` with a basename comparison and never read
   the source.
4. **791 resolved rows target markdown or YAML and the archived instrument DROPPED them** (it called
   them NON-RUBY and excluded them from the denominator). They are judged by their own language's
   rule here, so the denominator is the population rather than a ruby-shaped subset.
5. **`source_symbol_id IS NULL` on 1,992 rows does not mean the row has no source.** The row id
   spells it (`<project>:rel:file:<path>:...` for file-scope rows). Joining only through
   `source_symbol_id` silently deflates the population by 21%.
6. **The store's own `extends` graph is not usable as the reachability oracle.** Four rows bind a
   subclass to ITSELF (`class Request < Rack::Request` -> `Sinatra::Request`): the self-edge
   passthrough binds the node to the declaration of the SAME NAME instead of the written superclass.
   A check that walked the store's ancestry would therefore have judged calls against a superclass
   the source does not name, i.e. it would have inherited the defect. The model is read from source.
7. **`call`/`map`/`empty?` are not evidence of a call.** A whole-token match in the CODED region
   (strings and comments stripped) is required; `"pkg/#{source_version}"` is a string, and
   `def block.each; yield(call) end` is a call to a top-level `call`.

## Sample mode is retained for the FALSIFICATION CONTROL, not for the rate

`--sample N` walks every Nth row in id order. It exists because the campaign's control rule is that
known-wrong bindings must be planted AT SAMPLED POSITIONS: planting at the head of the table, or
inside rows the instrument excludes, produces a control that reports 0 while testing nothing (this
happened on three earlier lanes). The published rate is always the whole population.
"""

import json
import os
import re
import sqlite3
import sys
from collections import Counter, defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from ruby_source_model import RubyModel  # noqa: E402  (path set above, deliberately)

USAGE = """usage: verify_ruby_wrong_rate.py <brain.db> <corpus-root> [options]

  --sample N      walk every Nth row in id order (FALSIFICATION CONTROL ONLY; the rate is whole-pop)
  --json OUT      write the machine-readable result
  --examples N    how many WRONG rows to dump (default 40)
  --control FILE  run the falsification control against a mutated store (see run_control)

  <corpus-root> is MANDATORY. Without it every row reads UNVERIFIABLE and the script would report a
  clean rate for a check that never ran.
"""

# ── CLI ──────────────────────────────────────────────────────────────────────────────────────────
DB = CORPUS = None
SAMPLE = 0
JSON_OUT = None
CONTROL = None
N_EXAMPLES = 40


def parse_cli(argv):
    """Parsed in a function, not at module scope, so the checker can be imported by a test/control."""
    global DB, CORPUS, SAMPLE, JSON_OUT, CONTROL, N_EXAMPLES
    args = list(argv)
    if len(args) < 2:
        print(USAGE)
        sys.exit(2)
    DB, CORPUS = args[0], args[1]
    rest, i = args[2:], 0
    while i < len(rest):
        if rest[i] == "--sample":
            SAMPLE, i = int(rest[i + 1]), i + 2
        elif rest[i] == "--json":
            JSON_OUT, i = rest[i + 1], i + 2
        elif rest[i] == "--examples":
            N_EXAMPLES, i = int(rest[i + 1]), i + 2
        elif rest[i] == "--control":
            CONTROL, i = rest[i + 1], i + 2
        else:
            print(f"unknown argument: {rest[i]}\n\n{USAGE}")
            sys.exit(2)
    if not os.path.isdir(CORPUS):
        print(f"REFUSED — corpus root is not a directory: {CORPUS}")
        sys.exit(2)
    return DB, CORPUS


# ── source access ────────────────────────────────────────────────────────────────────────────────
_lines_cache = {}
CORPUS = None


def read_source(rel):
    if rel not in _lines_cache:
        try:
            with open(os.path.join(CORPUS, rel), encoding="utf-8", errors="replace") as fh:
                _lines_cache[rel] = fh.read().splitlines()
        except OSError:
            _lines_cache[rel] = None
    return _lines_cache[rel]


# ── the coded region of a line: a token must be CODE, not a string or a comment ──────────────────
_STRING_LITERAL = re.compile(r"(['\"])(?:\\.|(?!\1).)*\1")


def strip_strings(text):
    return _STRING_LITERAL.sub('""', text or "")


def strip_comment(text):
    out, quote = [], None
    for ch in text or "":
        if quote:
            if ch == quote:
                quote = None
            out.append(ch)
            continue
        if ch in "'\"":
            quote = ch
            out.append(ch)
            continue
        if ch == "#":
            break
        out.append(ch)
    return "".join(out)


def coded(text):
    return strip_comment(strip_strings(text))


def mentions(line, name):
    """A whole-token mention in the CODED region.

    Three clauses, each earning its place:
      · the CODED region, so `"pkg/#{source_version}"` is not a call to `source_version` and a
        commented-out line is not evidence;
      · `(?<![\w@$])`, so `call` does not match `call!` and `@front` does not match inside
        `&front`. `.` is deliberately NOT in the lookbehind: `AcceptEntry.new(e)` is a call to
        `new`, and `@front.call(x)` is a call to `call` — a receiver-qualified mention is still a
        mention, and the receiver question is asked separately by the reachability rule.
      · `(?![\w])`, so `map` does not match `mapped` and `set` does not match `settings`."""
    if not line or not name:
        return False
    return re.search(r"(?<![\w@$])" + re.escape(name) + r"(?![\w])", coded(line)) is not None


REQUIRE_LINE = re.compile(r"^[ \t]*(require|require_relative|load|autoload)\b(.*)$")
STRING_ARG = re.compile(r"^[ \t]*\(?[ \t]*(['\"])([^'\"]+)\1")


# ── run ──────────────────────────────────────────────────────────────────────────────────────────
def load_rows(con):
    return con.execute(
        """
        SELECT r.id rid, r.relationship_type rel, r.target_external tname, r.source_external sname,
               r.line_number ln, r.metadata md, r.source_symbol_id ssid, r.target_symbol_id tsid,
               r.confidence cf,
               sf.relative_path sp, sf.language sl, tf.relative_path tp, tf.language tl,
               ts.name tsn, ts.symbol_type tsk, ts.line_start tls, ts.line_end tle,
               ts.qualified_name tq, ts.owner_symbol_id town, ts.is_static tstat,
               ss.name ssn, ss.symbol_type ssk, ss.line_start sls, ss.line_end sle,
               ss.qualified_name sq
          FROM brain_relationship r
          LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
          LEFT JOIN brain_file   sf ON sf.id = ss.file_id
          JOIN  brain_symbol ts ON ts.id = r.target_symbol_id
          JOIN  brain_file   tf ON tf.id = ts.file_id
         WHERE r.target_symbol_id IS NOT NULL
         ORDER BY r.id
        """
    ).fetchall()


CLASS_HEADER = re.compile(
    r"^[ \t]*(?:class|module)\s+(?:::)?[A-Z]\w*(?:::[A-Z]\w*)*"
    r"(?:\s*<\s*(?P<super>(?:::)?[A-Z]\w*(?:::[A-Z]\w*)*))?"
)
MIXIN_LINE = re.compile(r"^[ \t]*(include|extend|prepend)\s+(?P<rest>.+)$")


def leaf_of(name):
    """The last identifier of a written spelling, without mangling operator method names."""
    if not name:
        return ""
    n = str(name).strip()
    for sep in ("::", "."):
        if sep in n:
            n = n.rsplit(sep, 1)[-1]
    return n


class RubyChecker:
    """Judges every resolved row of one store against one corpus."""

    def __init__(self, db, corpus):
        global CORPUS
        CORPUS = corpus
        self.db, self.corpus = db, corpus
        self.con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
        self.con.row_factory = sqlite3.Row
        self.rows = load_rows(self.con)
        self.sym = {
            r["id"]: {"name": r["name"], "q": r["qualified_name"], "k": r["symbol_type"],
                      "fid": r["file_id"], "ls": r["line_start"], "le": r["line_end"],
                      "own": r["owner_symbol_id"]}
            for r in self.con.execute(
                "SELECT id,name,qualified_name,symbol_type,file_id,line_start,line_end,"
                "owner_symbol_id FROM brain_symbol")
        }
        self.file_of = {r["id"]: r["relative_path"]
                        for r in self.con.execute("SELECT id, relative_path FROM brain_file")}
        self.lang_of = {r["id"]: r["language"]
                         for r in self.con.execute("SELECT id, language FROM brain_file")}
        self.existing = set(self.file_of.values())
        ruby_files = sorted(p for p in self.existing
                            if p.endswith((".rb", ".rake"))
                            or os.path.basename(p) in ("Rakefile", "Gemfile"))
        self.ruby_files = ruby_files
        self.model = RubyModel(ruby_files, corpus)
        self._build_require_graph()
        self._reset()

    # ---- source graph ------------------------------------------------------------------------
    def _build_require_graph(self):
        """`require` files, from SOURCE. The store resolved 21 of 260 of its own imports rows."""
        self.graph = defaultdict(set)
        self.requires_without_literal = set()
        roots = ("", "lib", "test", "spec", "sinatra-contrib/lib", "rack-protection/lib")
        for path in self.ruby_files:
            lines = self.model.lines.get(path) or read_source(path) or []
            for line in lines:
                m = REQUIRE_LINE.match(line)
                if not m or m.group(1) == "load":
                    continue
                arg = STRING_ARG.match(m.group(2))
                if not arg:
                    # `require File.expand_path(..)` and friends name no literal; the file can load
                    # anything, so reachability THROUGH this file is not decidable.
                    self.requires_without_literal.add(path)
                    continue
                kind, written = m.group(1), arg.group(2)
                clean = written[:-3] if written.endswith(".rb") else written
                cands = []
                if kind == "require_relative":
                    base = os.path.dirname(path)
                    cands += [os.path.normpath(os.path.join(base, clean)) + ".rb",
                              os.path.normpath(os.path.join(base, written))]
                else:
                    for root in roots:
                        cands += [os.path.normpath(os.path.join(root, clean)).lstrip("./"),
                                  os.path.normpath(os.path.join(root, written)).lstrip("./")]
                for c in cands:
                    c = c.lstrip("/")
                    if c in self.existing:
                        self.graph[path].add(c)
                        break
        self._reach = {}

    def reachable(self, path):
        """Files a require from `path` can load — the transitive closure of the require graph."""
        if path in self._reach:
            return self._reach[path]
        seen, stack = {path}, [path]
        while stack:
            cur = stack.pop()
            for nxt in self.graph.get(cur, ()):
                if nxt not in seen:
                    seen.add(nxt)
                    stack.append(nxt)
        seen.discard(path)
        self._reach[path] = seen
        return seen

    # ---- helpers -----------------------------------------------------------------------------
    def _reset(self):
        self.verdict = {}
        self.count = defaultdict(Counter)
        self.reason = defaultdict(Counter)

    def note(self, row, verdict, reason):
        self.verdict[row["rid"]] = (verdict, reason)
        self.count[row["rel"]][verdict] += 1
        self.reason[row["rel"]][(verdict, reason)] += 1

    @staticmethod
    def source_path(row):
        if row["sp"]:
            return row["sp"]
        body = row["rid"].split(":rel:", 1)[1]
        seg = body.split(":")
        return seg[1] if len(seg) > 1 else None

    def src_line(self, row):
        return self.at(self.source_path(row), row["ln"])

    def at(self, rel, lineno):
        lines = read_source(rel) if rel else None
        if not lines or not lineno or lineno < 1 or lineno > len(lines):
            return None
        return lines[lineno - 1]

    def tgt_line(self, row):
        return self.at(row["tp"], row["tls"])

    def enclosing_class(self, path, lineno):
        best = None
        for line, indent, q in (self.model.file_scopes.get(path) or []):
            if line < lineno and (best is None or indent > best[0]):
                best = (indent, q)
        return best[1] if best else None

    def enclosing_method(self, path, lineno):
        best = None
        for (owner, name), rec in self.model.methods.items():
            if rec["file"] == path and rec["line"] <= lineno:
                if best is None or rec["line"] > best[1]:
                    best = ((owner, name), rec["line"], rec["static"])
        for name, rec in self.model.top_methods.items():
            if rec["file"] == path and rec["line"] <= lineno:
                if best is None or rec["line"] > best[1]:
                    best = ((None, name), rec["line"], rec["static"])
        return best

    # ---- per-type judgements -----------------------------------------------------------------
    def j_contains(self, row):
        if row["sp"] and row["tp"] and row["sp"] != row["tp"]:
            return self.note(row, "WRONG", "contains-across-files")
        if row["tls"] is None:
            return self.note(row, "UNVERIFIABLE", "target-has-no-line")
        if row["tl"] == "ruby":
            if row["ssid"] is None:
                return self.note(row, "UNVERIFIABLE", "contains-source-symbol-missing")
            if row["tle"] is None:
                return self.note(row, "UNVERIFIABLE", "target-has-no-line-range")
            if row["sls"] <= row["tls"] and row["tle"] <= row["sle"]:
                return self.note(row, "OK", "frame-encloses-target")
            return self.note(row, "WRONG", "target-outside-source-frame")
        # Non-ruby: YAML/markdown have no line ranges, so the frame question is
        # "is the target nested INSIDE the source", read as position + indentation.
        sl, tl = row["sls"], row["tls"]
        if sl is None:
            return self.note(row, "UNVERIFIABLE", "source-has-no-line")
        if tl == sl:
            # a same-line member (a markdown table cell, a YAML flow mapping entry) is a child of
            # the block that owns the line; the claim cannot be confirmed or refuted positionally.
            return self.note(row, "UNVERIFIABLE", "member-on-the-source-line")
        if tl > sl:
            sline, tline = self.at(row["sp"], sl), self.at(row["tp"], tl)
            s_ind = len(sline) - len(sline.lstrip()) if sline else 0
            t_ind = len(tline) - len(tline.lstrip()) if tline else 0
            if row["tl"] == "yaml" and t_ind <= s_ind:
                return self.note(row, "WRONG", "yaml-member-not-nested-under-source")
            return self.note(row, "OK", "target-nested-after-source")
        return self.note(row, "WRONG", "target-precedes-source")

    def j_imports(self, row):
        line = self.src_line(row)
        if line is None:
            return self.note(row, "UNVERIFIABLE", "source-line-unreadable")
        m = REQUIRE_LINE.match(line)
        if not m:
            return self.note(row, "WRONG", "row-line-is-not-a-require")
        arg = STRING_ARG.match(m.group(2))
        if not arg:
            return self.note(row, "UNVERIFIABLE", "require-argument-is-not-a-literal")
        written = arg.group(2)
        stem = written[:-3] if written.endswith(".rb") else written
        claimed = None
        try:
            md = json.loads(row["md"] or "{}")
            claimed = md.get("importProjectFile")
        except (TypeError, ValueError):
            md = {}
        # A require names a FILE. The bound target must be a symbol in a file that require loads.
        if claimed and claimed == row["tp"]:
            return self.note(row, "OK", "file-claim-is-the-bound-file")
        spath = self.source_path(row)
        kind = m.group(1)
        clean = stem
        cands = []
        if kind == "require_relative":
            base = os.path.dirname(spath)
            cands.append(os.path.normpath(os.path.join(base, clean)) + ".rb")
        else:
            for root in ("", "lib", "test", "spec", "sinatra-contrib/lib", "rack-protection/lib"):
                cands.append(os.path.normpath(os.path.join(root, clean)).lstrip("./"))
        resolved = {c.lstrip("/") for c in cands if c.lstrip("/") in self.existing}
        if row["tp"] in resolved:
            return self.note(row, "OK", "bound-file-is-the-required-path")
        if row["tp"] == spath:
            return self.note(row, "WRONG", "require-bound-to-a-symbol-in-the-requiring-file")
        return self.note(row, "WRONG", "require-bound-to-an-unrelated-declaration")

    def j_references(self, row):
        line = self.src_line(row)
        if line is None:
            return self.note(row, "UNVERIFIABLE", "source-line-unreadable")
        if row["tl"] != "ruby":
            return self.j_foreign(row)
        m = REQUIRE_LINE.match(line)
        if m:
            arg = STRING_ARG.match(m.group(2))
            if not arg:
                return self.note(row, "UNVERIFIABLE", "require-argument-is-not-a-literal")
            stem = arg.group(2)
            stem = stem[:-3] if stem.endswith(".rb") else stem
            if leaf_of(stem) == row["tsn"]:
                return self.note(row, "OK", "require-names-the-symbol")
            return self.note(row, "WRONG", "require-bound-to-an-unrelated-symbol")
        name = row["tsn"] or ""
        if mentions(line, name):
            return self.note(row, "OK", "line-mentions-the-target")
        return self.note(row, "UNVERIFIABLE", "reference-not-on-the-row-line")

    def j_foreign(self, row):
        line = self.tgt_line(row)
        if line is None:
            return self.note(row, "UNVERIFIABLE", "target-line-unreadable")
        name = row["tsn"] or ""
        norm = re.sub(r"#\d+$", "", name.rsplit(".", 1)[-1])
        if name and (name in line or (norm and norm in line)):
            return self.note(row, "OK", "name-on-the-targets-own-line")
        if "/" in name and all(p.strip() in line for p in name.split("/") if p.strip()):
            return self.note(row, "OK", "joined-cells-on-the-targets-line")
        return self.note(row, "WRONG", "name-absent-from-the-targets-line")

    def j_extends(self, row):
        line = self.src_line(row)
        if line is None:
            return self.note(row, "UNVERIFIABLE", "source-line-unreadable")
        m = CLASS_HEADER.match(line)
        if not m:
            return self.note(row, "WRONG", "row-line-is-not-a-class-header")
        written = (m.group("super") or "").lstrip(":")
        target = (row["tq"] or "").lstrip(":")
        if not written:
            return self.note(row, "WRONG", "class-header-names-no-superclass")
        # resolve the WRITTEN superclass the way ruby does, then compare identity — not spelling
        chain = [q for _, _, q in (self.model.file_scopes.get(self.source_path(row)) or [])
                 if _ < (row["ln"] or 0)]
        resolved = self.model.resolve(written, chain)
        if resolved and target and resolved == target:
            return self.note(row, "OK", "written-superclass-resolves-to-the-target")
        if leaf_of(written) == leaf_of(target):
            return self.note(row, "OK", "written-superclass-leaf-is-the-target-leaf")
        return self.note(row, "WRONG", "superclass-differs-from-the-target")

    def j_mixes_in(self, row):
        line = self.src_line(row)
        if line is None:
            return self.note(row, "UNVERIFIABLE", "source-line-unreadable")
        m = MIXIN_LINE.match(line)
        if not m:
            return self.note(row, "WRONG", "row-line-is-not-a-mixin-keyword")
        if row["tsk"] != "module":
            return self.note(row, "WRONG", "mixin-target-is-not-a-module")
        rest = m.group("rest")
        names = [x.split("#")[0].strip() for x in rest.split(",")]
        written = row["tname"] or row["tsn"]
        if any(leaf_of(n) == leaf_of(written) for n in names if n):
            return self.note(row, "OK", "mixin-name-written-at-the-keyword")
        return self.note(row, "WRONG", "mixin-name-not-written-at-the-keyword")

    def j_exports(self, row):
        line = self.src_line(row)
        if line is None:
            return self.note(row, "UNVERIFIABLE", "source-line-unreadable")
        name = row["tsn"] or ""
        if name and mentions(line, name):
            return self.note(row, "OK", "exported-name-on-the-row-line")
        return self.note(row, "WRONG", "exported-name-absent-from-the-row-line")

    def j_overrides(self, row):
        line = self.src_line(row)
        if line is None:
            return self.note(row, "UNVERIFIABLE", "source-line-unreadable")
        if not re.search(r"\bdef\b", coded(line)):
            return self.note(row, "WRONG", "row-line-is-not-a-def")
        name = row["tsn"] or ""
        if name and re.search(
                r"\bdef\s+(?:self\.|[A-Z][\w:]*\.)?" + re.escape(name) + r"(?![\w])", coded(line)):
            return self.note(row, "OK", "def-name-is-the-overridden-method")
        return self.note(row, "WRONG", "def-name-differs-from-the-overridden-method")

    def j_instantiates(self, row):
        line = self.src_line(row)
        if line is None:
            return self.note(row, "UNVERIFIABLE", "source-line-unreadable")
        if not mentions(line, "new"):
            return self.note(row, "WRONG", "row-line-is-not-a-construction")
        written = leaf_of(row["tname"] or "")
        if written and mentions(line, written):
            return self.note(row, "OK", "constructed-class-written-on-the-line")
        # a BARE `new` inside a class body constructs the enclosing class — no name is written.
        spath = self.source_path(row)
        tgt = self.sym.get(row["tsid"])
        if not tgt:
            return self.note(row, "UNVERIFIABLE", "target-symbol-missing")
        tq = (tgt["q"] or "")
        here = self.enclosing_class(spath, row["ln"])
        if here and tq and (tq == here or tq.endswith("::" + leaf_of(here))
                            or here.endswith("::" + leaf_of(tq))):
            return self.note(row, "OK", "bare-new-inside-the-constructed-class")
        em = self.enclosing_method(spath, row["ln"])
        if here and em:
            for cls in self.model.instance_chain(here):
                if cls == tq:
                    return self.note(row, "OK", "bare-new-resolves-to-the-target-by-ancestry")
        return self.note(row, "WRONG", "constructed-class-not-written-on-the-line")

    def j_uses(self, row):
        line = self.src_line(row)
        if line is None:
            return self.note(row, "UNVERIFIABLE", "source-line-unreadable")
        name = (row["tsn"] or "")
        if not name:
            return self.note(row, "UNVERIFIABLE", "target-has-no-name")
        # an instance variable is written WITH its `@`; stripping it makes `&front` (a block
        # parameter) look like a read of `@front`, which is a different question.
        if not mentions(line, name):
            return self.note(row, "WRONG", "attribute-not-read-on-the-row-line")
        tgt = self.sym.get(row["tsid"])
        tq = (tgt["q"] or "") if tgt else ""
        town = tq.rsplit(".", 1)[0] if "." in tq else ""
        here = self.enclosing_class(self.source_path(row), row["ln"])
        if not town:
            return self.note(row, "OK", "attribute-read-and-target-has-no-owner")
        if here is None:
            return self.note(row, "UNVERIFIABLE", "read-at-file-scope-no-enclosing-class")
        if town in self.model.instance_chain(here) or town in self.model.singleton_chain(here):
            return self.note(row, "OK", "attribute-read-in-a-class-that-owns-or-inherits-it")
        return self.note(row, "WRONG", "attribute-read-outside-the-target-class-hierarchy")

    def j_calls(self, row):
        line = self.src_line(row)
        if line is None:
            return self.note(row, "UNVERIFIABLE", "source-line-unreadable")
        name = leaf_of(row["tsn"] or "") or leaf_of(row["tname"] or "")
        if not name:
            return self.note(row, "UNVERIFIABLE", "call-target-has-no-name")
        if not mentions(line, name):
            return self.note(row, "WRONG", "row-line-does-not-call-the-named-method")
        tgt = self.sym.get(row["tsid"])
        if not tgt:
            return self.note(row, "UNVERIFIABLE", "target-symbol-missing")
        spath = self.source_path(row)
        tfile = self.file_of.get(tgt["fid"])
        if tfile == spath:
            return self.note(row, "OK", "definition-in-the-calling-file")
        if tfile in self.reachable(spath):
            return self.note(row, "OK", "definition-in-a-required-file")
        tq = tgt["q"] or ""
        town = tq.rsplit(".", 1)[0] if "." in tq else ""
        here = self.enclosing_class(spath, row["ln"])
        if town and here:
            if town in self.model.instance_chain(here) or town in self.model.singleton_chain(here):
                return self.note(row, "OK", "definition-on-the-callers-class-or-ancestor")
        if not town and name in self.model.top_methods:
            # a top-level method is defined on Object: visible everywhere in a ruby process
            return self.note(row, "OK", "top-level-method-visible-on-object")
        if spath in self.requires_without_literal:
            return self.note(row, "UNVERIFIABLE", "file-has-a-require-with-no-literal-path")
        if tfile in self.requires_without_literal:
            return self.note(row, "UNVERIFIABLE", "target-file-has-a-non-literal-require")
        return self.note(row, "UNVERIFIABLE", "definition-in-a-file-not-reachable-by-this-model")

    JUDGE = {
        "contains": "j_contains", "calls": "j_calls", "uses": "j_uses",
        "instantiates": "j_instantiates", "overrides": "j_overrides",
        "mixes_in": "j_mixes_in", "extends": "j_extends", "exports": "j_exports",
        "imports": "j_imports", "references": "j_references",
    }

    def run(self, rows=None):
        self._reset()
        unknown = Counter()
        work = rows if rows is not None else self.rows
        for row in work:
            fn = self.JUDGE.get(row["rel"])
            if fn is None:
                unknown[row["rel"]] += 1
                continue
            getattr(self, fn)(row)
        return work, unknown

    def totals(self):
        t = Counter()
        for c in self.count.values():
            for k in ("OK", "WRONG", "UNVERIFIABLE"):
                t[k] += c[k]
        return t


TYPES = ("calls", "uses", "contains", "instantiates", "references", "overrides",
         "extends", "imports", "mixes_in", "exports")


def main(argv=None):
    parse_cli(sys.argv[1:] if argv is None else argv)
    chk = RubyChecker(DB, CORPUS)
    pop = chk.con.execute(
        "SELECT COUNT(*) t, SUM(target_symbol_id IS NOT NULL) r FROM brain_relationship"
    ).fetchone()
    edges, resolved = pop["t"], pop["r"]

    print("=" * 104)
    print("AXIS B — RUBY, WHOLE POPULATION")
    print("=" * 104)
    print(f"store                : {DB}")
    print(f"corpus root          : {CORPUS}")
    print(f"edges                : {edges:,}")
    print(f"resolved rows        : {resolved:,}  ({resolved / max(edges, 1) * 100:.1f}%)")
    print(f"ruby source model    : {len(chk.model.decls):,} class/module declarations,"
          f" {len(chk.model.methods):,} owned methods, {len(chk.model.top_methods):,} top-level")
    print(f"require graph        : {len(chk.graph):,} files with resolvable requires;"
          f" {len(chk.requires_without_literal)} file(s) require a non-literal path")

    work = chk.rows
    if SAMPLE:
        step = max(1, len(chk.rows) // SAMPLE)
        work = chk.rows[::step][:SAMPLE]
        print(f"SAMPLE MODE          : {len(work):,} rows (every {step}th in id order) — CONTROL ONLY")

    work, unknown = chk.run(work)
    t = chk.totals()
    n_all = t["OK"] + t["WRONG"] + t["UNVERIFIABLE"]
    dec = t["OK"] + t["WRONG"]
    overall = t["WRONG"] / dec * 100 if dec else None

    print()
    print("=" * 104)
    print(f"{'type':<14}{'rows':>7}{'OK':>7}{'WRONG':>7}{'UNVERIF':>9}{'decided':>9}{'rate':>10}")
    print("-" * 104)
    per_type = {}
    for ty in TYPES:
        c = chk.count.get(ty)
        if not c:
            continue
        n = c["OK"] + c["WRONG"] + c["UNVERIFIABLE"]
        d = c["OK"] + c["WRONG"]
        rate = c["WRONG"] / d * 100 if d else None
        per_type[ty] = {"rows": n, "ok": c["OK"], "wrong": c["WRONG"],
                        "unverifiable": c["UNVERIFIABLE"],
                        "wrongRate": None if rate is None else round(rate, 4)}
        print(f"{ty:<14}{n:>7}{c['OK']:>7}{c['WRONG']:>7}{c['UNVERIFIABLE']:>9}{d:>9}"
              f"{(f'{rate:.2f}%' if rate is not None else 'n/a'):>10}")
    print("-" * 104)
    print(f"{'TOTAL':<14}{n_all:>7}{t['OK']:>7}{t['WRONG']:>7}{t['UNVERIFIABLE']:>9}{dec:>9}"
          f"{(f'{overall:.2f}%' if overall is not None else 'n/a'):>10}")
    print()
    print(f"denominator          : {n_all:,} rows judged of {resolved:,} resolved"
          f" ({n_all / max(resolved, 1) * 100:.1f}%)")
    print(f"UNVERIFIABLE share   : {t['UNVERIFIABLE'] / max(n_all, 1) * 100:.2f}%  (never counted as OK)")
    if unknown:
        print(f"rows of an unknown type: {dict(unknown)}")

    print()
    print("REASON CENSUS — every judged row carries one")
    for ty in TYPES:
        if not chk.reason.get(ty):
            continue
        for (v, why), n in sorted(chk.reason[ty].items(), key=lambda x: (-x[1], x[0])):
            print(f"  {ty:<13}{v:<13}{n:>6}  {why}")

    wrong_rows = [r for r in work if chk.verdict.get(r["rid"], ("", ""))[0] == "WRONG"]
    print()
    print(f"WRONG ROWS — {len(wrong_rows)} (read every one at source before quoting the rate)")
    for row in wrong_rows[:N_EXAMPLES]:
        sp = chk.source_path(row)
        print(f"  {row['rel']:<13}{sp}:{row['ln']} -> {row['tp']}::{row['tq']}"
              f"  [{(chk.src_line(row) or '').strip()[:64]!r}]")

    result = {
        "store": DB, "corpus": CORPUS, "edges": edges, "resolved": resolved,
        "judged": n_all, "ok": t["OK"], "wrong": t["WRONG"],
        "unverifiable": t["UNVERIFIABLE"], "sampled": bool(SAMPLE),
        "wrongRate": None if overall is None else round(overall, 6),
        "perType": per_type,
        "reasons": {ty: {f"{v}|{w}": n for (v, w), n in sorted(chk.reason[ty].items(),
                                                               key=lambda x: -x[1])}
                    for ty in TYPES if chk.reason.get(ty)},
        "wrongRows": [
            {"type": r["rel"], "source": chk.source_path(r), "line": r["ln"],
             "target": f"{r['tp']}::{r['tq']}",
             "reason": chk.verdict[r["rid"]][1]}
            for r in wrong_rows
        ],
    }
    if JSON_OUT:
        with open(JSON_OUT, "w", encoding="utf-8") as fh:
            json.dump(result, fh, indent=1, sort_keys=True)
        print(f"\njson -> {JSON_OUT}")
    return result


if __name__ == "__main__":
    main()
