import sqlite3,glob
db=glob.glob(".cmp/ab/whead/projects/*/brain.db")[0]
c=sqlite3.connect(f"file:{db}?mode=ro",uri=True)
rows=c.execute("""SELECT COALESCE(NULLIF(source_text,''),name) t, COUNT(*) n
  FROM brain_symbol GROUP BY t HAVING n>1""").fetchall()
tot_rows=c.execute("SELECT count(*) FROM brain_symbol").fetchone()[0]
tot_chars=c.execute("SELECT sum(length(COALESCE(source_text,name))) FROM brain_symbol").fetchone()[0]
dup_rows=sum(n for _,n in rows)
wasted=sum((n-1)*len(t or '') for t,n in rows)
print("=== EXACT DUPLICATE SNIPPETS ===")
print(f"  distinct texts embedded 2+ times : {len(rows):,}")
print(f"  symbols sharing their text        : {dup_rows:,} / {tot_rows:,} = {dup_rows/tot_rows*100:.1f}%")
print(f"  chars spent on repeats            : {wasted:,} / {tot_chars:,} = {wasted/tot_chars*100:.1f}%")
print(f"  -> tokens wasted                  : {wasted*0.255/1e6:.1f}M of {tot_chars*0.255/1e6:.1f}M")
print("\n  worst offenders:")
for t,n in c.execute("""SELECT COALESCE(NULLIF(source_text,''),name) t, COUNT(*) n
  FROM brain_symbol GROUP BY t HAVING n>1 ORDER BY n DESC LIMIT 6"""):
    print(f"    {n:>5}x  {repr((t or '')[:65])}")
