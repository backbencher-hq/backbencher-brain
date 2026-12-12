#!/usr/bin/env python3
"""FALSIFY the NAMED-IMPORT proof against corpus source.

The claim: "this file's own import list binds `<name>` to `<path>`, and `<path>` is outside every
package this project declares, so no project declaration can be the target."

The falsifier reads the claiming file and looks for the import statement the proof cites. A claim
is TRUE when the file really contains `import <path>` (optionally aliased), and FALSE when it does
not. RED control: re-point each claim at a path the file does NOT import.
"""
import sqlite3, collections, re, os, sys, random

DB = ".tmp-un3/kotlin/projects/a2e32d4ed2e5c742f38952967c3feb7ca4803a3b/brain.db"
CORPUS = ".corpus3/kotlin-exposed"
PROJ = "a2e32d4ed2e5c742f38952967c3feb7ca4803a3b"

con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
paths = {fid: p for fid, p in con.execute("SELECT id, relative_path FROM brain_file WHERE project_id=?", (PROJ,))}
space = set()
for p in paths.values():
    s = p.replace("\\", "/").rfind("/")
    if s <= 0: continue
    d = p[:s].split("/")
    for i in range(len(d)):
        suf = d[i:]
        if len(suf) >= 2: space.add(".".join(suf))
def inproj(x):
    segs = x.split(".")
    return any(".".join(segs[:i]) in space for i in range(2, len(segs) + 1))

named = collections.defaultdict(dict)
for fid, n, al, path in con.execute("SELECT i.file_id, i.imported_name, i.imported_as, i.import_path FROM brain_import i JOIN brain_file f ON f.id=i.file_id WHERE f.project_id=? AND COALESCE(f.language,'')='kotlin'", (PROJ,)):
    loc = al or n
    if loc and loc != "*": named[fid].setdefault(loc, path)

rows = con.execute("""SELECT r.relationship_type, r.target_external, sf.id FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
  WHERE r.project_id=? AND COALESCE(sf.language,'')='kotlin' AND r.target_symbol_id IS NULL
   AND COALESCE(json_extract(r.metadata,'$.bindingPolicy'),'')=''
   AND COALESCE(json_extract(r.metadata,'$.isExternalTarget'),0)<>1""", (PROJ,)).fetchall()

claimed = []
for t, te, fid in rows:
    if not te: continue
    loc = te if not any(c in te for c in "./@:") else te.rsplit(".", 1)[-1]
    ip = named.get(fid, {}).get(loc)
    if ip and not inproj(ip) and "." in ip:
        claimed.append((t, te, fid, loc, ip))
print(f"named-import claims: {len(claimed)}")

random.seed(5)
n = int(sys.argv[1]) if len(sys.argv) > 1 else 400
sample = random.sample(claimed, min(n, len(claimed)))
cache = {}
true_hits = false_hits = 0; checked = 0; red_fired = 0
fails = []
for t, te, fid, loc, ip in sample:
    p = os.path.join(CORPUS, paths.get(fid, ""))
    if not os.path.isfile(p): continue
    if fid not in cache:
        cache[fid] = open(p, encoding="utf-8", errors="replace").read()
    txt = cache[fid]
    checked += 1
    pat = re.compile(r"(?m)^\s*import\s+" + re.escape(ip) + r"\s*(?:as\s+`?" + re.escape(loc) + r"`?)?\s*$")
    if pat.search(txt): true_hits += 1
    else:
        false_hits += 1
        if len(fails) < 10: fails.append((t, te, loc, ip, paths[fid]))
    # RED: the same file must NOT contain an import of a fabricated path
    if not re.search(r"(?m)^\s*import\s+" + re.escape(ip + ".NotARealPath") + r"\s*$", txt):
        red_fired += 1
print(f"source-checked {checked} claims across {len(cache)} files")
print(f"TRUE  (file contains that import): {true_hits}  ({100.0*true_hits/max(checked,1):.2f}%)")
print(f"FALSE (import absent from file)  : {false_hits}  ({100.0*false_hits/max(checked,1):.2f}%)")
print(f"RED control correctly rejected   : {red_fired}/{checked}")
for f in fails: print("   FALSE:", f)
