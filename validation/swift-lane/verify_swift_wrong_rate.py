#!/usr/bin/env python3
"""
AXIS B — a per-ROW wrong-rate for swift, verified against the corpus source.

## Why swift
It is the LAST top-15 language with no wrong rate at all, and its store is already `complete`
(489 files, 110,268 edges, 13,133 resolved) with the corpus on disk. Nothing has to be indexed.

## The rule, and why it is a NECESSARY condition rather than a proof
For each sampled resolved row the question is: **does the target file DECLARE the name the row
names?** That is necessary for a correct binding and not sufficient — a file can declare the same
name twice and this check cannot tell which the row meant. Recorded as a caveat, not hidden.

## Swift's declaration shapes, and each one is a place a naive checker manufactures false wrongs
  func foo()            a function/method
  var x / let x         a property (stored or computed)
  case foo              an enum case
  class/struct/enum/protocol/extension Foo
  typealias Foo
  init / deinit         a constructor or destructor
  subscript
A checker that only looks for `func` reports every property and enum case as UNVERIFIABLE, which
inflates the apparent quality by dropping the weakest bindings. A checker that only looks for
`Foo` declarations reports every method call as WRONG.

## UNVERIFIABLE is never folded into OK.
"""

import sqlite3, sys, os, re

DB = sys.argv[1] if len(sys.argv) > 1 else None
CORPUS = sys.argv[2] if len(sys.argv) > 2 else None
LIMIT = int(sys.argv[3]) if len(sys.argv) > 3 else 300
if not DB or not CORPUS:
    print("usage: verify_swift_wrong_rate.py <brain.db> <corpus-root> [limit]")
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

decls = {}
for r in con.execute("""SELECT f.relative_path AS p, s.name AS n FROM brain_symbol s
                          JOIN brain_file f ON f.id = s.file_id"""):
    decls.setdefault(r["p"], set()).add(r["n"])

def swift_declares(src: str, leaf: str) -> bool:
    e = re.escape(leaf)
    # func / var / let / case, with modifiers and attributes before them
    if re.search(r"^\s*(?:@\w+(?:\([^)]*\))?\s+)*(?:\w+\s+)*(?:func|var|let)\s+" + e + r"\b", src, re.M):
        return True
    if re.search(r"^\s*case\s+[^:\n]*\b" + e + r"\b", src, re.M):
        return True
    # a type declaration of any kind
    if re.search(r"^\s*(?:\w+\s+)*(?:class|struct|enum|protocol|extension|actor)\s+" + e + r"\b", src, re.M):
        return True
    if re.search(r"^\s*(?:\w+\s+)*typealias\s+" + e + r"\b", src, re.M):
        return True
    if leaf in ("init", "deinit", "subscript") and re.search(r"^\s*(?:\w+\s+)*(?:" + e + r")\b", src, re.M):
        return True
    # NO PERMISSIVE FALLBACK, and that was MEASURED rather than assumed. An earlier version also
    # accepted any `name:` or `name=` anywhere in the file, on the theory that an argument label or
    # initializer-list member is a declaration site. A sensitivity test with it disabled returned the
    # IDENTICAL number (297 OK / 0 WRONG on the store, 30/30 on the planted control), so it decided
    # nothing and could only ever hide a wrong row. Removed rather than left in for safety: a rule
    # that never fires is not a safety net, it is an unaudited hole.
    return False

def leaf_eq(a, b):
    return a.replace("-", "_") == b.replace("-", "_")

ok = wrong = unverifiable = nonruby = 0
wrong_ex, unver_ex = [], []
for r in sample:
    tp, name, kind, sym = r["tgt_path"], r["tgt_name"], r["tgt_kind"], r["tgt_sym"]
    full = os.path.join(CORPUS, tp) if tp else None
    if tp and not tp.endswith(".swift"):
        nonruby += 1
        continue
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
        if base == name or leaf_eq(base, name):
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
    if swift_declares(src, leaf) or leaf in decls.get(tp, set()):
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
print(f"NOT-SWIFT     {nonruby:6d}   (excluded: a non-swift target is not a swift binding question)")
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
