#!/usr/bin/env python3
"""THE GO-DEFECT CHECK FOR DART: does any withdrawal reject a target declared in the SAME DIRECTORY
or the SAME `part` GROUP as the source?

In Go a package is a directory, so a same-directory file is always reachable; a guard treating
"different package" as "not reachable" withdrew ~8,400 legitimate bindings. Dart's analogues are:
  - the SAME DIRECTORY (a library's siblings, and every `part` file lives with its library)
  - the SAME `part` GROUP (`part 'x.dart'` / `part of 'y.dart'` — one library, one scope)
If any withdrawn row names a target declared in the source's own directory or part group, that
binding is provably reachable and the withdrawal is the same defect.
"""
import sqlite3, sys, collections
DB = sys.argv[1]
db = sqlite3.connect(f"file:{DB}?mode=ro", uri=True); db.execute("PRAGMA query_only=1")
pid = db.execute("SELECT project_id FROM brain_index_status WHERE project_id<>'__schema__' LIMIT 1").fetchone()[0]

path_of = {f: p for f, p in db.execute("SELECT id, relative_path FROM brain_file WHERE project_id=?", (pid,))}
decl_file = collections.defaultdict(list)   # name -> [file_id]
for n, f in db.execute("""SELECT name, file_id FROM brain_symbol
        WHERE project_id=? AND name IS NOT NULL AND name<>''""", (pid,)):
    decl_file[n].append(f)

dir_of = lambda p: p.rsplit("/", 1)[0] if "/" in p else ""

# part groups: a file declaring `part 'x'` shares a library with x
import re, os
part_group = {}
for f, p in path_of.items():
    if not p.endswith(".dart"): continue
    try: txt = open(os.path.join(".corpus3/flutter", p), encoding="utf-8", errors="replace").read(4000)
    except Exception: continue
    for m in re.finditer(r"^\s*part\s+['\"]([^'\"]+)['\"]", txt, re.M):
        tgt = os.path.normpath(os.path.join(os.path.dirname(p), m.group(1)))
        part_group.setdefault(f, set()).add(tgt)

WITHDRAWN = """FROM brain_relationship r
   JOIN brain_symbol ss ON ss.id=r.source_symbol_id
   JOIN brain_file f ON f.id=ss.file_id
  WHERE r.project_id=? AND lower(COALESCE(f.language,''))='dart'
    AND r.target_symbol_id IS NULL
    AND COALESCE(json_extract(r.metadata,'$.bindingPolicy'),'') LIKE 'withdrawn-%'"""
tot = db.execute(f"SELECT COUNT(*) {WITHDRAWN}", (pid,)).fetchone()[0]
rows = db.execute(f"SELECT r.target_external, ss.file_id {WITHDRAWN}", (pid,)).fetchall()

same_dir = same_part = 0
ex = []
for name, sf in rows:
    sp = path_of.get(sf, "")
    sd = dir_of(sp)
    pg = part_group.get(sf, set())
    hit_dir = hit_part = False
    for tf in decl_file.get(name, ()):
        tp = path_of.get(tf, "")
        if tp and dir_of(tp) == sd: hit_dir = True
        if tp and (tp in pg or sp in part_group.get(tf, set())): hit_part = True
    if hit_dir: same_dir += 1
    if hit_part: same_part += 1
    if (hit_dir or hit_part) and len(ex) < 8:
        ex.append((name, sp, hit_dir, hit_part))

print(f"withdrawn dart rows: {tot:,}")
print(f"  target declared in the SAME DIRECTORY : {same_dir:,}  ({same_dir/max(1,tot)*100:.1f}%)")
print(f"  target in the SAME part group         : {same_part:,}  ({same_part/max(1,tot)*100:.1f}%)")
print(f"  (a row can be both; union counted separately)")
print("\nsamples legitimately rejected by a reachability premise:")
for n, sp, hd, hp in ex:
    print(f"  {n:<34} {'DIR' if hd else '   '} {'PART' if hp else '    '}  {sp}")
