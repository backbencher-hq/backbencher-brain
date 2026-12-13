#!/usr/bin/env python3
"""Print resolved/denominator for EVERY kind, same population, both stores.

The coverage column in the results doc must be reproducible from this, because a rate whose
denominator is not printed can be read as an improvement when only the denominator moved.
"""
import sqlite3
OLD = ".tmp-dart/flutter/projects/701fe119f75be5a354d92d833b7c18df3eebbe5a/brain.db"
NEW = ".tmp-dart/flutter/projects/dd46081901e0fd907e44a30c9e5a8321dd2e9ff5/brain.db"
Q = """SELECT r.relationship_type, COUNT(*),
              SUM(r.target_symbol_id IS NOT NULL),
              SUM(CASE WHEN r.target_symbol_id IS NULL
                        AND json_extract(r.metadata,'$.bindingPolicy')='declared-external' THEN 1
                       WHEN r.target_symbol_id IS NULL
                        AND json_extract(r.metadata,'$.isExternalTarget')=1 THEN 1 ELSE 0 END),
              SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 0
                       WHEN json_extract(r.metadata,'$.bindingPolicy')='declared-external' THEN 0
                       WHEN json_extract(r.metadata,'$.isExternalTarget')=1 THEN 0
                       WHEN json_extract(r.metadata,'$.bindingPolicy') LIKE 'refused-%' THEN 1
                       WHEN json_extract(r.metadata,'$.bindingPolicy') LIKE 'withdrawn-%' THEN 1
                       WHEN json_extract(r.metadata,'$.bindingPolicy') LIKE 'declined-%' THEN 1
                       WHEN json_extract(r.metadata,'$.bindingPolicy') LIKE 'suppressed-%' THEN 1
                       WHEN json_extract(r.metadata,'$.bindingPolicy')='terminal-local-binding' THEN 1
                       ELSE 0 END)
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id=r.source_symbol_id
         JOIN brain_file f ON f.id=ss.file_id
        WHERE r.project_id=? AND lower(COALESCE(f.language,''))='dart' {} GROUP BY 1"""
def load(p, scope):
    d = sqlite3.connect(f"file:{p}?mode=ro", uri=True); d.execute("PRAGMA query_only=1")
    pid = d.execute("SELECT project_id FROM brain_index_status WHERE project_id<>'__schema__' LIMIT 1").fetchone()[0]
    return {r[0]: r[1:] for r in d.execute(Q.format(scope), (pid,))}
b = load(OLD, "")
a = load(NEW, "AND f.relative_path LIKE 'packages/flutter/%'")
print(f"{'kind':<14}{'before res/den':>24}{'before cov':>11}{'after res/den':>24}{'after cov':>11}")
print("-"*86)
for k in sorted(set(b)|set(a), key=lambda x: -b.get(x, (0,))[0]):
    be, br, bx = b.get(k,(0,0,0))[0], b.get(k,(0,0,0))[1], b.get(k,(0,0,0))[2]; ae, ar, ax = a.get(k,(0,0,0))[0], a.get(k,(0,0,0))[1], a.get(k,(0,0,0))[2]
    bd, ad_ = be-bx, ae-ax
    bc = f"{br/bd*100:.1f}" if bd else "  n/a"
    ac = f"{ar/ad_*100:.1f}" if ad_ else "  n/a"
    flag = "  <== DENOMINATOR MOVED" if be != ae else ""
    print(f"{k:<14}{f'{br:,}/{bd:,}':>24}{bc:>11}{f'{ar:,}/{ad_:,}':>24}{ac:>11}{flag}")
try:
    TB = [sum(x) for x in zip(*[v for v in b.values()])]
    TA = [sum(x) for x in zip(*[v for v in a.values()])]
    print("-"*86)
    print(f"{'TOTAL':<14}{f'{TB[1]:,}/{TB[0]-TB[2]:,}':>24}{TB[1]/(TB[0]-TB[2])*100:>11.1f}{f'{TA[1]:,}/{TA[0]-TA[2]:,}':>24}{TA[1]/(TA[0]-TA[2])*100:>11.1f}")
except Exception as e:
    print("total err", e)

# ── emit the markdown table so the doc cannot contain a hand-typed denominator ──
print("\nMARKDOWN:\n")
print("| kind | before edges | after edges | before GAP | after GAP | GAP delta | before cov% (res/den) | after cov% (res/den) |")
print("|---|---:|---:|---:|---:|---:|---:|---:|")
def gap(t):
    """FOUR-BUCKET GAP: edges - resolved - external - by_design. Never edges-resolved-external,
    which would fold by_design into GAP and overstate it roughly 10x on this store."""
    e, r, x, d = t
    return e - r - x - d
rows = []
for k in sorted(set(b)|set(a), key=lambda x: -b.get(x,(0,))[0]):
    rows.append((k, b.get(k,(0,0,0)), a.get(k,(0,0,0))))
for k, bt, at in rows:
    be,br,bx,bd_ = bt; ae,ar,ax,ad__ = at
    bd, ad_ = be-bx, ae-ax
    bc = f"{br/bd*100:.1f}" if bd else "n/a"
    ac = f"{ar/ad_*100:.1f}" if ad_ else "n/a"
    mark = " **†**" if be != ae else ""
    nm = f"**{k}**{mark}" if k in ("references","overrides") else k
    print(f"| {nm} | {be:,} | {ae:,} | {gap(bt):,} | {gap(at):,} | {gap(at)-gap(bt):+,} | {bc} ({br:,}/{bd:,}) | {ac} ({ar:,}/{ad_:,}) |")
TBt = tuple(sum(v[i] for v in b.values()) for i in range(4))
TAt = tuple(sum(v[i] for v in a.values()) for i in range(4))
bdb, bda = TBt[0]-TBt[2], TAt[0]-TAt[2]
print(f"| **TOTAL** | **{TBt[0]:,}** | **{TAt[0]:,}** | **{gap(TBt):,}** | **{gap(TAt):,}** | **{gap(TAt)-gap(TBt):+,}** | **{TBt[1]/bdb*100:.1f} ({TBt[1]:,}/{bdb:,})** | **{TAt[1]/bda*100:.1f} ({TAt[1]:,}/{bda:,})** |")
print(f"\nmoved-kind count: {sum(1 for k in set(b)|set(a) if b.get(k,(0,))[0] != a.get(k,(0,))[0])}")
