import sqlite3,glob,re,sys
db=glob.glob(".cmp/ab/whead/projects/*/brain.db")[0]
c=sqlite3.connect(f"file:{db}?mode=ro",uri=True); c.execute("PRAGMA query_only=1")
STRUCT={'json','yaml','markdown','sql','graphql','xml','csv','ini','toml'}
DATA={'property','constant','variable','enum_member','field'}
rows=c.execute("""SELECT s.name,s.symbol_type,lower(coalesce(f.language,'')),s.docstring,s.source_text
  FROM brain_symbol s LEFT JOIN brain_file f ON f.id=s.file_id""").fetchall()
print("symbols",len(rows))
def collapse(t): return re.sub(r'\s+',' ',t).strip()
def build(name,kind,lang,doc,src,n):
    kind=(kind or '').lower(); lang=(lang or '').lower(); name=name or ''
    if lang in STRUCT: t=name
    elif kind in DATA: t=name+' '+(doc or '')
    else: t=name+' '+(doc or '')+' '+(src or '')[:n]
    t=collapse(t)
    return t or collapse(name) or name or 'symbol'
RATIO=0.255
for n in (200,300,4000):
    texts=[build(*r,n) for r in rows]
    distinct=len(set(texts))
    chars=sum(len(t) for t in texts)
    tok=chars*RATIO
    print(f"n={n:5d}  distinct={distinct:>8,}  chars={chars:>12,}  tokens~{tok/1e6:6.2f}M")
# legacy for reference
legacy=[ (r[4] or ' '.join(x for x in [r[0]] if x)).strip()[:4000] for r in rows]
lc=sum(len(t) for t in legacy)
print(f"legacy(4000 source)  distinct={len(set(legacy)):>8,}  chars={lc:,}  tokens~{lc*RATIO/1e6:6.2f}M")
