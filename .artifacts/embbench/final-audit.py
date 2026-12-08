import sqlite3, glob
db = glob.glob(".cmp/ab/whead/projects/*/brain.db")[0]
c = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
q = lambda s: c.execute(s).fetchone()[0]
sym = q("SELECT count(*) FROM brain_symbol")
emb = q("SELECT count(*) FROM brain_semantic_embedding")
cov = q("""SELECT count(DISTINCT e.entity_id) FROM brain_semantic_embedding e
           JOIN brain_symbol s ON s.id=e.entity_id WHERE s.project_id=e.project_id""")
print("=== FINAL AUDIT ===")
print(f"  symbols                 : {sym:,}")
print(f"  embedding rows          : {emb:,}")
print(f"  SYMBOLS WITH A VECTOR   : {cov:,} = {cov/sym*100:.2f}%")
print(f"  missing                 : {sym-cov:,}")
print("\n  models/dims:")
for m, d, n in c.execute("SELECT embedding_model,vector_dimension,count(*) FROM brain_semantic_embedding GROUP BY 1,2 ORDER BY 3 DESC"):
    print(f"    {m} ({d}d): {n:,}")
nohash = q("SELECT count(*) FROM brain_semantic_embedding WHERE content_hash IS NULL OR content_hash=''")
nodim = q("SELECT count(*) FROM brain_semantic_embedding WHERE vector_dimension != 1024")
print(f"\n  rows without content_hash : {nohash}")
print(f"  rows with dim != 1024     : {nodim}")
