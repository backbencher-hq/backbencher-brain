import sqlite3, glob, hashlib, sys
sys.path.insert(0, 'script')
db = glob.glob(".cmp/ab/whead/projects/*/brain.db")[0]
c = sqlite3.connect(f"file:{db}?mode=ro", uri=True)

STRUCT = {'json','yaml','markdown','sql','graphql','xml','csv','ini','toml'}
DATA = {'property','constant','variable','enum_member','field'}
def col(s): return ' '.join((s or '').split())

def old_text(name, qual, doc, src):
    t = col(src) if src else col(' '.join(x for x in (name, qual, doc) if x))
    return t[:4000]

def new_text(name, qual, st, doc, src, lang):
    nm, dc = col(name), col(doc)
    k, lg = (st or '').lower(), (lang or '').lower()
    if lg in STRUCT: t = nm
    elif k in DATA: t = f"{nm} {dc}"
    else: t = f"{nm} {dc} {col((src or '')[:300])}"
    t = col(t)
    return t or col(qual) or nm or 'symbol'

rows = c.execute("""SELECT s.name, s.qualified_name, s.symbol_type, s.docstring,
                           s.source_text, f.language
                    FROM brain_symbol s LEFT JOIN brain_file f ON f.id = s.file_id""").fetchall()

o_seen, o_tok, o_empty = set(), 0, 0
n_seen, n_tok, n_empty, n_noname = set(), 0, 0, 0
for name, qual, st, doc, src, lang in rows:
    o = old_text(name, qual, doc, src)
    if not o.strip(): o_empty += 1
    else:
        h = hashlib.sha1(o.encode()).hexdigest()
        if h not in o_seen: o_seen.add(h); o_tok += len(o)
    n = new_text(name, qual, st, doc, src, lang)
    if not n.strip(): n_empty += 1
    if name and col(name) not in n: n_noname += 1
    h = hashlib.sha1(n.encode()).hexdigest()
    if h not in n_seen: n_seen.add(h); n_tok += len(n)

print("=== FINAL: real store, 420,675 symbols ===")
print(f"  symbols                     : {len(rows):,}")
print(f"  coverage (rows with text)   : {len(rows)-n_empty:,} / {len(rows):,}")
print(f"  empty text                  : {n_empty}   (must be 0)")
print(f"  own-name missing            : {n_noname}   (must be 0)")
print(f"  distinct texts BEFORE       : {len(o_seen):,}   {o_tok*0.255/1e6:.2f}M tok")
print(f"  distinct texts AFTER        : {len(n_seen):,}   {n_tok*0.255/1e6:.2f}M tok")
print(f"  TOKEN REDUCTION             : {o_tok/n_tok:.1f}x")
print(f"  bootstrap @2355 sym/min     : {(o_tok*0.255/1e6)*1e6/100000/60:.2f}h -> {(n_tok*0.255/1e6)*1e6/100000/60:.2f}h (quota floor)")
