"""SHOULD THE STORE REFUSE A CROSS-FILE BINDING WHOSE SOURCE CANNOT REACH THE TARGET?

The proposed guard: a resolved cross-file binding whose source file has NO import path to the
target's file, and whose target was not reached through a resolved import record, is a name
collision rather than a resolution, and should be withdrawn.

A guard is only worth shipping if WITHDRAWING those rows removes far more WRONG rows than OK rows.
The r1 scoping refusal was justified exactly this way (98.13% of withdrawn rows were WRONG, against
9.70% of retained rows — 10.1x in favour). This measures the same ratio BEFORE anything is edited.

Read-only: works on a store copy and changes nothing.
"""
import sqlite3, sys, collections

DB, LABEL, ROOT = sys.argv[1], sys.argv[2], sys.argv[3]
TARGET_BASES = {"r2-bare-name", "i13-ranked"}

sys.argv = ['x', DB, LABEL, ROOT]
g = {}
exec(open('<corpus-root>/mcp/backbencher-brain/validation/js-lane/verify_resolved.py')
     .read().split('rows = c.execute')[0], g)
c = g['c']; check = g['check']; files = g['files']
row_source_file = g['row_source_file']; reaches = g['reaches']
sym = g['sym']; file_path = g['file_path']

Q = """SELECT id, relationship_type t, target_symbol_id tsid, target_external te, line_number ln,
              metadata md, source_symbol_id ssid, is_cross_file xf
       FROM brain_relationship WHERE target_symbol_id IS NOT NULL AND is_cross_file = 1"""

rows = []
for r in c.execute(Q):
    import json as _json
    md = _json.loads(r['md'] or '{}')
    basis = md.get('bindingBasis') or '(none)'
    if basis not in TARGET_BASES:
        continue
    tgt = sym.get(r['tsid'])
    if not tgt:
        continue
    src = row_source_file(r['id'], files)
    tgt_path = file_path.get(tgt[1])
    verdict, why = check(r)
    ok, reach_why = reaches(src, tgt_path) if src and tgt_path else (False, 'unresolved path')
    rows.append(dict(id=r['id'], t=r['t'], basis=basis, src=src, tgt_path=tgt_path,
                     tname=tgt[0], verdict=verdict, why=why, reach=ok))
    _ = r['id']

def table(subset, title):
    n = len(subset)
    w = sum(1 for x in subset if x['verdict'] == 'WRONG')
    o = sum(1 for x in subset if x['verdict'] == 'OK')
    u = sum(1 for x in subset if x['verdict'] == 'UNVERIFIABLE')
    print(f"\n{title}")
    print(f"  rows={n}  WRONG={w} ({100*w/max(n,1):.1f}%)  OK={o}  UNVERIFIABLE={u}")
    return n, w, o

print(f"[receipt] {LABEL}: cross-file rows with basis in {sorted(TARGET_BASES)}")
table(rows, "ALL of them (no guard):")

unreach = [x for x in rows if not x['reach']]
reached = [x for x in rows if x['reach']]
table(unreach, "WOULD BE WITHDRAWN by the guard (source cannot reach target):")
table(reached, "WOULD BE KEPT (reachable):")

n_u, w_u, o_u = (len(unreach),
                 sum(1 for x in unreach if x['verdict'] == 'WRONG'),
                 sum(1 for x in unreach if x['verdict'] == 'OK'))
n_r, w_r, o_r = (len(reached),
                 sum(1 for x in reached if x['verdict'] == 'WRONG'),
                 sum(1 for x in reached if x['verdict'] == 'OK'))

print("\n=== IS THE GUARD WORTH SHIPPING?")
if n_u:
    print(f"  withdrawn rows: {n_u};  of those WRONG: {w_u} ({100*w_u/n_u:.1f}%)")
if n_r:
    print(f"  kept rows:      {n_r};  of those WRONG: {w_r} ({100*w_r/n_r:.1f}%)")
if w_r == 0 and n_u:
    print("  => every WRONG row in this population is unreachable; the guard removes wrong rows and NO correct ones.")
elif n_u and n_r:
    kept_rate = w_r / n_r
    withd_rate = w_u / n_u
    print(f"  => a withdrawn row is {withd_rate/kept_rate:.1f}x more likely to be WRONG than a kept one"
          if kept_rate else "  => no wrong rows among the kept, ratio is infinite")
    print(f"  => OK rows destroyed by the guard: {o_u} (of {o_u + o_r} correct rows in this population)")

print("\n=== breakdown of the WITHDRAWN set, by relationship type")
by = collections.Counter(x['t'] for x in unreach)
for k, v in by.most_common():
    w = sum(1 for x in unreach if x['t'] == k and x['verdict'] == 'WRONG')
    print(f"  {k:14} withdrawn={v:3d}  wrong_among_them={w:3d}")
