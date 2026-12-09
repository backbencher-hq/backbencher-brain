"""WHAT WOULD A `vendor/` EXCLUSION COST AND WHAT WOULD IT BUY?

The lead's question, and it has two halves that must be reported together: how many WRONG rows a
vendor exclusion removes, and how many CORRECT rows it destroys. lodash's `vendor/underscore` is a
real project with legitimate bindings, so an exclusion that removes 92 wrong rows and 300 correct
ones is a worse trade than one that removes 92 and 2.

Measured on a store copy, read-only. Nothing is excluded from the store — this prices a policy.
"""
import sqlite3, sys, json, collections

DB, LABEL, ROOT = sys.argv[1], sys.argv[2], sys.argv[3]
sys.argv = ['x', DB, LABEL, ROOT]
g = {}
exec(open('<corpus-root>/mcp/backbencher-brain/validation/js-lane/verify_resolved.py')
     .read().split('rows = c.execute')[0], g)
c = g['c']; check = g['check']; files = g['files']; row_source_file = g['row_source_file']

def under_vendor(p):
    if not p: return False
    segs = p.split('/')
    return 'vendor' in segs or 'node_modules' in segs or p.endswith('.min.js')

rows = []
for r in c.execute("""SELECT id, relationship_type t, target_symbol_id tsid,
                             target_external te, line_number ln, metadata md
                      FROM brain_relationship WHERE target_symbol_id IS NOT NULL"""):
    src = row_source_file(r['id'], files)
    v, _ = check(r)
    rows.append((src, v, r['t'], under_vendor(src)))

vend = [x for x in rows if x[3]]
rest = [x for x in rows if not x[3]]

def summarise(pop, name):
    n = len(pop)
    w = sum(1 for x in pop if x[1] == 'WRONG')
    o = sum(1 for x in pop if x[1] == 'OK')
    u = sum(1 for x in pop if x[1] == 'UNVERIFIABLE')
    print(f"\n{name}: {n} resolved rows")
    print(f"  WRONG={w}  OK={o}  UNVERIFIABLE={u}")
    return w, o

wv, ov = summarise(vend, "SOURCE under vendor/ (a vendor exclusion would remove these)")
wr, orr = summarise(rest, "SOURCE elsewhere (would be kept)")

print("\n=== THE TRADE")
print(f"  a vendor exclusion removes {wv} WRONG rows and {ov} CORRECT rows")
if ov:
    print(f"  ratio: {wv/ov:.2f} wrong removed per correct row destroyed")
else:
    print("  ratio: infinite — no correct rows are destroyed")

print("\n=== which vendor subtrees carry the WRONG rows")
wrong_by_dir = collections.Counter()
ok_by_dir = collections.Counter()
for src, v, t, isv in vend:
    d = '/'.join(src.split('/')[:2]) if '/' in src else src
    if v == 'WRONG': wrong_by_dir[d] += 1
    elif v == 'OK': ok_by_dir[d] += 1
for d, n in wrong_by_dir.most_common(6):
    print(f"  {n:4d} WRONG  {ok_by_dir.get(d,0):4d} OK   {d}")

print("\n=== WHERE THE TOTAL WOULD MOVE")
tot_w = sum(1 for x in rows if x[1] == 'WRONG')
print(f"  today: {tot_w} wrong of {len(rows)} ({100*tot_w/len(rows):.2f}%)")
if len(rest):
    print(f"  after excluding vendor: {wr} wrong of {len(rest)} ({100*wr/len(rest):.2f}%)")
