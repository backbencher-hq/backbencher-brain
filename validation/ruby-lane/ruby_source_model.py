"""
A SOURCE-LEVEL Ruby declaration model, embedded in the checker rather than read from the store.

WHY THIS EXISTS — the store cannot be the authority for its own reachability question.
`lib/sinatra/main.rb:30  class Application < Base` is bound in the store to
`Rack::Protection::Base`; the source says `Sinatra::Base`. Any call resolved through that ancestry
would be judged against a superclass the source does not name, i.e. the checker would inherit the
defect it is supposed to find. So the class/module structure (nesting, superclass, mixins, method
owners) is read from the SOURCE here, and the store is used only for the DECLARATION INVENTORY
(which files define which names) — never for class structure.

Scope model: a stack. Walking lines in order, a `class`/`module` line closes every open scope whose
indent is >= its own, then becomes the innermost scope. Every other non-blank, non-comment line is
attributed to the innermost open scope. That is exactly how a reader parses indented Ruby, and it is
robust to `end`-less one-liners (`class Foo; end`) because those pop on the next line's indent.

The limit this implies, stated so the number is not read as more: it is an INDENTATION model, not a
parser. A class opened inside a heredoc or a `%w[]` literal, or a file indented inconsistently, would
be attributed wrongly. `model-unaligned` counts the rows where the model and the store disagree about
which class a method belongs to; it is printed with the result.
"""

import os
import re

CLASS_LINE = re.compile(
    r"^(?P<indent>[ \t]*)(?P<kind>class|module)\s+"
    r"(?P<name>(?:::)?[A-Z]\w*(?:::[A-Z]\w*)*)"
    r"(?:\s*<\s*(?P<super>(?:::)?[A-Z]\w*(?:::[A-Z]\w*)*))?"
)
MIXIN_LINE = re.compile(r"^(?P<indent>[ \t]*)(?P<kw>include|extend|prepend)\s+(?P<rest>.+)$")
DEF_LINE = re.compile(
    r"^(?P<indent>[ \t]*)def\s+(?P<singleton>self\.)?"
    r"(?P<name>[A-Za-z_]\w*[?!=]?|\[\]=?|<<|<=>|===|==|!=|=~|!~|[+\-*/%<>!~^&|]+)"
)
CONST_NAME = re.compile(r"^(?:::)?[A-Z]\w*(?:::[A-Z]\w*)*$")


def read_lines(corpus, rel):
    try:
        with open(os.path.join(corpus, rel), encoding="utf-8", errors="replace") as fh:
            return fh.read().splitlines()
    except OSError:
        return None


def indent_of(line):
    return len(line) - len(line.lstrip())


class RubyModel:
    """Declarations, owners, superclasses, mixins — all read from source, in one ordered pass."""

    def __init__(self, ruby_files, corpus):
        self.corpus = corpus
        self.decls = {}        # qualified -> {kind, file, line, super_written}
        self.methods = {}      # (owner_qualified, name) -> {static, file, line}
        self.top_methods = {}  # name -> {static, file, line}
        self.supers = {}       # qualified -> resolved super qualified (or the written name)
        self.mixins = {}       # qualified -> [(kw, resolved name, line)]
        self.file_scopes = {}  # file -> [(line, indent, qualified)]
        self.lines = {}
        for path in ruby_files:
            lines = read_lines(corpus, path)
            if lines is None:
                continue
            self.lines[path] = lines
            self._walk(path, lines)
        for q, d in self.decls.items():
            sw = d.get("super_written")
            if sw:
                self.supers[q] = self.resolve(sw, d.get("chain") or []) or sw.lstrip(":")

    # ---- the ordered pass --------------------------------------------------------------------
    def _walk(self, path, lines):
        stack = []          # [(indent, qualified, kind)]
        self.file_scopes[path] = []
        for i, line in enumerate(lines, 1):
            stripped = line.lstrip()
            if not stripped or stripped.startswith("#"):
                continue
            ind = indent_of(line)
            # a class line closes every scope at the same-or-deeper indent
            m = CLASS_LINE.match(line)
            if m:
                while stack and ind <= stack[-1][0]:
                    stack.pop()
                written = m.group("name")
                parent = stack[-1][1] if stack else None
                if written.startswith("::") or "::" in written:
                    qualified = written.lstrip(":")
                elif parent:
                    qualified = f"{parent}::{written}"
                else:
                    qualified = written
                self.decls.setdefault(qualified, {
                    "kind": "module" if m.group("kind") == "module" else "class",
                    "file": path, "line": i,
                    "super_written": m.group("super"),
                    "chain": [s[1] for s in stack],
                })
                stack.append((ind, qualified, self.decls[qualified]["kind"]))
                self.file_scopes[path].append((i, ind, qualified))
                continue
            # everything else belongs to the innermost open scope, unless the line's indent has
            # already escaped it (which happens for `end`, at the scope's own indent)
            while stack and ind <= stack[-1][0]:
                # a `def` at indent == class indent is a class-body def only when no `end` closed it;
                # in indented ruby a def at that indent is a TOP-LEVEL def, so popping is right.
                stack.pop()
            owner = stack[-1][1] if stack else None
            chain = [s[1] for s in stack]
            mm = MIXIN_LINE.match(line)
            if mm and owner is not None:
                for raw in mm.group("rest").split(","):
                    raw = raw.split("#")[0].strip()
                    if not CONST_NAME.match(raw):
                        continue
                    resolved = self.resolve(raw, chain) or raw.lstrip(":")
                    self.mixins.setdefault(owner, []).append((mm.group("kw"), resolved, i))
                continue
            md = DEF_LINE.match(line)
            if md:
                rec = {"static": bool(md.group("singleton")), "file": path, "line": i}
                if owner is not None:
                    rec["owner"] = owner
                    self.methods.setdefault((owner, md.group("name")), rec)
                else:
                    self.top_methods.setdefault(md.group("name"), rec)

    # ---- constant lookup ---------------------------------------------------------------------
    def resolve(self, written, chain):
        """Ruby's constant lookup, approximated: innermost enclosing scope outward, then top."""
        if written.startswith("::"):
            bare = written.lstrip(":")
            return bare if bare in self.decls else None
        parts = written.split("::")
        for i in range(len(chain), -1, -1):
            prefix = "::".join(chain[:i])
            cand = f"{prefix}::{written}" if prefix else written
            if cand in self.decls:
                return cand
            head = f"{prefix}::{parts[0]}" if prefix else parts[0]
            if len(parts) > 1 and head in self.decls:
                cand = "::".join([head] + parts[1:])
                if cand in self.decls:
                    return cand
        return None

    # ---- reachability ------------------------------------------------------------------------
    def instance_chain(self, q, seen=None, depth=0):
        """Everything whose INSTANCE methods are visible on an instance of `q`, self first."""
        if not q or depth > 24:
            return []
        seen = seen if seen is not None else set()
        if q in seen:
            return []
        seen.add(q)
        out = [q]
        for kw, name, _ in self.mixins.get(q, []):
            if kw in ("include", "prepend"):
                out.extend(self.instance_chain(name, seen, depth + 1))
        sup = self.supers.get(q)
        if sup:
            out.extend(self.instance_chain(sup, seen, depth + 1))
        return out

    def singleton_chain(self, q, seen=None, depth=0):
        """What a bare call in a class body dispatches to: `self` is the class object."""
        if not q or depth > 24:
            return []
        seen = seen if seen is not None else set()
        if q in seen:
            return []
        seen.add(q)
        out = [q]
        for kw, name, _ in self.mixins.get(q, []):
            if kw == "extend":
                out.extend(self.instance_chain(name, seen, depth + 1))
        sup = self.supers.get(q)
        if sup:
            out.extend(self.singleton_chain(sup, seen, depth + 1))
        return out
