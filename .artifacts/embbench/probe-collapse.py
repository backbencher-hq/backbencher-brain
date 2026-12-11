import sqlite3,glob,re
db=glob.glob(".cmp/ab/whead/projects/*/brain.db")[0]
c=sqlite3.connect(f"file:{db}?mode=ro",uri=True)
c.execute("PRAGMA query_only=1")
STRUCT={'json','yaml','markdown','sql','graphql','xml','csv','ini','toml'}
DATA={'property','constant','variable','enum_member','field'}
qs=",".join("'%s'"%s for s in sorted(STRUCT))
qd=",".join("'%s'"%s for s in sorted(DATA))
rows=c.execute(f"""SELECT s.id,s.name,s.symbol_type,lower(coalesce(f.language,'')),s.docstring,s.source_text
  FROM brain_symbol s LEFT JOIN brain_file f ON f.id=s.file_id""").fetchall()
print("symbols",len(rows))
def collapse(t): return re.sub(r'\s+',' ',t).strip()
def build(name,kind,lang,doc,src,n=300, collapse_ws=True, struct_set=STRUCT, data_set=DATA):
    kind=(kind or '').lower(); lang=(lang or '').lower()
    name=name or ''
    if lang in struct_set:
        t=name
    elif kind in data_set:
        t=name+' '+(doc or '')
    else:
        t=name+' '+(doc or '')+' '+(src or '')[:n]
    if collapse_ws: t=collapse(t)
    t=t.strip()
    if not t.strip(): t=collapse(name) or name or 'symbol'
    return t
insufficient=[]
for r in rows[:200000]:
    t=build(*r[1:])
    if not t.strip(): insufficient.append(r)
print("variant-300 empty:",len(insufficient))
# name containment after collapse
bad=[]
for r in rows:
    sid,name,kind,lang,doc,src=r
    t=build(name,kind,lang,doc,src)
    probe=collapse(name) if collapse(name) else name
    if probe and probe not in t: bad.append((name,t[:60]))
print("variant-300 name-missing:",len(bad), bad[:5])
