import sqlite3, glob
def rows(d):
    db=glob.glob(f"{d}/projects/*/brain.db")[0]
    c=sqlite3.connect(f"file:{db}?mode=ro&immutable=1",uri=True)
    return set(c.execute("SELECT source_symbol_id,target_symbol_id,relationship_type,line_number FROM brain_relationship").fetchall())
a=rows('.cmp/ab/w024'); b=rows('.cmp/ab/whead')
lost=a-b
print(f"v0.2.4 facts={len(a):,}  HEAD facts={len(b):,}")
print(f"in v0.2.4, NOT in HEAD: {len(lost):,}")
print(f"in HEAD, NOT in v0.2.4: {len(b-a):,}")
from collections import Counter
print("\nlost by (type, had-target?):")
for (t,h),n in Counter((r[2], 'bound' if r[1] else 'dangling') for r in lost).most_common(12):
    print(f"  {t:20} {h:9} {n:>10,}")
