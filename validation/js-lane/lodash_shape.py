"""LODASH'S 4.8% — broken down by relationship type, binding basis, and cross-file status, with the
wrong rows' shapes named. The lane average (1.6%) is meaningless when the spread is 18x; this
classifies the defects instead of averaging them.
"""
import sqlite3, sys, json, collections, os

DB, LABEL, ROOT = sys.argv[1], sys.argv[2], sys.argv[3]
sys.argv = ['x', DB, LABEL, ROOT]
g = {}
exec(open('<corpus-root>/mcp/backbencher-brain/validation/js-lane/verify_resolved.py').read().split('rows = c.execute')[0], g)
c = g['c']; check = g['check']; row_source_file = g['row_source_file']; files = g['files']
sym = g['sym']; file_path = g['file_path']

by_type = collections.Counter(); wrong_type = collections.Counter()
by_basis = collections.Counter(); wrong_basis = collections.Counter()
by_cross = collections.Counter(); wrong_cross = collections.Counter()
shapes = collections.Counter(); samples = collections.defaultdict(list)

for r in c.execute("""SELECT r.id, r.relationship_type t, r.target_symbol_id tsid, r.target_external te,
       r.line_number ln, r.metadata md, r.source_symbol_id ssid, r.is_cross_file xf
   FROM brain_relationship r WHERE r.target_symbol_id IS NOT NULL"""):
    md = json.loads(r['md'] or '{}')
    basis = md.get('bindingBasis') or '(none)'
    xf = 'cross-file' if r['xf'] else 'same-file'
    v, why = check(r)
    by_type[r['t']] += 1; by_basis[basis] += 1; by_cross[xf] += 1
    if v != 'WRONG': continue
    wrong_type[r['t']] += 1; wrong_basis[basis] += 1; wrong_cross[xf] += 1
    tgt = sym.get(r['tsid']); src = row_source_file(r['id'], files)
    d = os.path.dirname(src) if src else '?'
    key = (r['t'], basis, xf, (files.get(src) or '?'), d.split('/')[0] if d else '.', why.split(';')[0][:44])
    shapes[key] += 1
    if len(samples[key]) < 2:
        samples[key].append(f"{src}:{r['ln']} {tgt[0]!r} -> {file_path.get(tgt[1])}")

tot = sum(by_type.values()); wt = sum(wrong_type.values())
print(f"[receipt] {LABEL}: resolved={tot}  WRONG={wt}  ({100*wt/tot:.2f}%)")
print("\n=== BY RELATIONSHIP TYPE")
for k, v in by_type.most_common():
    print(f"  {k:14} resolved={v:5d}  wrong={wrong_type.get(k,0):4d}  ({100*wrong_type.get(k,0)/v:5.1f}% of its kind)")
print("\n=== BY BINDING BASIS")
for k, v in by_basis.most_common():
    print(f"  {k:34} resolved={v:5d}  wrong={wrong_basis.get(k,0):4d}  ({100*wrong_basis.get(k,0)/v:5.1f}%)")
print("\n=== BY CROSS-FILE STATUS")
for k, v in by_cross.most_common():
    print(f"  {k:12} resolved={v:5d}  wrong={wrong_cross.get(k,0):4d}  ({100*wrong_cross.get(k,0)/v:5.1f}%)")
print(f"\n=== SHAPES ({len(shapes)} distinct (type, basis, cross, lang, topdir, reason))")
for k, v in shapes.most_common(14):
    print(f"  {v:4d}  {k[0]}/{k[1]}/{k[2]}/{k[3]}/{k[4]}  |  {k[5]}")
    for s in samples[k]: print(f"          {s}")
