#!/usr/bin/env python3
"""HOW MANY dart rows can a PROVABLE restore recover?

The JS/Python reachability heuristic in applyR1ScopingRefusal withdrew 73,277 dart rows on a
premise that does not hold for Dart (a dart specifier is not a path, and a dart library's scope is
the transitive export closure). The rows are now by_design -- not gap -- so recovering them raises
RESOLVED, hence internal coverage.

A restore is PROVABLE only when exactly ONE declaration of the row's own target name lives in a
file the source can reach through the resolved import+export graph. Anything else is a guess and is
counted as refused.
"""
import sqlite3, sys, collections
DB = sys.argv[1] if len(sys.argv) > 1 else (
    ".tmp-dart/flutter/projects/701fe119f75be5a354d92d833b7c18df3eebbe5a/brain.db")
db = sqlite3.connect(f"file:{DB}?mode=ro", uri=True); db.execute("PRAGMA query_only=1")
proj = db.execute("SELECT project_id FROM brain_index_status WHERE project_id<>'__schema__' LIMIT 1").fetchone()[0]

modfile = {s: f for s, f in db.execute(
    "SELECT id, file_id FROM brain_symbol WHERE project_id=? AND symbol_type='module'", (proj,))}

def edges(t):
    g = collections.defaultdict(set)
    for s, tg in db.execute("""SELECT source_symbol_id, target_symbol_id FROM brain_relationship
        WHERE project_id=? AND relationship_type=? AND target_symbol_id IS NOT NULL""", (proj, t)):
        a, b = modfile.get(s), modfile.get(tg)
        if a and b and a != b: g[a].add(b)
    return g
imp, exp = edges("imports"), edges("exports")
ccache = {}
def clo(f):
    if f in ccache: return ccache[f]
    seen, st = set(), list(exp.get(f, ()))
    while st:
        c = st.pop()
        if c in seen: continue
        seen.add(c); st.extend(exp.get(c, ()))
    ccache[f] = seen; return seen
rcache = {}
def reach(src):
    if src in rcache: return rcache[src]
    out = set()
    for m in imp.get(src, ()): out.add(m); out |= clo(m)
    rcache[src] = out; return out

# declarations of a name, per file
decl = collections.defaultdict(list)
for sid, n, f in db.execute("SELECT id, name, file_id FROM brain_symbol WHERE project_id=?", (proj,)):
    decl[n].append((sid, f))

rows = db.execute("""SELECT r.id, r.target_external, r.relationship_type, ss.file_id
  FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id
  JOIN brain_file f ON f.id=ss.file_id
 WHERE r.project_id=? AND lower(COALESCE(f.language,''))='dart' AND r.target_symbol_id IS NULL
   AND json_extract(r.metadata,'$.bindingPolicy')='refused-r1-bare-leaf-unscoped'""", (proj,)).fetchall()

prov = amb = unreach = 0; byk = collections.Counter()
for rid, name, typ, sf in rows:
    cands = [fid for _sid, fid in decl.get(name, []) if fid in reach(sf)]
    if len(cands) == 1: prov += 1; byk[typ] += 1
    elif len(cands) > 1: amb += 1
    else: unreach += 1
print(f"dart refused-r1 rows                       {len(rows):,}")
print(f"  PROVABLE restore (1 decl in scope)       {prov:,}   <-- by_design -> resolved")
print(f"  ambiguous (2+ decls in scope)            {amb:,}")
print(f"  no declaration in scope                  {unreach:,}")
print("\nprovable restores by kind:")
for t, c in byk.most_common(): print(f"  {t:<14}{c:>8,}")
