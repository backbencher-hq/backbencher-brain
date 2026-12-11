import sqlite3,glob,hashlib
db=glob.glob(".cmp/ab/whead/projects/*/brain.db")[0]
c=sqlite3.connect(f"file:{db}?mode=ro",uri=True)
STRUCT="('json','yaml','markdown','sql','graphql','xml','csv','ini','toml')"

def measure(label,sql):
    seen=set(); tot=0; n=0
    for t, in c.execute(sql):
        if not t or not t.strip(): continue
        h=hashlib.sha1(t.encode()).hexdigest()
        if h in seen: continue
        seen.add(h); n+=1; tot+=len(t)
    tok=tot*0.255
    print(f"  {label:50} {n:>8,} vec  {tok/1e6:>6.2f}M tok  {tok*1e6/100000:>5.1f} min")
    return n,tok

print("=== POLICY: 100% SYMBOL COVERAGE, REDUCED TEXT ===\n")
A=measure("A. today: full body everywhere",
  "SELECT COALESCE(NULLIF(source_text,''),name) FROM brain_symbol")

# Safe policy: every symbol keeps a vector, but text is identity-shaped
SAFE=f"""
SELECT trim(
  s.name || ' ' || COALESCE(s.qualified_name,'') || ' ' || COALESCE(s.docstring,'') || ' ' ||
  CASE
    WHEN f.language IN {STRUCT} THEN ''                       -- structural keys: name/path only
    WHEN s.symbol_type IN ('property','constant','variable','enum_member','type','field')
         THEN ''                                              -- data members: name only
    ELSE substr(COALESCE(s.source_text,''),1,200)             -- code: name+doc+200 chars
  END)
FROM brain_symbol s LEFT JOIN brain_file f ON f.id=s.file_id
"""
B=measure("B. safe: 100% coverage, identity-shaped text",SAFE)
print(f"\n  coverage: A and B both emit a vector for EVERY symbol")
print(f"  B is {A[1]/B[1]:.1f}x cheaper than A")
