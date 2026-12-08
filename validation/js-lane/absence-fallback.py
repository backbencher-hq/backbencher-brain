"""UNIT 2 — THE ABSENCE FALLBACK. When the true target file is MISSING from the store, the resolver
falls back to a project-wide name match and attaches the import to whatever else carries the name.
React proved that raises the wrong-binding rate with no rule being wrong.

THE QUESTION: is that fallback correct for a store where the target IS present? If a file is indexed
but the symbol genuinely is not declared there, binding to a same-named symbol elsewhere is a WRONG
BINDING, not a fallback.

How the shape is detected without guessing. For a cross-file row whose target file is IN the store:
  - the row's source file must be able to REACH the target file (an import path exists), and
  - the target's name must NOT be declared in the target file's own declared symbol set is
    impossible by construction (the target IS a symbol row). So the real test is different:
  RECEIVER = a file that is the target of many bindings of the SAME NAME from MANY unrelated
  source files, where those sources do not import it. That is the fingerprint of a name-collision
  receiver — the "flow-typed/environments/serviceworkers.js was the receiver for 41 rows" shape.

Output is a bounded, receipted list: for each (name, receiver file), how many sources bound to it and
how many of those sources can actually reach it.
"""
import sqlite3, sys, os, collections

DB, LABEL, ROOT = sys.argv[1], sys.argv[2], sys.argv[3]
c = sqlite3.connect(f"file:{DB}?mode=ro", uri=True); c.row_factory = sqlite3.Row

files = {r["relative_path"]: r["id"] for r in c.execute("SELECT id, relative_path FROM brain_file")}
fid = {v: k for k, v in files.items()}
sym = {r["id"]: (r["name"], r["file_id"]) for r in c.execute("SELECT id, name, file_id FROM brain_symbol")}

ROW_A = __import__("re").compile(r"^[0-9a-f]+:rel:file:(.+?):[^:]*:[a-z_]+:\d+$")
known = list(files)
def src_of(rid):
    m = ROW_A.match(rid or "")
    if m: return m.group(1)
    if not rid: return None
    best = None
    for p in known:
        if rid.endswith(p) or (":" + p) in rid:
            if best is None or len(p) > len(best): best = p
    return best

# direct import reach, by path arithmetic (plus the resolver's own recorded fact)
def resolve(own, spec):
    p = os.path.normpath(os.path.join(os.path.dirname(own), spec)).replace("\\", "/")
    for cand in (p, p+".js", p+".mjs", p+".cjs", p+"/index.js", p+".jsx", p+".ts"):
        if cand in files: return cand
    return None

imports_of = collections.defaultdict(list)
for r in c.execute("SELECT file_id f, import_path p, is_external e FROM brain_import"):
    if int(r["e"] or 0) == 1: continue
    fp = fid.get(r["f"])
    if fp: imports_of[fp].append(r["p"] or "")
resolved_targets = collections.defaultdict(set)
for r in c.execute("SELECT f.relative_path p, i.resolved_symbol_id rs FROM brain_import i "
                   "JOIN brain_file f ON f.id=i.file_id WHERE i.resolved_symbol_id IS NOT NULL"):
    s = sym.get(r["rs"])
    if s:
        tp = fid.get(s[1])
        if tp: resolved_targets[r["p"]].add(tp)

def reaches(own, tgt):
    if own == tgt: return True
    if tgt in resolved_targets.get(own, ()): return True
    for spec in imports_of.get(own, ()):
        if not (spec.startswith(".") or spec.startswith("/")): continue
        if resolve(own, spec) == tgt: return True
    return False

# group cross-file bindings by (name, receiver file)
grp = collections.defaultdict(list)
for r in c.execute("""SELECT r.id, r.target_symbol_id tid FROM brain_relationship r
                      WHERE r.target_symbol_id IS NOT NULL AND r.is_cross_file = 1"""):
    s = sym.get(r["tid"])
    if not s: continue
    tgt_file = fid.get(s[1])
    src = src_of(r["id"])
    if not src or not tgt_file: continue
    grp[(s[0], tgt_file)].append(src)

rows = []
for (name, tgt_file), srcs in grp.items():
    unreachable = [s for s in srcs if not reaches(s, tgt_file)]
    if len(unreachable) >= 2:                      # a RECEIVER pattern, not one stray row
        rows.append((len(unreachable), len(srcs), name, tgt_file, unreachable[:2]))

rows.sort(reverse=True)
total_rows = sum(r[0] for r in rows)
print(f"[receipt] {LABEL}: (name, receiver) pairs with >=2 unreachable sources: {len(rows)}")
print(f"[receipt]   rows involved: {total_rows}")
print("\ntop receivers (count = sources that cannot reach the receiver by any import path):")
for n, tot, name, tf, ex in rows[:10]:
    print(f"  {n:4d} of {tot:4d}  {name!r:22} -> {tf}")
    for s in ex: print(f"                  e.g. {s}")
if not rows:
    print("  (none — no absence-fallback shape in this corpus)")
