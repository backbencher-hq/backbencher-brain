#!/usr/bin/env python3
"""DECISIVE TEST on FIELD rows, indexed (no O(n^2) scan).

A field row binds only if the receiver's TYPE declares the called member EXACTLY ONCE. Report:
  - type known and project-declared  -> is the member unambiguous?
  - type known but stdlib/JDK        -> uncheckable from this store
"""
import sqlite3, collections, re
DB=".tmp-un3/kotlin/projects/a2e32d4ed2e5c742f38952967c3feb7ca4803a3b/brain.db"
con=sqlite3.connect(f"file:{DB}?mode=ro", uri=True)

sym={}
for sid,nm,kind,own,rt in con.execute("""SELECT s.id,s.name,s.symbol_type,s.owner_symbol_id,s.return_type
   FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE f.language='kotlin'"""):
    sym[sid]=(nm,kind,own,rt)

# (owner_id, name, kind='property') -> return_type   -- O(1) lookup
prop_at=collections.defaultdict(dict)
members=collections.defaultdict(collections.Counter)
for sid,(nm,kind,own,rt) in sym.items():
    if own is None: continue
    if kind=="property": prop_at[own][nm]=rt
    members[sym[own][0] if own in sym else None][nm]+=1
members.pop(None, None)
project_types=set(members)

named=collections.defaultdict(set)
for fid,iname,as_ in con.execute("""SELECT i.file_id,i.imported_name,i.imported_as FROM brain_import i
   JOIN brain_file f ON f.id=i.file_id WHERE f.language='kotlin'"""):
    named[fid].add(as_ or iname)

rows=con.execute("""SELECT r.target_external, ss.id, ss.owner_symbol_id, ss.file_id,
       json_extract(r.metadata,'$.kotlinCallExpression')
 FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id
 JOIN brain_file sf ON sf.id=ss.file_id
 WHERE sf.language='kotlin' AND json_extract(r.metadata,'$.bindingPolicy')='refused-non-code-target-language'""").fetchall()

c=collections.Counter(); ex=[]
for tgt,ssid,sowner,sfid,expr in rows:
    if not tgt: continue
    leaf=tgt.rsplit(".",1)[-1]
    if leaf in named.get(sfid,set()): continue
    e=str(expr or "")
    if not e or "." not in e or e.rsplit(".",1)[-1]!=leaf: continue
    recv=e.rsplit(".",1)[0]
    if "(" in recv: continue
    root=re.split(r"[.\[(]", recv)[0].strip()
    fam=[]; o=sowner
    while o and o in sym:
        fam.append(o); o=sym[o][2]
    hit=None
    for ow in fam:
        d=prop_at.get(ow)
        if d and root in d: hit=d[root]; break
    if hit is None: continue
    c["FIELD rows with a type"]+=1
    base=re.split(r"[<>?,]", hit)[0].strip()
    if base not in project_types:
        c["  type NOT project-declared (stdlib/JDK) - uncheckable"]+=1; continue
    n=members[base].get(leaf,0)
    if n==1: c["  DECIDABLE: type declares the member exactly once"]+=1; ex.append((root,hit,leaf))
    elif n>1: c["  type declares it more than once"]+=1
    else: c["  type does not declare it (inherited/extension)"]+=1
print("THE DECISIVE TEST on FIELD rows:")
for k,v in c.most_common(): print(f"  {v:5d}  {k}")
if ex: print("\ndecidable:", ex[:8])
