import sqlite3,glob
db=glob.glob(".cmp/ab/whead/projects/*/brain.db")[0]
c=sqlite3.connect(f"file:{db}?mode=ro",uri=True)
print("=== SYMBOL DENSITY BY LANGUAGE (top 12) ===")
print(f"{'lang':14}{'files':>7}{'symbols':>9}{'sym/file':>10}{'tokens':>12}{'tok/file':>10}")
rows=c.execute("""
 SELECT f.language, count(DISTINCT f.id), count(s.id),
        COALESCE(sum(length(COALESCE(s.source_text,s.name))),0)
 FROM brain_file f LEFT JOIN brain_symbol s ON s.file_id=f.id
 GROUP BY 1 ORDER BY 3 DESC LIMIT 12""").fetchall()
for lang,nf,ns,ch in rows:
    print(f"{(lang or '?'):14}{nf:>7,}{ns:>9,}{(ns/nf if nf else 0):>10.0f}{ch*0.255:>12,.0f}{(ch*0.255/nf if nf else 0):>10,.0f}")
