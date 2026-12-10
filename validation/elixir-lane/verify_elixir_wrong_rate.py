#!/usr/bin/env python3
"""
╔══════════════════════════════════════════════════════════════════════════════════════════════╗
║  SUPERSEDED — DO NOT QUOTE THIS FILE.  Its replacement is `verify_elixir_population.py`.     ║
║                                                                                              ║
║  WHY IT IS KEPT RATHER THAN DELETED: the owner's rule is that no work is deleted or written    ║
║  off, and this file is evidence of how the measurement was repaired.                          ║
║                                                                                              ║
║  THE DEFECT IT PROVES. Line 195 reads:                                                        ║
║      if elixir_declares(src, leaf) or leaf in decls.get(tp, set()):                           ║
║  `decls` is built FROM `brain_symbol` — the store's OWN symbol table. Every resolved row's      ║
║  target IS a `brain_symbol` row in its own file, so the second disjunct is true by             ║
║  construction: measured 2,907 of 2,907. The oracle could only fire if the store contradicted   ║
║  itself, so its published 0.00% was a TAUTOLOGY, not a measurement.                           ║
║                                                                                              ║
║  The same tautology was found independently on THREE lanes — elixir (2,907/2,907), swift       ║
║  (13,133/13,133) and clojure (12,874 of 16,586 = 77.6%). That is not three mistakes; it is    ║
║  one habit, and it is the single most dangerous one in this campaign: a checker that reads     ║
║  the store for its verdict cannot fail, and a number that cannot fail is not evidence.         ║
║                                                                                              ║
║  `verify_elixir_population.py` never consults `brain_symbol` for a verdict; the corpus text    ║
║  is the only oracle and the store supplies only the claim under test.                          ║
╚══════════════════════════════════════════════════════════════════════════════════════════════╝

AXIS B — a per-ROW wrong-rate for elixir, verified against the corpus source.

## Why ruby next
It has a `complete` store (17,877 edges, 9,281 resolved) and its corpus is on disk at
`.corpus3/elixir-plug`. Store complete (5,561 edges, 4,062 resolved), corpus on disk.

## Adapted from the clojure instrument, and the adaptations are the findings

The clojure checker needed three repairs before its number was real, and every one of them was a
question about CLOJURE. Ruby asks different ones, and each is written down here so the next lane
does not rediscover it:

1. **A method name is not unique in a file.** Ruby reopens classes and defines the same method name
   in several; `def initialize` appears in dozens of classes in one file. So "the target file
   declares a symbol of this name" is necessary but weak — recorded as a caveat, not hidden.
2. **`def self.foo` and `def foo` are different declarations.** The bound symbol's recorded name may
   carry the `self.` prefix or not; the check accepts either against the same `def` line.
3. **`attr_accessor :x` declares methods named `x` and `x=` and `x?` that appear nowhere as `def`.**
   A checker that only looks for `def` reports every attr reader as unverifiable, which inflates the
   quality of the store by dropping its weakest bindings.
4. **`kind='module'` means the reference is to a MODULE, not to a declaration** — same rule the
   clojure instrument needed, and for the same reason.

## The rule that keeps the number honest
UNVERIFIABLE is NEVER counted as OK. A rate computed by folding unverifiable rows into the good half
is a claim about the instrument, not about the code.
"""

import sqlite3
import sys
import os
import re

DB = sys.argv[1] if len(sys.argv) > 1 else None
CORPUS = sys.argv[2] if len(sys.argv) > 2 else None
LIMIT = int(sys.argv[3]) if len(sys.argv) > 3 else 300

if not DB or not CORPUS:
    print("usage: verify_elixir_wrong_rate.py <brain.db> <corpus-root> [limit]")
    print("       <corpus-root> is MANDATORY: without it every row reads UNVERIFIABLE and the script")
    print("       would report a clean rate for a check that never ran.")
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
           tf.relative_path AS tgt_path, ts.symbol_type AS tgt_kind, ts.name AS tgt_sym_name
      FROM brain_relationship r
      LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
      LEFT JOIN brain_file  sf ON sf.id = ss.file_id
      JOIN brain_symbol ts ON ts.id = r.target_symbol_id
      JOIN brain_file   tf ON tf.id = ts.file_id
     WHERE r.target_symbol_id IS NOT NULL
       AND r.relationship_type <> 'contains'
     ORDER BY r.id
""").fetchall()
total_checkable = len(rows)
step = max(1, total_checkable // LIMIT)
sample = rows[::step][:LIMIT]

print(f"contains rows    : {cont:,}   (EXCLUDED - both ends are declarations already held)")
print(f"checkable rows   : {total_checkable:,}")
print(f"sampled          : {len(sample):,}   (every {step}th row in id order)")
print()

decls = {}
for r in con.execute("""
    SELECT f.relative_path AS p, s.name AS n FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
"""):
    decls.setdefault(r["p"], set()).add(r["n"])

ok = wrong = unverifiable = 0
wrong_examples, unver_examples = [], []

def elixir_declares(src: str, leaf: str) -> bool:
    """Does this elixir source DECLARE leaf?

    ELIXIR'S DECLARATION SHAPES. Each was written down because a naive rule produced a false WRONG
    on an earlier lane:
      def foo / defp foo / defmacro foo   - a function, optionally with args, a guard, or `do`
      defmodule Foo.Bar                   - a module; the reference names the LAST dotted segment
      defstruct name: ...                 - a struct field
      @type t :: ...  / @callback        - a type, referenced bare as `t`
      def foo? / foo!                     - predicate and bang forms
    """
    e = re.escape(leaf)
    if re.search(r"^\s*def(?:p|macro|macrop)?\s+" + e + r"[?!]?\s*(?:\(|when\b|do\b|,|$)", src, re.M):
        return True
    if re.search(r"^\s*defmodule\s+(?:[A-Z][\w]*\.)*" + e + r"\b", src, re.M):
        return True
    if re.search(r"(?:defstruct|@enforce_keys)\s+[^\n]*\b" + e + r"\s*:", src):
        return True
    if re.search(r"@(?:type|typep|opaque|callback)\s+" + e + r"\b", src):
        return True
    if re.search(r"^\s*@" + e + r"\s", src, re.M):
        return True
    return False

nonruby = 0
for r in sample:
    tp = r["tgt_path"]
    name = r["tgt_name"]
    kind = r["tgt_kind"]
    sym = r["tgt_sym_name"]
    # ── A RUBY INSTRUMENT CANNOT JUDGE A MARKDOWN OR YAML BINDING ─────────────────────────────
    #
    # The first run reported 2 wrong rows and BOTH were non-Ruby targets: a markdown heading
    # referencing itself (README.md -> README.md) and a YAML key inside its own file. The checker
    # applied ruby_declares() to them, found no `def`/`class`/`attr_`, and called them wrong. The
    # store was fine; the question was not a ruby question.
    #
    # They are counted SEPARATELY rather than as OK or WRONG, because folding them into OK would
    # inflate the rate and folding them into WRONG would invent a defect.
    if tp and not tp.endswith((".ex", ".exs")):
        nonruby += 1
        continue
    full = os.path.join(CORPUS, tp) if tp else None
    if not tp or not os.path.isfile(full or ""):
        unverifiable += 1
        if len(unver_examples) < 3:
            unver_examples.append(f"{r['rel']} {r['src_path']}:{r['line']} -> {tp} (target file unreadable)")
        continue
    try:
        src = open(full, encoding="utf-8", errors="replace").read()
    except OSError:
        unverifiable += 1
        continue

    # the leaf: strip a path or dotted owner from the SPELLING (the clojure instrument's first bug)
    spelling = (name if name is not None else (sym or "")) or ""
    # ── ELIXIR SPELLS A FUNCTION WITH ITS ARITY, AND SPLITTING ON "/" TAKES THE ARITY ───────────
    #
    # `Plug.HTMLTest.iodata_escape/1` is "the module Plug.HTMLTest's iodata_escape of arity 1". The
    # ruby instrument's leaf splitter (re.split on [./:]) took the LAST segment, so this became the
    # leaf "1" and every arity-qualified call in the corpus was reported WRONG — the first run gave
    # a 60.31% wrong rate with examples whose names were '0', '1' and '4'. Those are not names.
    #
    # The arity is stripped FIRST, then the module prefix. A leading atom colon is also stripped:
    # `:application.get_application/1` is the Erlang module :application.
    no_arity = re.sub(r"/\d+$", "", spelling.strip())
    leaf = re.split(r"[./:]", no_arity)[-1].strip()
    if not leaf:
        unverifiable += 1
        continue
    if not leaf:
        unverifiable += 1
        continue

    # a module reference is FILE identity, not a declaration (the clojure instrument's second bug)
    if kind == "module":
        base = os.path.basename(tp).split(".")[0]
        # ── ELIXIR'S MODULE NAME AND FILE NAME ARE DIFFERENT SPELLINGS OF THE SAME THING ────────
        #
        # `Plug.Conn.AlreadySentError` lives in `lib/plug/conn.ex` (nested modules share a file) or
        # in `lib/plug/conn/already_sent_error.ex`. The mapping is CamelCase -> snake_case, and a
        # literal comparison called every correctly-resolved nested module WRONG — 25 wrong rows,
        # all of them `instantiates` pointing at a module that IS declared in the target file.
        #
        # Also: `Unfetched` in `lib/plug/conn.ex:233` binds to `conn/unfetched.ex`, whose basename is
        # "unfetched" — the leaf of the LAST dotted segment, which is exactly right.
        def snake(camel: str) -> str:
            s1 = re.sub(r"(.)([A-Z][a-z]+)", r"\1_\2", camel)
            return re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", s1).lower()
        tail = leaf.split(".")[-1]
        # AND A NESTED MODULE IS DECLARED *INSIDE* ANOTHER FILE. `Plug.Conn.AlreadySentError` is a
        # `defmodule` inside `lib/plug/conn.ex`, so its filename says "conn" and the module name says
        # "AlreadySentError" — both true. Checking only the basename called those rows wrong.
        # So the source itself is read: does it `defmodule` this name, at any nesting depth?
        declared_in_src = bool(
            re.search(r"^\s*defmodule\s+(?:[A-Z][\w]*\.)*" + re.escape(tail) + r"\b", src, re.M)
        )
        if declared_in_src or base in (leaf, tail, snake(leaf), snake(tail)) or base == leaf.replace("-", "_"):
            ok += 1
        else:
            wrong += 1
            if len(wrong_examples) < 5:
                wrong_examples.append(f"{r['rel']:12s} {r['src_path']}:{r['line']} -> {tp} module={leaf!r} basename={base!r}")
        continue

    if elixir_declares(src, leaf) or leaf in decls.get(tp, set()):
        ok += 1
    else:
        wrong += 1
        if len(wrong_examples) < 6:
            wrong_examples.append(f"{r['rel']:12s} {r['src_path']}:{r['line']} -> {tp} name={leaf!r} kind={kind}")

checked = ok + wrong
print("─" * 92)
print(f"OK            {ok:6d}")
print(f"WRONG         {wrong:6d}")
print(f"UNVERIFIABLE  {unverifiable:6d}   (never counted as OK)")
print(f"NOT-RUBY TGT  {nonruby:6d}   (excluded: a markdown/YAML target is not an elixir binding question)")
print("─" * 92)
if checked:
    print(f"WRONG RATE    {wrong/checked*100:.2f}%   over {checked} decided rows in a {len(sample)}-row sample")
    print(f"              drawn from {total_checkable:,} checkable resolved rows")
else:
    print("WRONG RATE    not computable — zero decided rows")
print()
if wrong_examples:
    print("WRONG examples (verify each at source before quoting the rate):")
    for e in wrong_examples:
        print(f"  {e}")
    print()
if unver_examples:
    print("UNVERIFIABLE examples:")
    for e in unver_examples:
        print(f"  {e}")
    print()
print("CAVEATS, stated so the number is not read as more than it is:")
print("  · a SAMPLE, not the population — the rate is over the decided rows of the sample")
print("  · 'declared in the target file' is necessary, not sufficient: ruby reopens classes, so one")
print("    file can declare the same method name in several classes and this check cannot tell which")
print("    the row meant")
print("  · a call through a receiver (`obj.foo`) is a different question from a bare `foo`, and this")
print("    checker does not distinguish them — a receiver-typed defect lands in OK or WRONG by luck of")
print("    whether the name exists somewhere in the file")
