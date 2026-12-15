#!/usr/bin/env python3
"""AUDIT 3: would SOURCE-READ ARITY resolve the 1,663 overload rows?

NOTE the denominator carefully: the 1,663 was measured on the PRE-rebind copy. After the rebind was
applied to the live store, the overload set is re-measured here from the store itself, so the number
reported is current and not the earlier projection.

For each overload row: read the source line, extract the call's ARGUMENT COUNT from the expression,
then check whether exactly ONE of the overloads sharing that qualified_name has a matching arity.
"""
import sqlite3, collections, json, os, re

DB = ".tmp-un3/kotlin/projects/a2e32d4ed2e5c742f38952967c3feb7ca4803a3b/brain.db"
CORPUS = ".corpus3/kotlin-exposed"
con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)

# overloads by qualified_name -> list of (arity, symbol_id)
byqn = collections.defaultdict(list)
for sid, q, params in con.execute("""SELECT s.id, s.qualified_name, s.parameters
   FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
  WHERE f.language='kotlin' AND s.qualified_name IS NOT NULL"""):
    ar = None
    if params:
        try: ar = len(json.loads(params))
        except Exception: ar = None
    byqn[q].append((ar, sid))

named = collections.defaultdict(dict)
for fid, iname, as_, path in con.execute("""SELECT i.file_id,i.imported_name,i.imported_as,i.import_path
  FROM brain_import i JOIN brain_file f ON f.id=i.file_id WHERE f.language='kotlin'"""):
    loc = as_ or iname
    if loc and path: named[fid][loc] = path

rows = con.execute("""SELECT r.target_external, ss.file_id, r.line_number, sf.relative_path
 FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id
 JOIN brain_file sf ON sf.id=ss.file_id
 WHERE sf.language='kotlin'
   AND json_extract(r.metadata,'$.bindingPolicy')='refused-non-code-target-language'""").fetchall()

def arg_count(src_line, leaf):
    """Count top-level arguments in the first `leaf(...)` call on the line. Returns None if the
    call is not parenthesised (Kotlin trailing-lambda form) or the line cannot be parsed."""
    i = src_line.find(leaf + "(")
    if i < 0: return None
    j = i + len(leaf)
    depth = 0; args = 0; cur = []
    for ch in src_line[j:]:
        if ch in "([{": depth += 1
        elif ch in ")]}":
            depth -= 1
            if depth == 0:
                body = "".join(cur).strip()
                return 0 if body == "" else args + 1
            cur.append(ch)
        elif ch == "," and depth == 1:
            args += 1
        else:
            if depth >= 1: cur.append(ch)
    return None

cache = {}
def line_of(rel, ln):
    if rel not in cache:
        try: cache[rel] = open(os.path.join(CORPUS, rel), encoding="utf-8", errors="replace").read().splitlines()
        except Exception: cache[rel] = None
    ls = cache[rel]
    if not ls or not ln or ln > len(ls): return None
    return ls[ln-1]

c = collections.Counter(); ex = []
for tgt, sfid, ln, rel in rows:
    if not tgt: continue
    leaf = tgt.rsplit(".", 1)[-1]
    ip = named.get(sfid, {}).get(leaf)
    if not ip: continue
    cands = byqn.get(ip, [])
    if len(cands) < 2: continue
    c["overload rows (current store)"] += 1
    src = line_of(rel, ln)
    if src is None: c["no source line"] += 1; continue
    n = arg_count(src, leaf)
    if n is None: c["call not parenthesised (trailing lambda) or unparsed"] += 1; continue
    matching = [sid for ar, sid in cands if ar == n]
    if len(matching) == 1: c["DECIDABLE by source arity"] += 1; ex.append((leaf, n, len(cands)))
    elif len(matching) > 1: c[f"{len(matching)} overloads share arity {n}"] += 1
    else: c[f"no overload has arity {n}"] += 1

tot = c["overload rows (current store)"]
print(f"overload rows, measured on the CURRENT store: {tot}")
for k, v in c.most_common():
    if k.startswith("overload"): continue
    print(f"  {v:6d} ({100.0*v/max(tot,1):5.1f}%)  {k}")
d = c["DECIDABLE by source arity"]
print(f"\nDECIDABLE: {d} of {tot} ({100.0*d/max(tot,1):.1f}%)")
print("examples (leaf, arity, candidate count):", ex[:8])
