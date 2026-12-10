"""STEP 1 (C5 lane): STORE-WIDE reach of discriminator A.

The oracle cell covers 1,416 of the static-type/cross-file rows. A guard acts on
the store, so the discriminator has to be measured on ALL of them. The oracle is
again only the verdict; the predicate below uses nothing but paths and the
store's own declaration graph.

  A  "the source wrote `Foo.bar()` and the bound target's FILE declares no type
      whose simple name is `Foo`"

Computed for every java `calls` row with a dotted callee whose receiver is a
bare capitalised name, project-wide. Also records the fix's candidate: rows where
the source file explicitly imports `Foo` (single-type import), which names the
declaring file outright.
"""
import json, sqlite3, collections, os, sys

OUT = '.tmp-java-lane/c5'
DB = '.tmp-java-lane/jd2/before.db'
os.makedirs(OUT, exist_ok=True)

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


c = sqlite3.connect('file:%s?mode=ro' % DB, uri=True, timeout=900)
c.row_factory = sqlite3.Row

TYPE_KINDS = {'class', 'interface', 'enum', 'record', 'annotation', 'type'}

by_file_name = collections.defaultdict(set)     # (file, simple name) -> type ids
by_id = {}
for r in c.execute("""select s.id,s.name,s.symbol_type,s.owner_symbol_id,f.relative_path p
                      from brain_symbol s join brain_file f on f.id=s.file_id
                      where f.language='java'"""):
    by_id[r['id']] = dict(name=r['name'], kind=r['symbol_type'], owner=r['owner_symbol_id'], file=r['p'])
    if r['symbol_type'] in TYPE_KINDS:
        by_file_name[(r['p'], r['name'])].add(r['id'])

fqn_to_type_ids = collections.defaultdict(set)
for sid, v in by_id.items():
    if v['kind'] in TYPE_KINDS:
        p = fqn(v['file'])
        if p:
            fqn_to_type_ids[p].add(sid)

# members: owner id -> name -> [ids]
members = collections.defaultdict(lambda: collections.defaultdict(list))
for sid, v in by_id.items():
    if v['owner']:
        members[v['owner']][v['name']].append(sid)

# imports: source file -> [(import_path, imported_name)] single-type / package
imports = collections.defaultdict(list)
for r in c.execute("""select f.relative_path p, i.import_path ip, i.imported_name n,
                             i.import_type it
                      from brain_import i join brain_file f on f.id=i.file_id
                      where f.language='java'"""):
    imports[r['p']].append((r['ip'] or '', r['n'] or '', r['it'] or ''))

ROWS = """select r.id rid, f.relative_path sf, r.line_number ln,
                 ts.name member, tf.relative_path tf, ts.id tsid,
                 json_extract(r.metadata,'$.javaCallExpression') callee,
                 json_extract(r.metadata,'$.bindingPolicy') pol
          from brain_relationship r
          join brain_symbol s on s.id=r.source_symbol_id
          join brain_file f on f.id=s.file_id
          join brain_symbol ts on ts.id=r.target_symbol_id
          join brain_file tf on tf.id=ts.file_id
          where r.project_id=? and r.target_symbol_id is not null
            and r.relationship_type='calls' and f.language='java'
            and json_extract(r.metadata,'$.javaCallExpression') like '%.%'"""

pids = [r['project_id'] for r in c.execute("select distinct project_id from brain_file where language='java'")]
print('project ids:', pids)
pid = pids[0]

buckets = collections.Counter()
examples = collections.defaultdict(list)
total = 0
sel = []

for r in c.execute(ROWS, (pid,)):
    total += 1
    callee = r['callee'] or ''
    dot = callee.rfind('.')
    if dot <= 0:
        continue
    recv = callee[:dot]
    member = callee[dot + 1:]
    # P1 — bare capitalised receiver
    if '.' in recv or not recv:
        continue
    if not ('A' <= recv[0] <= 'Z'):
        continue
    if not member:
        continue
    # P2 — cross-file binding
    if r['tf'] == r['sf']:
        buckets['same-file'] += 1
        continue
    # A — bound file declares no type named the receiver
    if by_file_name.get((r['tf'], recv)):
        buckets['A_false (bound file DOES declare recv type)'] += 1
        continue
    buckets['A_true (violation)'] += 1

    # candidate fix evidence: explicit single-type import of recv
    imp_hit = None
    for (ip, n, it) in imports.get(r['sf'], []):
        if n == recv and ip.endswith('.' + recv) and it in ('named', 'single', 'default'):
            imp_hit = ip
            break
    if imp_hit is None:
        for (ip, n, it) in imports.get(r['sf'], []):
            if ip == recv or n == recv:
                imp_hit = ip
                break
    recv_type_ids = fqn_to_type_ids.get(imp_hit or '', set())
    sel.append(dict(rid=r['rid'], sf=r['sf'], ln=r['ln'], member=member, recv=recv,
                    tf=r['tf'], tsid=r['tsid'], callee=callee,
                    import_fqn=imp_hit, import_types=len(recv_type_ids),
                    import_type_ids=sorted(recv_type_ids)))

print('dotted-callee calls scanned:', total)
for k, v in buckets.most_common():
    print(f'  {k:46s} {v:8d}')

print('\nof the A-true violations:')
imp = sum(1 for s in sel if s['import_fqn'])
one = sum(1 for s in sel if s['import_types'] == 1)
decl = sum(1 for s in sel if s['import_types'] == 1 and any(
    s['member'] in members[t] for t in s['import_type_ids']))
print('  total                    :', len(sel))
print('  explicit import of recv  :', imp)
print('  import resolves to 1 type:', one)
print('  that type declares member:', decl)
json.dump(dict(scanned=total, buckets=dict(buckets), violations=sel),
          open(os.path.join(OUT, 'c5_storewide.json'), 'w'), indent=1)
print('\nwrote', os.path.join(OUT, 'c5_storewide.json'))
