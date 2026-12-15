#!/usr/bin/env python3
"""RE-MEASURE THE AMBIGUITY WITH A GUARD THAT IS ACTUALLY SAFE.

The first pass grouped declarations by their OWNER NAME. That is unsafe in two ways and both would
have produced a restore that binds a wrong symbol:

  1. Two DIFFERENT classes in different reachable files can share a name (a duplicated `Foo`). Grouped
     by name they look like "same owner" and the guard would accept, then bind to one of them
     arbitrarily. Their owner_symbol_id differs, so this is a real ambiguity.
  2. Every LIBRARY-SCOPE declaration has a NULL owner. Two unrelated top-level `helper()` functions
     in two reachable files are both NULL-owner, so the guard would accept and bind whichever came
     first. That is the worst case, because bare top-level names are the most common target shape.

So the guard used here is identity-based and strict:
  ACCEPT only when the set of reachable declarations has EXACTLY ONE distinct (file_id) — i.e. one
  declaration SITE — regardless of how many symbol rows point at it. Anything else refuses.

Reported alongside: the name-grouped figure, so the difference between the two is visible and the
first number cannot be quoted as if it were safe.
"""
import sqlite3, sys, collections
DB = sys.argv[1]
db = sqlite3.connect(f"file:{DB}?mode=ro", uri=True); db.execute("PRAGMA query_only=1")
pid = db.execute("SELECT project_id FROM brain_index_status WHERE project_id<>'__schema__' LIMIT 1").fetchone()[0]

decls = collections.defaultdict(list)   # name -> [(symbol_id, file_id, owner_id, owner_name)]
for sid, name, fid, oid, oname in db.execute("""
    SELECT s.id, s.name, s.file_id, s.owner_symbol_id, o.name
      FROM brain_symbol s LEFT JOIN brain_symbol o ON o.id = s.owner_symbol_id
     WHERE s.project_id=? AND s.name IS NOT NULL AND s.name<>''""", (pid,)):
    decls[name].append((sid, fid, oid, oname))

modfile = {s: f for s, f in db.execute(
    "SELECT id, file_id FROM brain_symbol WHERE project_id=? AND symbol_type='module'", (pid,))}
def edges(t):
    g = collections.defaultdict(set)
    for s, tg in db.execute("""SELECT source_symbol_id, target_symbol_id FROM brain_relationship
          WHERE project_id=? AND relationship_type=? AND target_symbol_id IS NOT NULL""", (pid, t)):
        a, b = modfile.get(s), modfile.get(tg)
        if a and b and a != b: g[a].add(b)
    return g
imp, exp = edges("imports"), edges("exports")
cc, rc_ = {}, {}
def clo(f):
    if f in cc: return cc[f]
    seen, st = set(), list(exp.get(f, ()))
    while st:
        c = st.pop()
        if c in seen: continue
        seen.add(c); st.extend(exp.get(c, ()))
    cc[f] = seen; return seen
def reach(src):
    if src in rc_: return rc_[src]
    out = set()
    for m in imp.get(src, ()): out.add(m); out |= clo(m)
    rc_[src] = out; return out

rows = db.execute("""SELECT r.target_external, ss.file_id FROM brain_relationship r
      JOIN brain_symbol ss ON ss.id=r.source_symbol_id
      JOIN brain_file f ON f.id=ss.file_id
     WHERE r.project_id=? AND lower(COALESCE(f.language,''))='dart'
       AND r.target_symbol_id IS NULL
       AND json_extract(r.metadata,'$.bindingPolicy')='refused-r1-bare-leaf-unscoped'""", (pid,)).fetchall()

c = collections.Counter(); byname = collections.Counter(); n_amb = 0
for name, sf in rows:
    cands = decls.get(name, [])
    if len(cands) == 1: continue
    n_amb += 1
    # the UNSAFE name-grouped view, kept only to show what it would have claimed
    owners = set(o for _s, _f, _oi, o in cands)
    byname["SAME owner-name" if len(owners) <= 1 else "DIFFERENT owner-name"] += 1
    # the SAFE identity-based view
    r = reach(sf)
    ins = [(sid, fid, oid) for sid, fid, oid, _o in cands if fid in r]
    if not ins:
        c["NO reachable declaration"] += 1; continue
    sites = set(fid for _s, fid, _o in ins)
    if len(sites) == 1:
        c["EXACTLY ONE reachable declaration site  <-- SAFE to restore"] += 1
    else:
        oids = set(o for _s, _f, o in ins)
        if len(oids) == 1 and None not in oids:
            c["multiple sites but ONE owner id (same class split?)  <-- still refused"] += 1
        else:
            c["multiple sites, different owners (or any NULL owner)  <-- refused"] += 1

print(f"ambiguous rows: {n_amb:,}\n")
print("UNSAFE name-grouped view (what the FIRST measurement reported):")
for k, v in byname.most_common(): print(f"  {k:<52}{v:>9,}  ({v/n_amb*100:.1f}%)")
print("\nSAFE identity-based view (one declaration SITE only):")
for k, v in c.most_common(): print(f"  {k:<52}{v:>9,}  ({v/n_amb*100:.1f}%)")
