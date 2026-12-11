import sqlite3,glob,hashlib
db=glob.glob(".cmp/ab/whead/projects/*/brain.db")[0]
c=sqlite3.connect(f"file:{db}?mode=ro",uri=True)
STRUCT="('json','yaml','markdown','sql','graphql','xml','csv','ini','toml')"
DATA="('property','constant','variable','enum_member','field')"
V1=f"""SELECT s.id, s.name, s.symbol_type, f.language, CASE
  WHEN f.language IN {STRUCT} THEN s.name
  WHEN s.symbol_type IN {DATA} THEN trim(s.name||' '||COALESCE(s.docstring,''))
  ELSE trim(s.name||' '||COALESCE(s.docstring,'')||' '||substr(COALESCE(s.source_text,''),1,300))
END t FROM brain_symbol s LEFT JOIN brain_file f ON f.id=s.file_id"""
rows=c.execute(V1).fetchall()
print(f"=== SAFETY AUDIT of V1 (100% coverage policy) ===\n")
empty=[r for r in rows if not r[4] or not r[4].strip()]
print(f"  total symbols        : {len(rows):,}")
print(f"  EMPTY embedding text : {len(empty):,}  {'<-- must be 0' if empty else 'OK'}")
# does every symbol's own NAME appear in its text?
noname=[r for r in rows if r[1] and r[1].strip() and r[1].strip() not in r[4]]
print(f"  text MISSING own name: {len(noname):,}  {'OK' if not noname else '<-- PROBLEM'}")
if noname[:3]:
    for r in noname[:3]: print(f"     {r[1]!r} -> {r[4][:80]!r}")
# uniqueness of identity: can two DIFFERENT symbols collide?
seen={}
for sid,name,st,lang,t in rows:
    seen.setdefault(t,[]).append((name,st,lang))
coll=[(t,v) for t,v in seen.items() if len(v)>1]
print(f"  distinct texts       : {len(seen):,}")
print(f"  texts shared by >1 sym: {len(coll):,}")
