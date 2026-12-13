#!/usr/bin/env python3
"""WHY did the same source files emit 31,516 FEWER edges?

Edges are emitted by analyzers, not by resolution, so a same-population edge deficit cannot be
caused by corpus widening. It means analyzer emission changed between the two index runs (the
old store was built with an older dist; the new one with current dist). That is a CONFOUND and it
must be reported, not hidden inside a GAP delta.

Also identifies the 2 files that were never written.
"""
import sqlite3
OLD = ".tmp-dart/flutter/projects/701fe119f75be5a354d92d833b7c18df3eebbe5a/brain.db"
NEW = ".tmp-dart/flutter/projects/dd46081901e0fd907e44d92d833b7c18df3eebbe5a/brain.db".replace("dd46081901e0fd907e44d92d833b7c18df3eebbe5a","dd46081901e0fd907e44a30c9e5a8321dd2e9ff5")
o = sqlite3.connect(f"file:{OLD}?mode=ro", uri=True); o.execute("PRAGMA query_only=1")
n = sqlite3.connect(f"file:{NEW}?mode=ro", uri=True); n.execute("PRAGMA query_only=1")
opid = o.execute("SELECT project_id FROM brain_index_status WHERE project_id<>'__schema__' LIMIT 1").fetchone()[0]
npid = n.execute("SELECT project_id FROM brain_index_status WHERE project_id<>'__schema__' LIMIT 1").fetchone()[0]

# per-kind edge counts, same population
Q = """SELECT r.relationship_type, COUNT(*) FROM brain_relationship r
        JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file f ON f.id=ss.file_id
       WHERE r.project_id=? AND lower(COALESCE(f.language,''))='dart' {} GROUP BY 1"""
b = dict(o.execute(Q.format(""), (opid,)).fetchall())
a = dict(n.execute(Q.format("AND f.relative_path LIKE 'packages/flutter/%'"), (npid,)).fetchall())
print(f"{'kind':<14}{'before':>10}{'after':>10}{'delta':>10}")
print("-"*44)
for k in sorted(set(b)|set(a), key=lambda x:-b.get(x,0)):
    print(f"{k:<14}{b.get(k,0):>10,}{a.get(k,0):>10,}{a.get(k,0)-b.get(k,0):>+10,}")
print("-"*44)
print(f"{'TOTAL':<14}{sum(b.values()):>10,}{sum(a.values()):>10,}{sum(a.values())-sum(b.values()):>+10,}")

# symbols: did emission change, or did files drop out?
sb = o.execute("""SELECT COUNT(*) FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
                  WHERE s.project_id=? AND lower(COALESCE(f.language,''))='dart'""",(opid,)).fetchone()[0]
sa = n.execute("""SELECT COUNT(*) FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
                  WHERE s.project_id=? AND lower(COALESCE(f.language,''))='dart'
                    AND f.relative_path LIKE 'packages/flutter/%'""",(npid,)).fetchone()[0]
print(f"\ndart SYMBOLS same population: before {sb:,}  after {sa:,}  delta {sa-sb:+,}")
fb = o.execute("SELECT COUNT(*) FROM brain_file WHERE project_id=? AND lower(language)='dart'",(opid,)).fetchone()[0]
fa = n.execute("SELECT COUNT(*) FROM brain_file WHERE project_id=? AND lower(language)='dart' AND relative_path LIKE 'packages/flutter/%'",(npid,)).fetchone()[0]
print(f"dart FILES  same population: before {fb:,}  after {fa:,}  delta {fa-fb:+,}")
