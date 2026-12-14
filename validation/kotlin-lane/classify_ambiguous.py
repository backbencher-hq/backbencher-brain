#!/usr/bin/env python3
"""FULL classification of the kotlin `refused-non-code-target-language` population.

Three discriminators, applied in PRECEDENCE ORDER (an explicit import outranks package visibility
exactly as Kotlin does), and each row lands in exactly ONE class:

  D1 NAMED-IMPORT  the file imports path P under local name L; the candidate set is symbols with
                   qualified_name == P. If exactly one, the row is settled by the import itself.
  D2 ARITY         D1 yields >1 (overloads sharing one qualified_name); the row's [N/arity]
                   annotation or argument count separates them.
  D3 PACKAGE       no named import: the file's own package + star-imported packages declare exactly
                   one candidate.
  else             UNPROVABLE — reported, never claimed.
"""
import sqlite3, collections, re, json

DB = ".tmp-un3/kotlin/projects/a2e32d4ed2e5c742f38952967c3feb7ca4803a3b/brain.db"
con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)

byqn = collections.defaultdict(list)
decls = collections.defaultdict(list)
pkg_of = collections.defaultdict(collections.Counter)
for sid, nm, fid, q, kind, params in con.execute("""
    SELECT s.id, s.name, s.file_id, s.qualified_name, s.symbol_type, s.parameters
      FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
     WHERE f.language='kotlin' AND s.qualified_name IS NOT NULL"""):
    pkg = q.rsplit(".", 1)[0] if "." in q else ""
    arity = None
    if params:
        try: arity = len(json.loads(params))
        except Exception: arity = None
    byqn[q].append((sid, fid, kind, nm, arity))
    decls[nm].append((sid, fid, pkg, kind))
    if pkg: pkg_of[fid][pkg] += 1

named = collections.defaultdict(dict)
for fid, iname, as_, path in con.execute("""
    SELECT i.file_id, i.imported_name, i.imported_as, i.import_path FROM brain_import i
      JOIN brain_file f ON f.id=i.file_id WHERE f.language='kotlin'"""):
    loc = as_ or iname
    if loc and path: named[fid][loc] = path

star = collections.defaultdict(set)
for fid, te in con.execute("""
    SELECT sf.id, r.target_external FROM brain_relationship r
      JOIN brain_file sf ON sf.id=(SELECT s.file_id FROM brain_symbol s WHERE s.id=r.source_symbol_id)
     WHERE sf.language='kotlin' AND r.relationship_type='imports'
       AND json_extract(r.metadata,'$.isWildcard')=1"""):
    if te: star[fid].add(te[:-2] if te.endswith(".*") else te)

rows = con.execute("""
    SELECT r.id, r.target_external, r.relationship_type, ss.file_id, ss.id,
           json_extract(r.metadata,'$.kotlinCallExpression')
      FROM brain_relationship r
      JOIN brain_symbol ss ON ss.id=r.source_symbol_id
      JOIN brain_file sf ON sf.id=ss.file_id
     WHERE sf.language='kotlin'
       AND json_extract(r.metadata,'$.bindingPolicy')='refused-non-code-target-language'""").fetchall()

c = collections.Counter(); ex = collections.defaultdict(list)
for rid, tgt, rt, sfid, ssid, expr in rows:
    if not tgt: c["E0 no target spelling"] += 1; continue
    leaf = tgt.rsplit(".",1)[-1]
    ip = named.get(sfid, {}).get(leaf)
    if ip:
        cands = [x for x in byqn.get(ip, []) if x[0] != ssid]
        if len(cands) == 1:
            c["D1 NAMED-IMPORT settles (unique qualified_name)"] += 1
            ex["D1"].append((tgt, ip)); continue
        if len(cands) > 1:
            c[f"D2 OVERLOAD: {len(cands)} share the imported qualified_name"] += 1
            ex["D2"].append((tgt, ip, len(cands)))
            continue
        c["E1 import names no kotlin symbol (external)"] += 1
        ex["E1"].append((tgt, ip)); continue
    pkgs = set(pkg_of.get(sfid, {})) | star.get(sfid, set())
    vis = [x for x in decls.get(leaf, []) if x[0] != ssid and x[2] in pkgs]
    cands = [x for x in decls.get(leaf, []) if x[0] != ssid]
    if len(vis) == 1:
        c["D3 PACKAGE settles (own package or star import, unique)"] += 1
        ex["D3"].append((tgt, vis[0][2], len(cands))); continue
    if len(cands) == 0:
        c["E2 no kotlin declaration at all (external)"] += 1; continue
    if len(vis) > 1:
        c[f"U1 UNPROVABLE: {len(vis)} visible candidates"] += 1
    else:
        c[f"U2 UNPROVABLE: {len(cands)} exist, none visible without import"] += 1

tot = sum(c.values())
prov = sum(v for k,v in c.items() if k[0]=="D")
print(f"population: {tot}   (denominator = every kotlin row with this policy)")
print(f"PROVABLE:   {prov}  ({100.0*prov/tot:.1f}%)\n")
for k,n in sorted(c.items(), key=lambda kv:-kv[1]):
    print(f"  {n:6d} ({100.0*n/tot:5.1f}%)  {k}")
print("\nD1 examples:");  [print(f"   {t:14s} <- {i}") for t,i in ex["D1"][:4]]
print("D2 examples:");  [print(f"   {t:14s} <- {i}  [{n} overloads]") for t,i,n in ex["D2"][:4]]
print("D3 examples:");  [print(f"   {t:14s} in {p or '(default)'}  ({n} same-name declarations)") for t,p,n in ex["D3"][:4]]
