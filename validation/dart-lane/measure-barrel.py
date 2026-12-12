#!/usr/bin/env python3
"""MEASURE the barrel/re-export ceiling for dart refused-r1 rows.

The store's r1 scoping refusal unbinds a row when "no import of the source file reaches the
target FILE". It tests direct imports only, so a library reached through a re-export
(`import 'package:flutter/widgets.dart'` -> widgets.dart `export 'src/widgets/framework.dart'`)
reads as unreachable even though it is exactly reachable. This measures how many rows that is.
"""
import sqlite3, sys, collections

DB = sys.argv[1] if len(sys.argv) > 1 else ".tmp-dart/flutter/projects/701fe119f75be5a354d92d833b7c18df3eebbe5a/brain.db"
db = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
db.execute("PRAGMA query_only=1")
proj = db.execute("SELECT project_id FROM brain_file LIMIT 1").fetchone()[0]

# file id -> relative_path, and relative_path -> file id
rel, fid = {}, {}
for i, p in db.execute("SELECT id, relative_path FROM brain_file WHERE project_id=?", (proj,)):
    rel[i] = p; fid[p] = i

# module symbol id -> file id it lives in
modfile = {}
for sid, f in db.execute("SELECT id, file_id FROM brain_symbol WHERE project_id=? AND symbol_type='module'", (proj,)):
    modfile[sid] = f

# export graph: exporting module file -> set of exported file ids (target resolved OR by path)
exp = collections.defaultdict(set)
for sid, tid, tex in db.execute(
    """SELECT source_symbol_id, target_symbol_id, target_external FROM brain_relationship
       WHERE project_id=? AND relationship_type='exports'""", (proj,)):
    src = modfile.get(sid)
    if not src: continue
    tgt = modfile.get(tid) if tid else fid.get(tex) or fid.get(tex.split(':')[0])
    if tgt and tgt != src: exp[src].add(tgt)

# transitive closure (bounded: barrel chains in dart are shallow)
def closure(root):
    seen, stack = set(), [root]
    while stack:
        cur = stack.pop()
        for nxt in exp.get(cur, ()):
            if nxt not in seen:
                seen.add(nxt); stack.append(nxt)
    return seen
CLOSURE = {f: closure(f) for f in exp}

# import edges: source file -> module file it imports (direct)
imp = collections.defaultdict(set)
for sid, tid, tex in db.execute(
    """SELECT source_symbol_id, target_symbol_id, target_external FROM brain_relationship
       WHERE project_id=? AND relationship_type='imports'""", (proj,)):
    ts = db.execute("SELECT file_id FROM brain_symbol WHERE id=?", (sid,)).fetchone()
    if not ts: continue
    tgt = modfile.get(tid) if tid else (fid.get(tex) or fid.get(tex.split(':')[0]))
    if tgt: imp[ts[0]].add(tgt)

# unique declarations only
decl = collections.defaultdict(list)
for sid, n, f in db.execute("SELECT id, name, file_id FROM brain_symbol WHERE project_id=?", (proj,)):
    decl[n].append(f)

rows = db.execute(
    """SELECT r.id, r.target_external, r.relationship_type, ss.file_id
         FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id
        WHERE r.project_id=? AND r.target_symbol_id IS NULL
          AND json_extract(r.metadata,'$.bindingPolicy')='refused-r1-bare-leaf-unscoped'""",
    (proj,)).fetchall()

reachable = 0; already_direct = 0; no_decl = 0; by_type = collections.Counter()
for rid, name, typ, sfile in rows:
    d = decl.get(name) or []
    if len(d) != 1: no_decl += 1; continue
    tfile = d[0]
    if tfile in imp.get(sfile, ()):
        already_direct += 1; continue          # the refuser's own test should have seen this
    if tfile in CLOSURE.get(sfile, set()):
        reachable += 1; by_type[typ] += 1
    elif any(tfile in CLOSURE.get(m, set()) for m in imp.get(sfile, ())):
        reachable += 1; by_type[typ] += 1

print(f"refused-r1 rows scanned          {len(rows):,}")
print(f"  target name not uniquely declared  {no_decl:,}")
print(f"  target file DIRECTLY imported      {already_direct:,}")
print(f"  target file reached via RE-EXPORT  {reachable:,}   <-- the barrel class")
print(f"  unreachable even through exports   {len(rows)-no_decl-already_direct-reachable:,}")
for t, c in by_type.most_common():
    print(f"      {t:<14} {c:,}")
