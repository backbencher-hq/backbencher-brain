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

rows = c.execute("""SELECT f.language,s.symbol_type,s.name,s.docstring,s.source_text,s.qualified_name
  FROM brain_symbol s LEFT JOIN brain_file f ON f.id=s.file_id""").fetchall()
seen = {}
for r in rows:
    t = txt(*r)
    h = hashlib.sha1(t.encode()).hexdigest()
    if h not in seen: seen[h] = t
distinct = len(seen)
chars = sum(len(t) for t in seen.values())
avg = chars / distinct

# what fits in the 64 MiB run cache? entry = text + ~120B overhead + 768*4B vector
per_entry = avg + 120 + 768*4
fit = int(64*1024*1024 / per_entry)
print("=== FULL RE-EMBED (switching to ollama invalidates every vector) ===")
print(f"  symbols                : {len(rows):,}")
print(f"  DISTINCT texts         : {distinct:,}   (avg {avg:.0f} chars)")
print(f"  run cache holds        : ~{fit:,} entries of 64 MiB")
print(f"  -> dedupe coverage     : {min(100, fit/distinct*100):.0f}% of distinct texts")
print()
print("  provider calls needed:")
for label, rate in [("batch 1   (3.51/sec)", 3.51), ("batch 32  (1.24/sec)", 1.24)]:
    calls = max(distinct, len(rows) - fit) if fit < distinct else distinct
    print(f"    {label:22} {calls:>7,} calls -> {calls/rate/3600:>5.1f} h")
print()
print("=== PARTIAL ROUTE (keep Jina vectors, only finish the tail) ===")
print(f"  267,725 pending symbols -> 17,822 distinct -> 0.43M tokens -> ~4 min on Jina")
