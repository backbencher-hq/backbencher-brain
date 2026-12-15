#!/usr/bin/env python3
"""DOES THE GO DEFECT APPLY TO DART? The discriminator is LIBRARY-SCOPE vs MEMBER.

Go's defect: a package is a DIRECTORY, so a sibling file's TOP-LEVEL declaration is always in
scope. The guard treated "different package" as "unreachable" and withdrew them wrongly.

Dart is NOT like this. A directory is not a scope: only an `import`/`export` (or a `part`) brings a
sibling's declarations into view. So for dart the question is not "same directory" but "same
directory AND the target is a LIBRARY-SCOPE declaration that an import would expose". An INSTANCE
MEMBER reached through a receiver (`x.close`, `obj.path`) is not made visible by co-location at all
— it needs a RECEIVER TYPE, which is a different resolver problem.

So this splits the same-directory rows by whether the target is library-scope (no owner) or a
member (has an owner). Only the library-scope ones could be the Go defect.
"""
import sqlite3, sys, collections
DB = sys.argv[1]
db = sqlite3.connect(f"file:{DB}?mode=ro", uri=True); db.execute("PRAGMA query_only=1")
pid = db.execute("SELECT project_id FROM brain_index_status WHERE project_id<>'__schema__' LIMIT 1").fetchone()[0]
path_of = {f: p for f, p in db.execute("SELECT id, relative_path FROM brain_file WHERE project_id=?", (pid,))}
dir_of = lambda p: p.rsplit("/", 1)[0] if "/" in p else ""

# name -> declarations, split by library-scope (owner NULL) vs member (owner present)
lib = collections.defaultdict(list); mem = collections.defaultdict(list)
for n, f, ow in db.execute("""SELECT name, file_id, owner_symbol_id FROM brain_symbol
        WHERE project_id=? AND name IS NOT NULL AND name<>''""", (pid,)):
    (lib if ow is None else mem)[n].append(f)

W = """FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id
       JOIN brain_file f ON f.id=ss.file_id
      WHERE r.project_id=? AND lower(COALESCE(f.language,''))='dart'
        AND r.target_symbol_id IS NULL
        AND COALESCE(json_extract(r.metadata,'$.bindingPolicy'),'') LIKE 'withdrawn-%'"""
rows = db.execute(f"SELECT r.target_external, ss.file_id {W}", (pid,)).fetchall()

c = collections.Counter()
for name, sf in rows:
    sd = dir_of(path_of.get(sf, ""))
    lib_same = any(dir_of(path_of.get(t, "")) == sd for t in lib.get(name, ()))
    mem_same = any(dir_of(path_of.get(t, "")) == sd for t in mem.get(name, ()))
    if lib_same: c["LIBRARY-SCOPE decl in same dir  <-- Go defect candidate"] += 1
    elif mem_same: c["instance MEMBER in same dir    <-- needs receiver type, NOT the Go defect"] += 1
    else: c["no same-dir declaration"] += 1

tot = sum(c.values())
print(f"withdrawn dart rows: {tot:,}")
for k, v in c.most_common():
    print(f"  {k:<66}{v:>8,}  ({v/tot*100:.1f}%)")
