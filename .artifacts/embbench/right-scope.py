import sqlite3,glob,hashlib
db=glob.glob(".cmp/ab/whead/projects/*/brain.db")[0]
c=sqlite3.connect(f"file:{db}?mode=ro",uri=True)
BEH="('class','function','method','interface','module','namespace','struct','enum','type','impl','constructor','macro')"
def tok_of(sql):
    seen=set(); tot=0; n=0
    for (t,) in c.execute(sql):
        if not t or not t.strip(): continue
        h=hashlib.sha1(t.encode()).hexdigest()
        if h in seen: continue
        seen.add(h); n+=1; tot+=len(t)
    return n, tot*0.255

A=tok_of("SELECT COALESCE(NULLIF(source_text,''),name) FROM brain_symbol")
# THE CURE: identity = name + signature + docstring, NOT the whole body
B=tok_of(f"""SELECT trim(s.name||' '||COALESCE(s.docstring,'')) FROM brain_symbol s
  WHERE s.symbol_type IN {BEH} AND length(trim(COALESCE(s.docstring,'')))>12""")
# code-only behavioral with docstrings (the honest search corpus)
C=tok_of(f"""SELECT trim(s.name||' '||COALESCE(s.docstring,'')||' '||substr(COALESCE(s.source_text,''),1,200))
  FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
  WHERE s.symbol_type IN {BEH} AND f.language NOT IN ('json','yaml','markdown','sql','graphql')""")
print("=== WHAT AN AGENT ACTUALLY NEEDS TO SEARCH ===")
for lbl,(n,t) in [("A. today: every symbol, full body",A),
                  ("B. documented behavioral symbols, name+doc",B),
                  ("C. code behavioral, name+doc+200 chars",C)]:
    print(f"  {lbl:44} {n:>7,} uniq  {t/1e6:>6.2f}M tok  {t/1e6*1e6/100000:>5.1f} min floor")
print()
a=A[1]
for lbl,(n,t) in [("B",B),("C",C)]:
    print(f"  {lbl} is {a/t:.1f}x cheaper than today")
