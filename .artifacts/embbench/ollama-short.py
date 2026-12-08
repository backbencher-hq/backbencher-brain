import sqlite3, glob, json, time, urllib.request, statistics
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
rows = c.execute("""SELECT f.language, s.symbol_type, s.name, s.docstring, s.source_text, s.qualified_name
  FROM brain_symbol s LEFT JOIN brain_file f ON f.id=s.file_id
  LEFT JOIN brain_semantic_embedding e ON e.entity_id=s.id AND e.embedding_model LIKE 'jina%'
  WHERE e.entity_id IS NULL""").fetchall()
samples = [txt(*r) for r in rows[:60]]
print(f"pending symbols: {len(rows):,}   sample avg chars: {sum(len(s) for s in samples)/len(samples):.0f}")
def embed(t):
    req = urllib.request.Request("http://localhost:11434/api/embeddings",
        data=json.dumps({"model":"nomic-embed-text","prompt":t}).encode(),
        headers={"Content-Type":"application/json"})
    s=time.time()
    with urllib.request.urlopen(req, timeout=120) as r: r.read()
    return time.time()-s
embed("warm")
ts=[embed(s) for s in samples[:30]]
tp=len(ts)/sum(ts)
print(f"  OLLAMA on SHORT text: mean={statistics.mean(ts)*1000:.0f}ms  {tp:.2f}/sec  -> {267725/tp/3600:.1f} h for the remainder")
