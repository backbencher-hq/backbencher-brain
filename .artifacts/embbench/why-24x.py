import sqlite3, glob
db = glob.glob(".cmp/ab/whead/projects/*/brain.db")[0]
c = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
STRUCT = {'json','yaml','markdown','sql','graphql','xml','csv','ini','toml'}
DATA = {'property','constant','variable','enum_member','field'}
def col(s): return ' '.join((s or '').split())

# What is ACTUALLY stored, per language — and how much text the policy produces for it
rows = c.execute("""SELECT f.language, s.symbol_type, s.name, s.docstring, s.source_text,
                           s.qualified_name
                    FROM brain_symbol s LEFT JOIN brain_file f ON f.id = s.file_id""").fetchall()
buckets = {}
for lang, st, name, doc, src, qual in rows:
    nm, dc = col(name), col(doc)
    k, lg = (st or '').lower(), (lang or '').lower()
    if lg in STRUCT: t, why = nm, 'structural:name'
    elif k in DATA:  t, why = f"{nm} {dc}", 'data:name+doc'
    else:            t, why = f"{nm} {dc} {col((src or '')[:300])}", 'code:name+doc+300'
    b = buckets.setdefault(why, [0, 0])
    b[0] += 1; b[1] += len(col(t) or col(qual) or nm or 'symbol')

print("=== ACTUAL policy output over all 420,675 symbols ===")
print(f"{'bucket':22}{'symbols':>10}{'chars':>14}{'tok/sym':>9}")
tot_chars = 0
for why, (n, ch) in sorted(buckets.items(), key=lambda x: -x[1][1]):
    tot_chars += ch
    print(f"{why:22}{n:>10,}{ch:>14,}{ch*0.255/n:>9.1f}")
print(f"{'TOTAL':22}{len(rows):>10,}{tot_chars:>14,}{tot_chars*0.255/len(rows):>9.1f}")
print(f"\n  total tokens (all symbols, before dedupe): {tot_chars*0.255/1e6:.2f}M")
print(f"  old policy measured per-vector           : 56.4 tok")
print(f"  new policy per-vector                    : {tot_chars*0.255/len(rows):.1f} tok")
print(f"  reduction                                : {56.4/(tot_chars*0.255/len(rows)):.1f}x")
