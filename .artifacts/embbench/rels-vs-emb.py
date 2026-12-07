import sqlite3,glob
db=glob.glob(".cmp/ab/whead/projects/*/brain.db")[0]
c=sqlite3.connect(f"file:{db}?mode=ro",uri=True)
q=lambda s:c.execute(s).fetchone()[0]
print("=== DO RELATIONSHIPS COST EMBEDDING TOKENS? ===")
print(f"  embedding rows in table : {q('SELECT count(*) FROM brain_semantic_embedding'):,}")
print(f"  entity_type values      : {c.execute('SELECT DISTINCT entity_type FROM brain_semantic_embedding').fetchall()}")
print(f"  relationships           : {q('SELECT count(*) FROM brain_relationship'):,}")
print()
print("  -> embeddings are PER SYMBOL. Relationships cost 0 tokens.")
print("  -> the 15h is 100% symbols, 0% relationships.")
print()
print("=== HOW MANY SYMBOLS ARE ACTUALLY SEARCH-RELEVANT? ===")
rows=c.execute("""SELECT symbol_type, count(*) FROM brain_symbol GROUP BY 1 ORDER BY 2 DESC""").fetchall()
tot=sum(n for _,n in rows)
for k,n in rows[:8]:
    print(f"    {k:14} {n:>8,}  {n/tot*100:>5.1f}%")
