"""THE GUARD, TESTED WITHOUT USING THE REACH TEST THAT DEFINES IT.

The obvious falsification is circular: my checker calls a row WRONG *because* the source cannot
reach the target, and then the guard "removes 96.4% WRONG" by construction. That proves nothing
except that the two agree. This measures the guard against evidence the reach test does not use:

  1. LOCAL DECLARATION — does the source file declare a symbol of that name itself? If so the
     source's reference resolves to ITS OWN declaration, and binding it to another file is
     provably wrong regardless of any import path.
  2. THE TARGET FILE'S OWN CONTENT — for a `calls`/`uses` row, does the target file declare the
     name at all? If the target file does not declare it, the binding names a symbol that is not
     there.
  3. MANUAL SOURCE SAMPLES — the rows are printed so the claim can be checked by reading the code.
"""
import sqlite3, sys, json, collections

DB, LABEL, ROOT = sys.argv[1], sys.argv[2], sys.argv[3]
sys.argv = ['x', DB, LABEL, ROOT]
g = {}
exec(open('<corpus-root>/mcp/backbencher-brain/validation/js-lane/verify_resolved.py')
     .read().split('rows = c.execute')[0], g)
c = g['c']; files = g['files']; row_source_file = g['row_source_file']
sym = g['sym']; file_path = g['file_path']; reaches = g['reaches']

# every (file, name) the store knows, for the local-declaration test
declared = collections.defaultdict(set)
for r in c.execute("""SELECT f.relative_path p, s.name n FROM brain_symbol s
                      JOIN brain_file f ON f.id = s.file_id"""):
    declared[r['p']].add(r['n'])

withdrawn, kept = [], []
for r in c.execute("""SELECT id, relationship_type t, target_symbol_id tsid, line_number ln, metadata md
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
    item = dict(src=src, tgt_file=tpath, name=tgt[0], t=r['t'], ln=r['ln'])
    (kept if ok else withdrawn).append(item)

def local_decl(x):
    return x['name'] in declared.get(x['src'], ())

def target_declares(x):
    return x['name'] in declared.get(x['tgt_file'], ())

for label, pop in (("WITHDRAWN (guard would remove)", withdrawn), ("KEPT (guard would retain)", kept)):
    n = len(pop)
    ld = [x for x in pop if local_decl(x)]
    td = [x for x in pop if not target_declares(x)]
    print(f"\n{label}: {n} rows")
    print(f"  source declares the name ITSELF (binding is provably wrong): {len(ld)}"
          f"  ({100*len(ld)/max(n,1):.1f}%)")
    print(f"  target file does NOT declare the name (names nothing):       {len(td)}"
          f"  ({100*len(td)/max(n,1):.1f}%)")
    for x in ld[:5]:
        print(f"      local decl: {x['src']}:{x['ln']} {x['name']!r} -> {x['tgt_file']}")

print("\n=== MANUAL SAMPLES from the WITHDRAWN set (verify by reading these lines)")
seen = set()
for x in withdrawn:
    key = (x['src'], x['t'])
    if key in seen: continue
    seen.add(key)
    print(f"  {x['src']}:{x['ln']}  {x['t']} {x['name']!r} -> {x['tgt_file']}")
    if len(seen) >= 6: break
