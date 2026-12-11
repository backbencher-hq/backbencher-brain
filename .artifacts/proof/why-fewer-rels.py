import sqlite3, glob
def ro(d):
    db=glob.glob(f"{d}/projects/*/brain.db")[0]
    return sqlite3.connect(f"file:{db}?mode=ro&immutable=1",uri=True)
a=ro('.cmp/ab/w024'); b=ro('.cmp/ab/whead')

def rows_by_type(c):
    return dict(c.execute("SELECT relationship_type,count(*) FROM brain_relationship GROUP BY 1").fetchall())
ra, rb = rows_by_type(a), rows_by_type(b)

print("=== ROWS PER RELATIONSHIP TYPE ===")
print(f"{'type':22}{'v0.2.4':>12}{'HEAD':>12}{'delta':>12}")
for t in sorted(set(ra)|set(rb), key=lambda x:-(ra.get(x,0))):
    va, vb = ra.get(t,0), rb.get(t,0)
    print(f"{t:22}{va:>12,}{vb:>12,}{vb-va:>+12,}")

def sym_by_type(c):
    return dict(c.execute("SELECT symbol_type,count(*) FROM brain_symbol GROUP BY 1").fetchall())
sa, sb = sym_by_type(a), sym_by_type(b)
print("\n=== SYMBOLS PER TYPE (top movers) ===")
print(f"{'type':22}{'v0.2.4':>12}{'HEAD':>12}{'delta':>12}")
for t in sorted(set(sa)|set(sb), key=lambda x:-(sb.get(x,0)))[:10]:
    print(f"{t:22}{sa.get(t,0):>12,}{sb.get(t,0):>12,}{sb.get(t,0)-sa.get(t,0):>+12,}")
