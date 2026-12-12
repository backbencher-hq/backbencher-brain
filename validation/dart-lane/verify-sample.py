#!/usr/bin/env python3
"""VERIFY the provable-restore claim against the REAL SOURCE, not against the index."""
import sqlite3, sys, collections, random
DB = sys.argv[1] if len(sys.argv) > 1 else (
    ".tmp-dart/flutter/projects/701fe119f75be5a354d92d833b7c18df3eebbe5a/brain.db")
db = sqlite3.connect(f"file:{DB}?mode=ro", uri=True); db.execute("PRAGMA query_only=1")
proj = db.execute("SELECT project_id FROM brain_index_status WHERE project_id<>'__schema__' LIMIT 1").fetchone()[0]
modfile = {s: f for s, f in db.execute("SELECT id, file_id FROM brain_symbol WHERE project_id=? AND symbol_type='module'", (proj,))}
# ABSOLUTE path, not relative_path: relative paths are project-relative and do not open from the
# working directory, so a verifier that reads them silently reads "" and reports 0/8 confirmed.
rel = {i: p for i, p in db.execute("SELECT id, path FROM brain_file WHERE project_id=?", (proj,))}
def edges(t):
    g = collections.defaultdict(set)
    for s, tg in db.execute("SELECT source_symbol_id, target_symbol_id FROM brain_relationship WHERE project_id=? AND relationship_type=? AND target_symbol_id IS NOT NULL", (proj, t)):
        a, b = modfile.get(s), modfile.get(tg)
        if a and b and a != b: g[a].add(b)
    return g
imp, exp = edges("imports"), edges("exports")
cc = {}
def clo(f):
    if f in cc: return cc[f]
    seen, st = set(), list(exp.get(f, ()))
    while st:
        c = st.pop()
        if c in seen: continue
        seen.add(c); st.extend(exp.get(c, ()))
    cc[f] = seen; return seen
rc = {}
def reach(src):
    if src in rc: return rc[src]
    out = set()
    for m in imp.get(src, ()): out.add(m); out |= clo(m)
    rc[src] = out; return out
decl = collections.defaultdict(list)
for sid, n, f in db.execute("SELECT id, name, file_id FROM brain_symbol WHERE project_id=?", (proj,)):
    decl[n].append((sid, f))
rows = db.execute("""SELECT r.id, r.target_external, r.relationship_type, ss.file_id, ss.name
  FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id
  JOIN brain_file f ON f.id=ss.file_id
 WHERE r.project_id=? AND lower(COALESCE(f.language,''))='dart' AND r.target_symbol_id IS NULL
   AND json_extract(r.metadata,'$.bindingPolicy')='refused-r1-bare-leaf-unscoped'""", (proj,)).fetchall()
prov = []
for rid, name, typ, sf, sname in rows:
    c = [fid for _s, fid in decl.get(name, []) if fid in reach(sf)]
    if len(c) == 1: prov.append((rid, name, typ, sf, sname, c[0]))
random.seed(7)
sample = random.sample(prov, min(8, len(prov)))
print(f"provable {len(prov):,}; verifying {len(sample)} against source text\n")
conf = 0
for rid, name, typ, sf, sname, tf in sample:
    def src_of(f):
        try: return open(rel[f], encoding="utf-8", errors="replace").read()
        except Exception: return ""
    stext, ttext = src_of(sf), src_of(tf)
    # does the target file actually declare the name?
    import re
    declares = re.search(r"(class|mixin|enum|extension|typedef|abstract class)\s+" + re.escape(name) + r"\b", ttext) is not None
    mentioned = name in stext
    conf += bool(declares and mentioned)
    print(f"{typ:<13}{name:<28} declares={declares}  mentioned_in_source={mentioned}")
    print(f"   src {rel[sf].split(".corpus3/flutter/")[-1]}")
    print(f"   tgt {rel[tf].split(".corpus3/flutter/")[-1]}")
print(f"\nCONFIRMED {conf}/{len(sample)}")
