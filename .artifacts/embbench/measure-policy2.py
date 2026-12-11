import sqlite3,glob,re
db=glob.glob(".cmp/ab/whead/projects/*/brain.db")[0]
c=sqlite3.connect(f"file:{db}?mode=ro",uri=True); c.execute("PRAGMA query_only=1")
STRUCT={'json','yaml','markdown','sql','graphql','xml','csv','ini','toml'}
DATA={'property','constant','variable','enum_member','field'}
rows=c.execute("""SELECT s.name,s.qualified_name,s.symbol_type,lower(coalesce(f.language,'')),s.docstring,s.source_text
  FROM brain_symbol s LEFT JOIN brain_file f ON f.id=s.file_id""").fetchall()
def collapse(t): return re.sub(r'\s+',' ',t).strip()
def legacy(name,qn,kind,lang,doc,src):
    t = src or ' '.join(x for x in [name,qn,doc] if x)
    return t[:4000]
def build(name,qn,kind,lang,doc,src,n=300):
    kind=(kind or '').lower(); lang=(lang or '').lower(); name=name or ''
    if lang in STRUCT: t=name
    elif kind in DATA: t=name+' '+(doc or '')
    else: t=name+' '+(doc or '')+' '+(src or '')[:n]
    return collapse(t) or collapse(name) or name or 'symbol'
L=[legacy(r[0],r[1],r[2],r[3],r[4],r[5]) for r in rows]
N=[build(*r) for r in rows]
for label,texts in (("legacy",L),("policy300",N)):
    chars=sum(len(t) for t in texts)
    d=set(texts); dchars=sum(len(t) for t in d)
    print(f"{label:10} rows={len(texts):,} distinct={len(d):,} chars_all={chars:,} chars_distinct={dchars:,}")
    for ratio in (0.149,0.255,0.25,0.199):
        print(f"   ratio {ratio}: tokens_all={chars*ratio/1e6:6.2f}M  tokens_distinct={dchars*ratio/1e6:6.2f}M")
