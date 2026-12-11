import sqlite3,glob,re
db=glob.glob(".cmp/ab/whead/projects/*/brain.db")[0]
c=sqlite3.connect(f"file:{db}?mode=ro",uri=True); c.execute("PRAGMA query_only=1")
STRUCT={'json','yaml','markdown','sql','graphql','xml','csv','ini','toml'}
DATA={'property','constant','variable','enum_member','field'}
rows=c.execute("""SELECT s.id,s.name,s.qualified_name,s.symbol_type,lower(coalesce(f.language,'')),s.docstring,s.source_text,lower(coalesce(f.language,''))
  FROM brain_symbol s LEFT JOIN brain_file f ON f.id=s.file_id""").fetchall()
def sq_trim(x): return x.strip(' ') if x is not None else ''
def v1(r):
    _,name,qn,kind,lang,doc,src,_=r
    if lang in STRUCT: t=name
    elif kind in DATA: t=(name or '')+' '+(doc or '')
    else: t=(name or '')+' '+(doc or '')+' '+(src or '')[:300]
    return sq_trim(t)
for r in rows:
    t=v1(r)
    if r[1] and r[1] not in t:
        print("MISS:",repr(r[1]),"| kind",r[3],"| lang",r[4])
        print("  text:",repr(t[:120]))
        print("  doc :",repr((r[5] or '')[:120]))
