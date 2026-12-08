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
rows = c.execute("""SELECT f.language,s.symbol_type,s.name,s.docstring,s.source_text,s.qualified_name
  FROM brain_symbol s LEFT JOIN brain_file f ON f.id=s.file_id""").fetchall()
seen={}
for r in rows:
    t=txt(*r); h=hashlib.sha1(t.encode()).hexdigest()
    if h not in seen: seen[h]=t
n=len(seen); chars=sum(len(t) for t in seen.values())
# entry = utf8 text + Map overhead ~120B + Float32Array 768*4 = 3072B
per = chars/n + 120 + 768*4
need_bytes = n * per
print(f"distinct texts      : {n:,}")
print(f"avg text            : {chars/n:.0f} chars")
print(f"bytes per entry     : {per:.0f}  (text + ~120 map overhead + 3072 vector)")
print(f"total needed at 768d: {need_bytes/1024/1024:.0f} MiB")
print(f"total needed at 1024d: {n*(chars/n+120+1024*4)/1024/1024:.0f} MiB")
print()
print(f"  -> set BB_EMBEDDING_RUN_CACHE_MAX_BYTES={int(need_bytes*1.5)}  (1.5x headroom)")
