import sqlite3,glob,hashlib
db=glob.glob(".cmp/ab/whead/projects/*/brain.db")[0]
c=sqlite3.connect(f"file:{db}?mode=ro",uri=True)
STRUCT="('json','yaml','markdown','sql','graphql','xml','csv')"
def measure(sql,label):
    rows=c.execute(sql).fetchall()
    seen={}; tot=0
    for (t,) in rows:
        if not t: continue
        h=hashlib.sha1(t.encode()).hexdigest()
        if h in seen: continue
        seen[h]=1; tot+=len(t)
    tok=tot*0.255
    print(f"  {label:46} {len(rows):>8,} sym  {len(seen):>7,} uniq  {tok/1e6:>6.2f}M tok  {tok/1e6*60:>6.2f}h floor")
    return tok

BASE="SELECT COALESCE(NULLIF(s.source_text,''),s.name) FROM brain_symbol s JO{0} brain_file f ON f.id=s.file_id"
print("=== SCOPE OPTIONS (all dedupe exact text) ===\n")
a=measure("SELECT COALESCE(NULLIF(source_text,''),name) FROM brain_symbol","A. everything (today)")
b=measure(BASE.format("IN")+f" WHERE s.source_text IS NOT NULL AND f.language NOT IN {STRUCT}","B. code languages only")
# behavioral kinds = things an agent would semantically search for
BEH="('class','function','method','interface','module','namespace','struct','enum','type','impl','constructor','macro')"
c1=measure(BASE.format("IN")+f" WHERE f.language NOT IN {STRUCT} AND s.symbol_type IN {BEH}","C. code + behavioral kinds")
c2=measure(BASE.format("IN")+f" WHERE s.symbol_type IN {BEH}","D. behavioral kinds, ANY language")
# documentation-bearing only
c3=measure("SELECT COALESCE(NULLIF(docstring,''),NULLIF(source_text,''),name) FROM brain_symbol WHERE docstring IS NOT NULL AND length(docstring)>0","E. only symbols WITH docstrings")
print(f"\n=== DELTA FROM TODAY ===")
for lbl,v in [("B",b),("C",c1),("D",c2),("E",c3)]:
    print(f"  {lbl}: {v/1e6:.2f}M tok = {v/a*100:.1f}% of today, {v/1e6*60:.2f}h floor, {a/v:.1f}x cheaper")
