import sqlite3, glob
db = glob.glob(".cmp/ab/whead/projects/*/brain.db")[0]
c = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
print("=== WHAT HAS BEEN EMBEDDED SO FAR (65,950) vs NOT YET (354,725) ===")
for label, cond in [("DONE", "e.entity_id IS NOT NULL"), ("PENDING", "e.entity_id IS NULL")]:
    rows = c.execute(f"""
      SELECT f.language, count(*) FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
      LEFT JOIN brain_semantic_embedding e ON e.entity_id=s.id AND e.embedding_model LIKE 'jina%'
      WHERE {cond} GROUP BY 1 ORDER BY 2 DESC LIMIT 5""").fetchall()
    tot = c.execute(f"""SELECT count(*) FROM brain_symbol s
      LEFT JOIN brain_semantic_embedding e ON e.entity_id=s.id AND e.embedding_model LIKE 'jina%'
      WHERE {cond}""").fetchone()[0]
    print(f"\n  {label} ({tot:,} symbols):")
    for lang, n in rows: print(f"    {lang or '?':14} {n:>8,}")
