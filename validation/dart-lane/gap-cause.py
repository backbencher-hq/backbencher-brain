#!/usr/bin/env python3
"""WHY does each GAP row not resolve? Classified against the corpus boundary.

The store indexed ONE package of the flutter checkout (`packages/flutter`, 2,904 of the 6,641
.dart files present). A name imported from `package:flutter_test/...` therefore names something
that exists ON DISK but NOT in the indexed population — a corpus boundary, not a resolver miss.
This script separates that from a genuine gap.
"""
import sqlite3, sys, collections, os, re
DB = sys.argv[1] if len(sys.argv) > 1 else (
    ".tmp-dart/flutter/projects/701fe119f75be5a354d92d833b7c18df3eebbe5a/brain.db")
db = sqlite3.connect(f"file:{DB}?mode=ro", uri=True); db.execute("PRAGMA query_only=1")
proj = db.execute("SELECT project_id FROM brain_index_status WHERE project_id<>'__schema__' LIMIT 1").fetchone()[0]

# indexed packages
pkgs = collections.Counter()
for (p,) in db.execute("SELECT relative_path FROM brain_file WHERE project_id=? AND lower(language)='dart'", (proj,)):
    m = re.search(r"/(?:packages|dev)/([^/]+)/", "/" + p)
    pkgs[m.group(1) if m else "(root)"] += 1
print("INDEXED dart packages:", dict(pkgs), "\n")

GAP = """FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id
 JOIN brain_file f ON f.id=ss.file_id
 WHERE r.project_id=? AND lower(COALESCE(f.language,''))='dart' AND r.target_symbol_id IS NULL
   AND json_extract(r.metadata,'$.isExternalTarget') IS NOT 1
   AND json_extract(r.metadata,'$.bindingPolicy') IS NULL"""

print("gap rows carrying the ANALYZER'S OWN external proof (importOutsideProject):")
for t, c in db.execute(f"SELECT r.relationship_type, COUNT(*) {GAP} AND json_extract(r.metadata,'$.importOutsideProject')=1 GROUP BY 1 ORDER BY 2 DESC", (proj,)):
    print(f"  {t:<12}{c:>7,}")
n_proof = db.execute(f"SELECT COUNT(*) {GAP} AND json_extract(r.metadata,'$.importOutsideProject')=1", (proj,)).fetchone()[0]

# for the rest: does the source file import a package that is NOT indexed?
print("\nfor the remaining gap rows, what does the SOURCE file import?")
os_pkgs = set(pkgs)
rows = db.execute(f"""SELECT r.id, r.relationship_type, r.target_external,
                             json_extract(r.metadata,'$.receiverCause')
                      {GAP} AND COALESCE(json_extract(r.metadata,'$.importOutsideProject'),0)=0""", (proj,)).fetchall()
importsByFile = collections.defaultdict(list)
for fid, p in db.execute("SELECT file_id, import_path FROM brain_import WHERE project_id=?", (proj,)):
    importsByFile[fid].append(p)
srcOf = {}
for rid, fid in db.execute("""SELECT r.id, ss.file_id FROM brain_relationship r
   JOIN brain_symbol ss ON ss.id=r.source_symbol_id WHERE r.project_id=?""", (proj,)):
    srcOf[rid] = fid
cls = collections.Counter(); byk = collections.Counter()
for rid, typ, tex, rc in rows:
    imps = importsByFile.get(srcOf.get(rid), [])
    unindexed = [s for s in imps if s.startswith("package:") and s[8:].split("/")[0] not in os_pkgs]
    if unindexed: cls["source imports an UNINDEXED package"] += 1
    elif any(s.startswith("dart:") for s in imps): cls["dart: SDK import in scope"] += 1
    else: cls["no unindexed/SDK import in scope"] += 1
print(f"  analyzer already proved external : {n_proof:,}")
for k, c in cls.most_common(): print(f"  {k:<40}{c:>7,}")
