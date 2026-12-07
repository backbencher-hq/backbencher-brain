import sqlite3,glob
db=glob.glob(".cmp/ab/whead/projects/*/brain.db")[0]
c=sqlite3.connect(f"file:{db}?mode=ro",uri=True)
q=lambda s:c.execute(s).fetchone()[0]
# THE DECISIVE TEST: if we exclude structural-key languages AND dedupe, what is left?
STRUCT="('json','yaml','markdown','sql','graphql')"
code_rows=c.execute(f"""SELECT COALESCE(NULLIF(s.source_text,''),s.name) t
  FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
  WHERE f.language NOT IN {STRUCT}""").fetchall()
all_rows=c.execute("SELECT COALESCE(NULLIF(source_text,''),name) FROM brain_symbol").fetchall()
import hashlib
def tok(rows):
    seen=set(); tot=0
    for (t,) in rows:
        if not t: continue
        h=hashlib.sha1(t.encode()).hexdigest()
        if h in seen: continue
        seen.add(h); tot+=len(t)
    return len(seen), tot*0.255
n1,t1=tok(all_rows); n2,t2=tok(code_rows)
print("=== DECISIVE TEST: unique-text token cost ===")
print(f"  all symbols, deduped      : {n1:>8,} unique -> {t1/1e6:>6.1f}M tokens")
print(f"  code-only, deduped        : {n2:>8,} unique -> {t2/1e6:>6.1f}M tokens")
print(f"  reduction                 : {(1-t2/t1)*100:.1f}%")
print(f"  time: {t1/1e6*60:.1f}h -> {t2/1e6*60:.1f}h at 100k tok/min")
