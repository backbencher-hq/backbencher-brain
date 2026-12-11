import sqlite3, glob, hashlib, json, time, urllib.request
db = glob.glob(".cmp/ab/whead/projects/*/brain.db")[0]
c = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
STRUCT={'json','yaml','markdown','sql','graphql','xml','csv','ini','toml'}
DATA={'property','constant','variable','enum_member','field'}
def col(s): return ' '.join((s or '').split())
def txt(lang,st,name,doc,src,qual):
    nm,dc=col(name),col(doc); k,lg=(st or '').lower(),(lang or '').lower()
    if lg in STRUCT: t=nm
    elif k in DATA: t=f"{nm} {dc}"
    else: t=f"{nm} {dc} {col((src or '')[:300])}"
    return col(t) or col(qual) or nm or 'symbol'
rows=c.execute("""SELECT f.language,s.symbol_type,s.name,s.docstring,s.source_text,s.qualified_name,symbol_type
  FROM brain_symbol s LEFT JOIN brain_file f ON f.id=s.file_id
  LEFT JOIN brain_semantic_embedding e ON e.entity_id=s.id AND e.embedding_model LIKE 'jina%'
  WHERE e.entity_id IS NULL""").fetchall()
seen={}
for r in rows:
    t=txt(*r[:6]); h=hashlib.sha1(t.encode()).hexdigest()
    if h not in seen: seen[h]=t
todo=list(seen.values())
print(f"pending DISTINCT texts: {len(todo):,}")
def embed(batch):
    req=urllib.request.Request("http://localhost:11434/v1/embeddings",
        data=json.dumps({"model":"nomic-embed-text","input":batch}).encode(),
        headers={"Content-Type":"application/json"})
    with urllib.request.urlopen(req,timeout=300) as r: return len(json.loads(r.read())["data"])
embed(["warm"])
S=40; t0=time.time(); got=0
for i in range(0, S, 8):
    got += embed(todo[i:i+8])
dt=time.time()-t0
print(f"  measured: {got} inputs in {dt:.2f}s = {got/dt:.2f}/sec")
print(f"  -> {len(todo):,} distinct texts takes {len(todo)/(got/dt)/60:.1f} min")
