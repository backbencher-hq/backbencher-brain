"""THE GUARD, CHECKED AT SOURCE RATHER THAN AGAINST MY OWN REACH TEST.

The circular version of this is useless: my checker calls a row WRONG *because* the source cannot
reach the target, then the guard "removes 96.4% WRONG" by construction. So this asks a question the
reach test never asks, and reads the actual code:

For each withdrawn row, fetch the source LINE and the TARGET DECLARATION, and classify by what the two
things actually ARE:

  NAME-KIND MISMATCH  the source line is an `exports.X = {...}` object literal while the target is a
                      `function X(...)` — same name, different kind of thing, provably not the same
                      binding. This is independent of any import/reachability reasoning.
  LOCAL-DECL      the source file declares a symbol of that name itself, so its reference resolves
                  locally and cannot be another file's.
  NEEDS-READING   neither arm fires; print it for manual inspection rather than calling it either way.

Correctness is decided by evidence, not by the guard's own premise.
"""
import sqlite3, sys, json, re, collections

DB, LABEL, ROOT = sys.argv[1], sys.argv[2], sys.argv[3]
sys.argv = ['x', DB, LABEL, ROOT]
g = {}
exec(open('<corpus-root>/mcp/backbencher-brain/validation/js-lane/verify_resolved.py')
     .read().split('rows = c.execute')[0], g)
c = g['c']; files = g['files']; row_source_file = g['row_source_file']
sym = g['sym']; file_path = g['file_path']; reaches = g['reaches']; source_lines = g['source_lines']

declared = collections.defaultdict(set)
for r in c.execute("""SELECT f.relative_path p, s.name n FROM brain_symbol s
                      JOIN brain_file f ON f.id = s.file_id"""):
    declared[r['p']].add(r['n'])

def line_of(path, ln):
    L = source_lines(path) or []
    return L[ln - 1].strip() if 0 < ln <= len(L) else ""

withdrawn = []
for r in c.execute("""SELECT id, relationship_type t, target_symbol_id tsid, target_external te,
                             line_number ln, metadata md
                      FROM brain_relationship
                      WHERE target_symbol_id IS NOT NULL AND is_cross_file = 1"""):
    md = json.loads(r['md'] or '{}')
    if (md.get('bindingBasis') or '') not in ('r2-bare-name', 'i13-ranked'):
        continue
    tgt = sym.get(r['tsid'])
    if not tgt: continue
    src = row_source_file(r['id'], files)
    tpath = file_path.get(tgt[1])
    ok, _ = reaches(src, tpath) if src and tpath else (False, '')
    if ok: continue
    withdrawn.append(dict(src=src, t=r['t'], name=tgt[0], ln=r['ln'],
                          tgt_file=tpath, tgt_line=tgt[2], tgt_kind=tgt[3]))

print(f"[receipt] {LABEL}: {len(withdrawn)} rows the guard would withdraw\n")
verdicts = collections.Counter()
for x in withdrawn:
    sline = line_of(x['src'], x['ln'])
    tline = line_of(x['tgt_file'], x['tgt_line'])
    kind = None
    # ARM 1 - the source writes an OBJECT LITERAL export while the target is a FUNCTION.
    if "exports." in sline and x['tgt_kind'] == 'function' and tline.lstrip().startswith('function'):
        kind = 'NAME-KIND MISMATCH (source exports an object, target is a function)'
    # ARM 2 - the source declares the name itself.
    elif x['name'] in declared.get(x['src'], ()):
        kind = 'LOCAL DECLARATION in the source file'
    else:
        kind = 'NEEDS-READING'
    verdicts[kind] += 1
    x['kind'] = kind; x['sline'] = sline; x['tline'] = tline

for k, n in verdicts.most_common():
    print(f"  {n:4d}  {k}")

print("\n--- every row of each class, so the classification can be checked ---")
for k in [k for k, _ in verdicts.most_common()]:
    shown = 0
    for x in withdrawn:
        if x['kind'] != k: continue
        print(f"\n  [{k[:24]}] {x['src']}:{x['ln']} {x['t']} {x['name']!r}")
        print(f"      SOURCE: {x['sline'][:82]}")
        print(f"      TARGET {x['tgt_file']}:{x['tgt_line']} ({x['tgt_kind']}): {x['tline'][:70]}")
        shown += 1
        if shown >= 6: break
    if verdicts[k] > shown:
        print(f"      ... and {verdicts[k]-shown} more of this class")
