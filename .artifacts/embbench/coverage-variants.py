import sqlite3,glob,hashlib
db=glob.glob(".cmp/ab/whead/projects/*/brain.db")[0]
c=sqlite3.connect(f"file:{db}?mode=ro",uri=True)
STRUCT="('json','yaml','markdown','sql','graphql','xml','csv','ini','toml')"
DATA="('property','constant','variable','enum_member','field')"

def m(label,sql):
    seen=set(); tot=0; rows=0
    for (t,) in c.execute(sql):
        rows+=1
        if not t or not t.strip(): continue
        h=hashlib.sha1(t.encode()).hexdigest()
        if h in seen: continue
        seen.add(h); tot+=len(t)
    tok=tot*0.255
    print(f"  {label:46} rows={rows:>7,} uniq={len(seen):>7,} {tok/1e6:>6.2f}M tok {tok*1e6/100000:>5.1f}min")
    return len(seen),tok

print("=== VARIANTS — all keep a vector for EVERY symbol ===\n")
A=m("A. today (full body)", "SELECT COALESCE(NULLIF(source_text,''),name) FROM brain_symbol")

# V1: structural -> name only; data members -> name+doc; code -> name+doc+300
V1=f"""SELECT CASE
  WHEN f.language IN {STRUCT} THEN s.name
  WHEN s.symbol_type IN {DATA} THEN trim(s.name||' '||COALESCE(s.docstring,''))
  ELSE trim(s.name||' '||COALESCE(s.docstring,'')||' '||substr(COALESCE(s.source_text,''),1,300))
END FROM brain_symbol s LEFT JOIN brain_file f ON f.id=s.file_id"""
V2=m("V1: struct=name, data=name+doc, code=+300ch",V1)

# V2: no structural distinction, just identity text everywhere
V2s=f"""SELECT trim(s.name||' '||COALESCE(s.docstring,'')||' '||substr(COALESCE(s.source_text,''),1,300))
FROM brain_symbol s"""
V2b=m("V2: identity text everywhere (+300ch)",V2s)

# V3: name + doc only, NO body at all
V3s="SELECT trim(s.name||' '||COALESCE(s.docstring,'')) FROM brain_symbol s"
V3=m("V3: name+doc only (no body)",V3s)

print(f"\n=== savings vs today ===")
for lbl,v in [("V1",V2),("V2",V2b),("V3",V3)]:
    print(f"  {lbl}: {A[1]/v[1]:.1f}x cheaper, {v[1]*1e6/100000:.0f} min floor")
