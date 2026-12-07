import sqlite3,glob
db=glob.glob(".cmp/ab/whead/projects/*/brain.db")[0]
c=sqlite3.connect(f"file:{db}?mode=ro",uri=True)
q=lambda s:c.execute(s).fetchone()[0]

print("=== 1. DOES A PARENT'S source_text CONTAIN ITS CHILDREN'S? ===")
# for symbols with an owner, is the child's source a substring of the owner's?
pairs=c.execute("""
 SELECT COUNT(*) FROM brain_symbol ch JOIN brain_symbol ow ON ow.id=ch.owner_symbol_id
 WHERE ch.source_text IS NOT NULL AND ow.source_text IS NOT NULL
   AND length(ch.source_text)>20 AND length(ow.source_text) BETWEEN length(ch.source_text) AND 4000
   AND instr(ow.source_text, ch.source_text) > 0
""").fetchone()[0]
total_kids=q("SELECT COUNT(*) FROM brain_symbol WHERE owner_symbol_id IS NOT NULL")
print(f"  children whose source is SUBSTRING of owner's: {pairs:,} / {total_kids:,} = {pairs/total_kids*100:.1f}%")

print("\n=== 2. WHAT FRACTION OF ALL TEXT IS REDUNDANTLY EMBEDDED? ===")
tot=q("SELECT sum(length(COALESCE(source_text,name))) FROM brain_symbol")
dupchars=c.execute("""
 SELECT sum(length(ch.source_text)) FROM brain_symbol ch JOIN brain_symbol ow ON ow.id=ch.owner_symbol_id
 WHERE ch.source_text IS NOT NULL AND ow.source_text IS NOT NULL
   AND length(ch.source_text)>20 AND length(ow.source_text) BETWEEN length(ch.source_text) AND 4000
   AND instr(ow.source_text, ch.source_text) > 0
""").fetchone()[0]
print(f"  total chars embedded      : {tot:,}")
print(f"  chars ALSO inside a parent: {dupchars:,} = {dupchars/tot*100:.1f}%")
print(f"  unique-ish (deduped)      : {tot-dupchars:,} = {(tot-dupchars)/tot*100:.1f}%")
