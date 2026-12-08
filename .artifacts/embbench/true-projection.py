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

rows = c.execute("""SELECT f.language, s.symbol_type, s.name, s.docstring, s.source_text,
                           s.qualified_name, (e.entity_id IS NOT NULL) AS done
                    FROM brain_symbol s LEFT JOIN brain_file f ON f.id = s.file_id
                    LEFT JOIN brain_semantic_embedding e ON e.entity_id=s.id
                         AND e.embedding_model LIKE 'jina%'""").fetchall()
done_tok = pend_tok = 0
done_n = pend_n = 0
seen = set()
for lang, st, name, doc, src, qual, done in rows:
    t = txt(lang, st, name, doc, src, qual)
    h = hashlib.sha1(t.encode()).hexdigest()
    if h in seen: continue
    seen.add(h)
    tok = len(t) * 0.265
    if done: done_tok += tok; done_n += 1
    else: pend_tok += tok; pend_n += 1
print("=== TRUE PROJECTION (deduped by identical text) ===")
print(f"  distinct texts already done : {done_n:>7,}  {done_tok/1e6:>5.2f}M tok")
print(f"  distinct texts pending      : {pend_n:>7,}  {pend_tok/1e6:>5.2f}M tok")
print(f"  TOTAL under new policy      : {done_n+pend_n:>7,}  {(done_tok+pend_tok)/1e6:>5.2f}M tok")
print()
print(f"  OLD policy (measured)       : 23.73M tok")
print(f"  NEW policy (projected)      : {(done_tok+pend_tok)/1e6:.2f}M tok")
print(f"  REDUCTION                   : {23.73/((done_tok+pend_tok)/1e6):.1f}x")
print()
print(f"  quota floor @100k/min       : {(done_tok+pend_tok)/1e6*60:.0f} min")
