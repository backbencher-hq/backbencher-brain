import sqlite3, glob
def ro(d):
    db=glob.glob(f"{d}/projects/*/brain.db")[0]
    return sqlite3.connect(f"file:{db}?mode=ro&immutable=1",uri=True)
for name,d in [("v0.2.4",'.cmp/ab/w024'),("HEAD",'.cmp/ab/whead')]:
    c=ro(d); q=lambda s:c.execute(s).fetchone()[0]
    tot=q("SELECT count(*) FROM brain_relationship WHERE relationship_type='contains'")
    dist=q("SELECT count(*) FROM (SELECT DISTINCT source_symbol_id,target_symbol_id,line_number FROM brain_relationship WHERE relationship_type='contains')")
    dang=q("SELECT count(*) FROM brain_relationship WHERE relationship_type='contains' AND target_symbol_id IS NULL")
    sym=q("SELECT count(*) FROM brain_symbol")
    props=q("SELECT count(*) FROM brain_symbol WHERE symbol_type='property'")
    print(f"{name:8} contains={tot:>8,}  distinct={dist:>8,}  redundant={tot-dist:>8,}  dangling={dang:>7,}")
    print(f"{'':8} symbols={sym:>8,}  contains/symbol={tot/sym:6.2f}  properties={props:>8,}")
