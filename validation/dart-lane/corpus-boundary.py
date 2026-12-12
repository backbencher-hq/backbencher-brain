#!/usr/bin/env python3
"""PROVE the GAP is a CORPUS BOUNDARY, at package granularity.

The claim to defend: of the 29,811 GAP rows, 28,345 name a target whose declaration lives in a
package that was NEVER INDEXED (on disk, 8 of 9 packages present; the store carries 1).
"""
import sqlite3, sys, re, os, collections
DB = sys.argv[1] if len(sys.argv) > 1 else (
    ".tmp-dart/flutter/projects/701fe119f75be5a354d92d833b7c18df3eebbe5a/brain.db")
db = sqlite3.connect(f"file:{DB}?mode=ro", uri=True); db.execute("PRAGMA query_only=1")
proj = db.execute("SELECT project_id FROM brain_index_status WHERE project_id<>'__schema__' LIMIT 1").fetchone()[0]

# indexed packages
idx = collections.Counter()
for (p,) in db.execute("SELECT relative_path FROM brain_file WHERE project_id=? AND lower(language)='dart'", (proj,)):
    m = re.search(r"/(?:packages|dev)/([^/]+)/", "/" + p)
    idx[m.group(1) if m else "(root)"] += 1

# packages present ON DISK in the corpus
CORPUS = ".corpus3/flutter"
disk = collections.Counter()
for base, _dirs, files in os.walk(CORPUS):
    if any(f.endswith(".dart") for f in files):
        m = re.search(r"/packages/([^/]+)/|/dev/([^/]+)/", base + "/")
        if m: disk[m.group(1) or m.group(2)] += sum(1 for f in files if f.endswith(".dart"))

print("packages ON DISK in the corpus (dart files):")
for k, v in disk.most_common(): print(f"  {k:<42}{v:>6,}{'   INDEXED' if k in idx else ''}")
print(f"\nindexed: {len(idx)} package(s) = {sum(idx.values()):,} dart files")
print(f"on disk: {len(disk)} package(s) = {sum(disk.values()):,} dart files")

GAP = """FROM brain_relationship r
 JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file f ON f.id=ss.file_id
 WHERE r.project_id=? AND lower(COALESCE(f.language,''))='dart' AND r.target_symbol_id IS NULL
   AND json_extract(r.metadata,'$.isExternalTarget') IS NOT 1
   AND json_extract(r.metadata,'$.bindingPolicy') IS NULL"""

# which package does the SOURCE import, for each gap row?
imps = collections.defaultdict(list)
for fid, p in db.execute("SELECT file_id, import_path FROM brain_import WHERE project_id=?", (proj,)):
    imps[fid].append(p)
srcf = {}
for rid, fid in db.execute("""SELECT r.id, ss.file_id FROM brain_relationship r
   JOIN brain_symbol ss ON ss.id=r.source_symbol_id WHERE r.project_id=?""", (proj,)):
    srcf[rid] = fid

rows = db.execute(f"SELECT r.id, r.relationship_type {GAP}", (proj,)).fetchall()
cls = collections.Counter()
for rid, typ in rows:
    ps = [s[8:].split("/")[0] for s in imps.get(srcf.get(rid), []) if s.startswith("package:")]
    missing = [p for p in ps if p not in idx]
    if missing: cls["imports an UNINDEXED package"] += 1
    else: cls["no unindexed package import"] += 1
print(f"\nGAP rows {len(rows):,}:")
for k, c in cls.most_common(): print(f"  {k:<38}{c:>8,}  ({c/len(rows)*100:.1f}%)")
