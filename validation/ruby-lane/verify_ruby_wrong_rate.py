#!/usr/bin/env python3
"""
AXIS B — a per-ROW wrong-rate for ruby, verified against the corpus source.

## Why ruby next
It has a `complete` store (17,877 edges, 9,281 resolved) and its corpus is on disk at
`.corpus3/ruby-sinatra`. It is one of the five top-15 languages that have never had a wrong rate.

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
    print("usage: verify_ruby_wrong_rate.py <brain.db> <corpus-root> [limit]")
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

def ruby_declares(src: str, leaf: str) -> bool:
    """Does this ruby source DECLARE leaf, by any of the four shapes ruby uses?"""
    e = re.escape(leaf)
    # `def foo`, `def foo?`, `def foo!`, `def foo=`, and `def self.foo` / `def Klass.foo`
    if re.search(r"^\s*def\s+(?:self\.|[A-Z][\w:]*\.)?" + e + r"[?!=]?\s*(?:\(|$)", src, re.M):
        return True
    # attr_accessor / attr_reader / attr_writer :foo  — declares foo, foo=, and friends with no `def`
    if re.search(r"attr_(?:accessor|reader|writer)\s+(?:[^#\n]*\s)?:" + e + r"\b", src):
        return True
    # a bare constant/class/module assignment
    if re.search(r"^\s*(?:class|module)\s+" + e + r"\b", src, re.M):
        return True
    if re.search(r"^\s*" + e + r"\s*=", src, re.M):
        return True
    # an alias
    if re.search(r"alias(?:_method)?\s+:" + e + r"\b", src):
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
    if tp and not tp.endswith((".rb", ".rake", ".gemspec", "Rakefile", "Gemfile")):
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
    leaf = re.split(r"[./:]", spelling)[-1].strip()
    if not leaf:
        unverifiable += 1
        continue

    # a module reference is FILE identity, not a declaration (the clojure instrument's second bug)
    if kind == "module":
        base = os.path.basename(tp).split(".")[0]
        if base == leaf or base == leaf.replace("-", "_"):
            ok += 1
        else:
            wrong += 1
            if len(wrong_examples) < 5:
                wrong_examples.append(f"{r['rel']:12s} {r['src_path']}:{r['line']} -> {tp} module={leaf!r} basename={base!r}")
        continue

    if ruby_declares(src, leaf) or leaf in decls.get(tp, set()):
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
print(f"NOT-RUBY TGT  {nonruby:6d}   (excluded: a markdown/YAML target is not a ruby binding question)")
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
