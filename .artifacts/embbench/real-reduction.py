import sqlite3,glob,hashlib
db=glob.glob(".cmp/ab/whead/projects/*/brain.db")[0]
c=sqlite3.connect(f"file:{db}?mode=ro",uri=True)
STRUCT={'json','yaml','markdown','sql','graphql','xml','csv','ini','toml'}
DATA={'property','constant','variable','enum_member','field'}
def collapse(s):
    return ' '.join((s or '').split())
def build(r):
    name,qual,st,doc,src,lang=r
    name=collapse(name); doc=collapse(doc); st=(st or '').lower(); lang=(lang or '').lower()
    if lang in STRUCT: t=name
    elif st in DATA: t=f"{name} {doc}"
    else: t=f"{name} {doc} {collapse((src or '')[:300])}"
    t=collapse(t)
    return t or collapse(qual) or name or 'symbol'
rows=c.execute("""SELECT s.name,s.qualified_name,s.symbol_type,s.docstring,s.source_text,f.language
 FROM brain_symbol s LEFT JOIN brain_file f ON f.id=s.file_id""").fetchall()
old_seen=set(); old_tok=0; old_chars=0
for r in rows:
    t=collapse(r[4]) or collapse(' '.join(x for x in (r[0],r[1],r[3]) if x))
    t=t[:4000]
    if not t: continue
    old_chars+=len(t)
    h=hashlib.sha1(t.encode()).hexdigest()
    if h not in old_seen: old_seen.add(h); old_tok+=len(t)
new_seen=set(); new_tok=0; new_rows=0; empty=0; noname=0
for r in rows:
    t=build(r)
    new_rows+=1
    if not t.strip(): empty+=1
    if r[0] and r[0].strip() not in t: noname+=1
    h=hashlib.sha1(t.encode()).hexdigest()
    if h not in new_seen: new_seen.add(h); new_tok+=len(t)
print("=== REAL STORE: policy applied to all 420,675 symbols ===")
print(f"  symbols                 : {len(rows):,}")
print(f"  AFTER: rows w/ text     : {new_rows:,}  (100% coverage)")
print(f"  AFTER: empty text       : {empty}")
print(f"  AFTER: name missing     : {noname}")
print(f"  BEFORE: distinct texts  : {len(old_seen):,}  {old_tok*0.255/1e6:.2f}M tok")
print(f"  AFTER : distinct texts  : {len(new_seen):,}  {new_tok*0.255/1e6:.2f}M tok")
print(f"  REDUCTION               : {old_tok/new_tok:.1f}x  (chars {old_chars:,} -> {sum(len(build(r)) for r in rows[:0]) or ''})")
for lbl,tok in [("BEFORE",old_tok*0.255),("AFTER",new_tok*0.255)]:
    print(f"  {lbl} floor at 100k/min  : {tok*1e6/100000:.0f} min")
