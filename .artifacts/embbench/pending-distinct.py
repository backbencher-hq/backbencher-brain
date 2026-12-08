import sqlite3, glob, hashlib
db = glob.glob(".cmp/ab/whead/projects/*/brain.db")[0]
c = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
STRUCT = {'json','yaml','markdown','sql','graphql','xml','csv','ini','toml'}
DATA = {'property','constant','variable','enum_member','field'}
def col(s): return ' '.join((s or '').split())
def txt(lang, st, name, doc, src, qual):
    nm, dc = col(name), col(doc)
    k, lg = (st or '').lower(), (lang or '').lower()
    if lg in STRUCT: t = nm
    elif k in DATA: t = f"{nm} {dc}"
    else: t = f"{nm} {dc} {col((src or '')[:300])}"
    return col(t) or col(qual) or nm or 'symbol'

# already-embedded texts (so we don't re-pay for them)
done=set()
for (lang,st,name,doc,src,qual) in c.execute("""SELECT f.language,s.symbol_type,s.name,s.docstring,s.source_text,s.qualified_name
  FROM brain_symbol s LEFT JOIN brain_file f ON f.id=s.file_id
  JOIN brain_semantic_embedding e ON e.entity_id=s.id AND e.embedding_model LIKE 'jina%'"""):
    done.add(hashlib.sha1(txt(lang,st,name,doc,src,qual).encode()).hexdigest())

pend_rows = c.execute("""SELECT f.language,s.symbol_type,s.name,s.docstring,s.source_text,s.qualified_name
  FROM brain_symbol s LEFT JOIN brain_file f ON f.id=s.file_id
  LEFT JOIN brain_semantic_embedding e ON e.entity_id=s.id AND e.embedding_model LIKE 'jina%'
  WHERE e.entity_id IS NULL""").fetchall()
need=set(); chars=0
for r in pend_rows:
    t=txt(*r); h=hashlib.sha1(t.encode()).hexdigest()
    if h in done: continue
    if h in need: continue
    need.add(h); chars+=len(t)
print("=== WHAT ACTUALLY MUST BE EMBEDDED TO FINISH ===")
print(f"  pending symbols        : {len(pend_rows):,}")
print(f"  DISTINCT new texts     : {len(need):,}  ({len(pend_rows)/max(len(need),1):.1f} symbols per text)")
print(f"  chars                  : {chars:,}")
print(f"  est tokens             : {chars*0.265/1e6:.2f}M")
print()
print("  at ollama 3.51/sec     :", f"{len(need)/3.51/60:.1f} min")
print("  at Jina 100k tok/min   :", f"{chars*0.265/100000:.0f} min")
