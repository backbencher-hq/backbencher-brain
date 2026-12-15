#!/usr/bin/env python3
"""THE (a)/(b)/(c) SPLIT OF R1, on the SAME population my disposition counted as R1 = 9,553.

The disposition's R1 predicate (classify-full.py), in this order:
  1. drop rows with no target spelling
  2. drop rows whose leaf is bound by a NAMED import in the source file (that is the D1/D2 lane)
  3. of the rest, R1 = rows whose kotlinCallExpression is dotted and ends in the target leaf
Then classify each R1 receiver as LOCAL / FIELD / CALL-RESULT, with FIELD meaning the name is a
property of the source symbol's OWN owner chain, and report whether return_type is usable.
"""
import sqlite3, collections, re

DB = ".tmp-un3/kotlin/projects/a2e32d4ed2e5c742f38952967c3feb7ca4803a3b/brain.db"
con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)

named = collections.defaultdict(set)
for fid, iname, as_ in con.execute("""SELECT i.file_id,i.imported_name,i.imported_as FROM brain_import i
    JOIN brain_file f ON f.id=i.file_id WHERE f.language='kotlin'"""):
    named[fid].add(as_ or iname)

cls = {}
sup = collections.defaultdict(set)
for sid, nm, kind, owner in con.execute("""SELECT s.id,s.name,s.symbol_type,s.owner_symbol_id
    FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE f.language='kotlin'"""):
    cls[sid] = (nm, kind, owner)
for s, t in con.execute("""SELECT r.source_symbol_id, ts.name FROM brain_relationship r
    JOIN brain_symbol ts ON ts.id=r.target_symbol_id WHERE r.relationship_type IN ('extends','implements')"""):
    sup[s].add(t)

# property name -> return_type, indexed by its OWNER SYMBOL ID
prop_of_owner = collections.defaultdict(dict)
for nm, own, rt in con.execute("""SELECT s.name, s.owner_symbol_id, s.return_type FROM brain_symbol s
    JOIN brain_file f ON f.id=s.file_id
   WHERE f.language='kotlin' AND s.symbol_type='property' AND s.owner_symbol_id IS NOT NULL"""):
    prop_of_owner[own][nm] = rt
ret_of_callee = collections.defaultdict(set)
for nm, rt in con.execute("""SELECT s.name, s.return_type FROM brain_symbol s
    JOIN brain_file f ON f.id=s.file_id
   WHERE f.language='kotlin' AND s.symbol_type IN ('method','function') AND s.return_type IS NOT NULL"""):
    ret_of_callee[nm].add(rt)

rows = con.execute("""SELECT r.target_external, ss.id, ss.owner_symbol_id, ss.file_id,
        json_extract(r.metadata,'$.kotlinCallExpression')
    FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    JOIN brain_file sf ON sf.id = ss.file_id
   WHERE sf.language='kotlin'
     AND json_extract(r.metadata,'$.bindingPolicy')='refused-non-code-target-language'""").fetchall()

c = collections.Counter(); ex = collections.defaultdict(list)
for tgt, ssid, sowner, sfid, expr in rows:
    if not tgt: continue
    leaf = tgt.rsplit(".",1)[-1]
    if leaf in named.get(sfid, set()): continue           # D1/D2 lane
    e = str(expr or "")
    if not e or "." not in e or e.rsplit(".",1)[-1] != leaf: continue
    c["R1 TOTAL"] += 1
    recv = e.rsplit(".",1)[0]
    root = re.split(r"[.\[(]", recv)[0].strip()

    if "(" in recv:
        c["(c) CALL-RESULT"] += 1
        base = re.split(r"[.(]", recv)[0].strip()
        c["  return_type KNOWN" if base in ret_of_callee else "  return_type unknown"] += 1
        ex["c"].append((recv, leaf)); continue

    # owner chain of the source symbol (its own class + ancestors)
    fam, o = [], sowner
    while o and o in cls:
        fam.append(o); o = cls[o][2]
    hit = None; hitname = None
    for ow in fam:
        d = prop_of_owner.get(ow) or {}
        if root in d: hit, hitname = d[root], cls[ow][0]; break
    if hit is not None:
        c["(b) FIELD"] += 1
        c["  return_type KNOWN" if hit else "  return_type absent"] += 1
        ex["b"].append((recv, leaf, hitname, hit)); continue

    c["(a) LOCAL / parameter"] += 1
    ex["a"].append((recv, leaf))

tot = c["R1 TOTAL"]
print(f"R1 TOTAL (disposition predicate): {tot}\n")
for k,v in c.most_common():
    if k == "R1 TOTAL": continue
    print(f"  {v:6d} ({100.0*v/tot:5.1f}%)  {k}")
print("\n(b) FIELD rows with a usable type:")
for x in ex["b"][:8]: print("   ", x)
print("\n(c) CALL-RESULT examples:")
for x in ex["c"][:6]: print("   ", x)
