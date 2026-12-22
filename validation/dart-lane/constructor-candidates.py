#!/usr/bin/env python3
"""THE CONSTRUCTOR-CANDIDATE SET — how many GAP rows does the `constructor` naming defect block?

`4b9bfac71` fixes `name: namedSegment ?? "constructor"`. Before it, every named constructor was
called `constructor`, so no symbol was named `circular` and `Radius.circular(...)` had nothing to
bind to. This counts the rows the fix can reach: a DOTTED gap target whose CLASS exists as a symbol
and whose SEGMENT is absent as a symbol — i.e. the segment can only be a constructor.
"""
import sqlite3, sys, collections
DB = sys.argv[1]
db = sqlite3.connect(f"file:{DB}?mode=ro", uri=True); db.execute("PRAGMA query_only=1")
pid = db.execute("SELECT project_id FROM brain_index_status WHERE project_id<>'__schema__' LIMIT 1").fetchone()[0]

syms = set(n for (n,) in db.execute("SELECT DISTINCT name FROM brain_symbol"))
# classes/owners that exist
classes = set(n for (n,) in db.execute(
    "SELECT DISTINCT name FROM brain_symbol WHERE symbol_type IN ('class','mixin','enum','extension','type_alias')"))

rows = db.execute("""
  SELECT r.target_external, r.relationship_type
    FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id=r.source_symbol_id
    JOIN brain_file f ON f.id=ss.file_id
   WHERE r.project_id=? AND lower(COALESCE(f.language,''))='dart'
     AND r.target_symbol_id IS NULL
     AND json_extract(r.metadata,'$.isExternalTarget') IS NOT 1
     AND json_extract(r.metadata,'$.bindingPolicy') IS NULL""", (pid,)).fetchall()
N = len(rows)

cand = collections.Counter(); rows_c = []
other = collections.Counter()
for tex, typ in rows:
    if tex is None or "." not in tex: 
        other["bare or empty"] += 1; continue
    cls, seg = tex.split(".", 1)
    if not cls[:1].isupper():
        other["dotted, lowercase head"] += 1; continue
    if cls not in classes:
        other["head class NOT in store"] += 1; continue
    if seg in syms:
        other["head exists, segment EXISTS"] += 1; continue
    cand[(typ, seg)] += 1; rows_c.append(tex)
    other["head exists, segment ABSENT  <-- constructor candidate"] += 1

t = sum(cand[k] for k in cand)
print(f"DART GAP {N:,}\n")
print(f"{'bucket':<52}{'rows':>9}")
print("-"*61)
for k, v in other.most_common(): print(f"{k:<52}{v:>9,}")
print("-"*61)
print(f"{'CONSTRUCTOR CANDIDATES':<52}{t:>9,}   ({t/N*100:.1f}% of GAP)")
print(f"\ntop 15 candidate segments:")
for (typ, seg), c in cand.most_common(15): print(f"  {c:>6,}  {seg:<32} via {typ}")
