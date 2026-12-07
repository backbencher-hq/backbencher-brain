import sqlite3, sys
c = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
q = lambda s: c.execute(s).fetchone()[0]
emb = q("SELECT count(*) FROM brain_semantic_embedding")
sym = q("SELECT count(*) FROM brain_symbol")
json_dup = q("""SELECT count(*) FROM (SELECT count(*) n FROM brain_relationship r
 JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id
 WHERE r.relationship_type='contains' AND r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL
 AND f.relative_path LIKE '%.json'
 GROUP BY r.source_symbol_id,r.target_symbol_id,r.relationship_type,r.line_number HAVING n>1)""")
contra = q("SELECT count(*) FROM brain_relationship WHERE target_symbol_id IS NULL AND json_extract(metadata,'$.bindingBasis') IS NOT NULL")
withd = q("SELECT count(*) FROM brain_relationship WHERE json_extract(metadata,'$.bindingPolicy') LIKE 'withdrawn-%'")
extern = q("SELECT count(*) FROM brain_relationship WHERE json_extract(metadata,'$.bindingPolicy')='declared-external-import'")
print("=== FINAL STATE — all fixes together ===")
print(f"  AB-1 embeddings          : {emb}/{sym} = {emb/sym*100:.1f}%   (was 2030/3576 = 56.8%)")
print(f"  AB-2 json dup groups     : {json_dup}   (was 52)")
print(f"  AB-15 contradictions     : {contra}   (was 573)")
print(f"  Fix 1a withdrawals named : {withd} rows")
print(f"  Fix 2 externals declared : {extern} rows")
