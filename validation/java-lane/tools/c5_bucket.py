"""STEP 1 (C5 lane): bucket the 282 by candidate discriminators.

Every bucket is computed from data a FIX could legitimately use — file paths,
source roots, the store's own declaration graph, imports — EXCEPT the javac
oracle, which appears only as the VERDICT / ground truth for scoring a bucket's
purity. Nothing here is a proposed implementation.

Discriminators tested:
  D1 overlay      the bound target lives in a GWT overlay / android reactor while
                  the source does not (source root mismatch)
  D2 declares?    does the BOUND target's owning type declare `member` at all?
  D3 import-reach does the source file import, or could it import, the receiver
                  type's declaring file?
  D4 same-package does the javaCallExpression receiver resolve to exactly one
                  type in the source's own reactor+package?
  D5 receiver-vs-bound-name  is the bound owner type's SIMPLE NAME == receiver?
"""
import json, sqlite3, collections, os, re, sys

OUT = '.tmp-java-lane/c5'
DB = '.tmp-java-lane/jd2/before.db'
CORPUS = '.corpus2/guava'
rows = json.load(open(os.path.join(OUT, 'c5_rows.json')))['rows']

c = sqlite3.connect('file:%s?mode=ro' % DB, uri=True, timeout=900)
c.row_factory = sqlite3.Row

# ---- source roots present in this corpus -------------------------------------
ROOTS = ['android/guava/src/', 'guava/src/', 'guava-gwt/src-super/', 'guava-gwt/src/',
         'guava-testlib/src/', 'guava-tests/']


def root_of(p):
    for r in ROOTS:
        if p.startswith(r):
            return r.rstrip('/')
    return p.split('/')[0]


def fqn(rel):
    s = rel[:-5] if rel.endswith('.java') else rel
    p = s.split('/')
    try:
        i = len(p) - 1 - p[::-1].index('com')
    except ValueError:
        return None
    return '.'.join(p[i:])


def pkg_of(rel):
    f = fqn(rel)
    return f.rsplit('.', 1)[0] if f and '.' in f else None


def reactor(p):
    return 'android' if p.startswith('android/') else 'root'


# ---- declaration graph: (file, simple name) -> symbol ids --------------------
by_file_name = collections.defaultdict(list)
by_id = {}
for r in c.execute("""select s.id,s.name,s.symbol_type,s.owner_symbol_id,s.file_id,f.relative_path p
                      from brain_symbol s join brain_file f on f.id=s.file_id
                      where f.language='java'"""):
    by_id[r['id']] = dict(name=r['name'], kind=r['symbol_type'],
                          owner=r['owner_symbol_id'], file=r['p'])
    by_file_name[(r['p'], r['name'])].append(r['id'])

# members declared by each owner type id: owner id -> {name: [ids]}
members = collections.defaultdict(lambda: collections.defaultdict(list))
for sid, v in by_id.items():
    if v['owner']:
        members[v['owner']][v['name']].append(sid)

# type declarations: (reactor, package, name) -> ids
TYPE_KINDS = {'class', 'interface', 'enum', 'record', 'annotation', 'type'}
type_by_key = collections.defaultdict(set)
fqn_to_files = collections.defaultdict(list)
for sid, v in by_id.items():
    if v['kind'] in TYPE_KINDS:
        p = fqn(v['file'])
        if p:
            fqn_to_files[p].append(v['file'])
        pk = pkg_of(v['file'])
        if pk:
            type_by_key[(reactor(v['file']), pk, v['name'])].add(sid)

# imports: file -> set(import_path / imported simple name)
imports = collections.defaultdict(set)
for r in c.execute("""select f.relative_path p, i.import_path ip, i.imported_name n
                      from brain_import i join brain_file f on f.id=i.file_id
                      where f.language='java'"""):
    imports[r['p']].add((r['ip'], r['n']))

print('C5 rows:', len(rows))
buckets = collections.Counter()
detail = []

for x in rows:
    sf, tf, member, recv = x['sf'], x['tf'], x['member'], x['recv']
    jowner = x['javac_owners'][0] if x['javac_owners'] else None
    jsimple = jowner.split('.')[-1].split('$')[-1] if jowner else None
    jpkg = jowner.rsplit('.', 1)[0] if jowner and '.' in jowner else None
    jbase = jowner.split('$')[0] if jowner else None

    src_root, tgt_root = root_of(sf), root_of(tf)
    # D1 — source root mismatch (overlay / other reactor)
    d1_overlay = (tgt_root != src_root)

    # D2 — does the BOUND target's declaring type declare `member`?
    #      the bound symbol's owner chain root, and also "any type in the bound file"
    bound_owner_types = set()
    cur = x.get('_town')
    # walk owner chain of the bound symbol from the store
    # (recompute from by_id via rid -> target id is in bound_owner_chain names only,
    #  so use the file instead: any type declared in the bound file)
    for sid in by_file_name.get((tf, recv), []):
        bound_owner_types.add(sid)
    # what the bound symbol's owner type declares
    # bound symbol id is not in the json; re-query lazily below
    d2_target_file_declares = bool(by_file_name.get((tf, member)))
    # does the file of the bound target even declare a type named `recv`?
    d2b_bound_file_has_recv_type = bool(by_file_name.get((tf, recv)))

    # D3 — the correct type's declaring file, import-reachable from source?
    correct_files = fqn_to_files.get(jbase or '', [])
    d3_correct_file_exists = bool(correct_files)
    d3_import_reachable = False
    if correct_files:
        same_pkg = any(pkg_of(f) == pkg_of(sf) for f in correct_files)
        imported = any((ip == jbase) or (n == jsimple and ip.endswith('.' + jsimple))
                       for (ip, n) in imports.get(sf, set()) for _ in [0])
        # import_path may be the FQN of the type OR the package
        imp = any(ip == jbase or ip == jpkg or (n == jsimple) for (ip, n) in imports.get(sf, set()))
        d3_import_reachable = same_pkg or imp

    # D4 — receiver resolves to exactly one type in source's own package
    tids_pkg = type_by_key.get((reactor(sf), pkg_of(sf) or '', recv), set())
    d4_local_unique = len(tids_pkg) == 1

    detail.append(dict(
        rid=x['rid'], sf=sf, ln=x['ln'], member=member, recv=recv, tf=tf,
        src_root=src_root, tgt_root=tgt_root,
        jowner=jowner, jsimple=jsimple, jpkg=jpkg, jbase=jbase,
        d1_overlay=d1_overlay,
        d2_target_file_declares_member=d2_target_file_declares,
        d2b_bound_file_has_recv_type=d2b_bound_file_has_recv_type,
        d3_correct_file_exists=d3_correct_file_exists,
        d3_import_reachable=d3_import_reachable,
        d4_local_unique=d4_local_unique,
        src=x['src'], callee=x['callee'],
    ))
    buckets[(src_root, tgt_root)] += 1

json.dump(detail, open(os.path.join(OUT, 'c5_detail.json'), 'w'), indent=1)

print('\n== source root -> bound target root ==')
for k, v in buckets.most_common():
    print(f'  {k[0]:28s} -> {k[1]:28s} {v:5d}')

def xt(key):
    n = sum(1 for d in detail if d[key])
    print(f'  {key:42s} {n:5d}  ({100*n/len(detail):5.1f}%)')

print('\n== candidate discriminators (on all 282) ==')
for k in ('d1_overlay', 'd2_target_file_declares_member', 'd2b_bound_file_has_recv_type',
          'd3_correct_file_exists', 'd3_import_reachable', 'd4_local_unique'):
    xt(k)

print('\n== D2: does the bound file declare the member AT ALL? ==')
print('  file declares member name somewhere :', sum(1 for d in detail if d['d2_target_file_declares_member']))
print('  file does NOT declare member name   :', sum(1 for d in detail if not d['d2_target_file_declares_member']))

print('\n== receiver vs javac owner simple name ==')
same = sum(1 for d in detail if d['jsimple'] == d['recv'])
print(f'  javac owner simple name == receiver : {same}/{len(detail)}')
print('\n== javac owner is JDK (java./javax.) :',
      sum(1 for d in detail if d['jowner'] and (d['jowner'].startswith('java.') or d['jowner'].startswith('javax.'))))
print('== javac owner base file exists in corpus :',
      sum(1 for d in detail if d['jbase'] in fqn_to_files))
