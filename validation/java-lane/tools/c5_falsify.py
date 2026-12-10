"""STEP 1 (C5 lane) — TWO FALSIFICATIONS OF DISCRIMINATOR A-PRIME.

A' says: "the source wrote `Foo.bar()`, the bound target's file declares no type
named `Foo`, and the bound owner is no ancestor of any type `Foo` denotes — so the
store's claim is inconsistent with Java scoping."

Two ways that could be WRONG, both measured here:

  HOLE-1  `Foo` is a VARIABLE, not a type. `Foo.bar()` on a variable is a normal
          instance call and need not land in a file declaring a type `Foo`.
          Java only forbids that by convention, not by grammar.

  HOLE-2  the resolution is WRONG: when it resolves `Foo` to type T and T declares
          `bar` once, does T's declaration actually match what javac says the call
          targets? If it disagrees with javac on the oracle-reachable rows, the
          resolution is not trustworthy and the fix must not rebind.

HOLE-2 is the important one: it is the oracle checking MY resolver, on rows whose
verdict I did not use to build the resolver.
"""
import json, sqlite3, collections, os, sys

OUT = '.tmp-java-lane/c5'
DB = '.tmp-java-lane/jd2/before.db'
CORPUS = '.corpus2/guava'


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


RAW = {'root': json.load(open('.tmp-java-lane/verify/cp_all.json')),
       'android': json.load(open('.tmp-java-lane/verify/cp_linesA.json'))}
M = {}
for r, d in RAW.items():
    m = collections.defaultdict(lambda: collections.defaultdict(dict))
    for k, v in d.items():
        base = k.split('$')[0]
        for ln, refs in v.items():
            for x in refs:
                m[base][ln][(x[0], x[1])] = 1
    M[r] = {k: {ln: list(vv.keys()) for ln, vv in v.items()} for k, v in m.items()}

c = sqlite3.connect('file:%s?mode=ro' % DB, uri=True, timeout=900)
c.row_factory = sqlite3.Row
LC = {}


def lines_of(rel):
    if rel not in LC:
        try:
            LC[rel] = open(os.path.join(CORPUS, rel), encoding='utf-8',
                           errors='replace').read().split('\n')
        except Exception:
            LC[rel] = []
    return LC[rel]


TYPE_KINDS = {'class', 'interface', 'enum', 'record', 'annotation'}
VALUE_KINDS = {'variable', 'property', 'constant', 'enum_member', 'method', 'constructor', 'namespace'}

by_id = {}
types = []
for r in c.execute("""select s.id,s.name,s.symbol_type,s.qualified_name,s.owner_symbol_id,
                             s.file_id,f.relative_path p
                      from brain_symbol s join brain_file f on f.id=s.file_id
                      where f.language='java'"""):
    by_id[r['id']] = dict(name=r['name'], kind=r['symbol_type'], qn=r['qualified_name'] or '',
                          file=r['p'], owner=r['owner_symbol_id'])
    if r['symbol_type'] in TYPE_KINDS:
        types.append((r['id'], r['name'], r['qualified_name'] or '', r['p']))

pkg_types = collections.defaultdict(lambda: collections.defaultdict(set))
fqn_types = collections.defaultdict(set)
file_types = collections.defaultdict(lambda: collections.defaultdict(set))
for tid, name, qn, p in types:
    pk = pkg_of(p)
    if pk:
        pkg_types[(reactor(p), pk)][name].add(tid)
    if qn:
        fqn_types[(reactor(p), qn)].add(tid)
    file_types[p][name].add(tid)

# HOLE-1 evidence: value-named symbols (non-type) per file
file_values = collections.defaultdict(lambda: collections.defaultdict(set))
for sid, v in by_id.items():
    if v['kind'] in VALUE_KINDS:
        file_values[v['file']][v['name']].add(sid)

members = collections.defaultdict(lambda: collections.defaultdict(list))
for sid, v in by_id.items():
    if v['owner']:
        members[v['owner']][v['name']].append(sid)

imports = collections.defaultdict(list)
for r in c.execute("""select f.relative_path p, i.import_path ip
                      from brain_import i join brain_file f on f.id=i.file_id
                      where f.language='java'"""):
    ip = (r['ip'] or '').strip()
    if ip:
        imports[r['p']].append(ip)

sup = collections.defaultdict(set)
for r in c.execute("""select r.source_symbol_id s, r.target_symbol_id t from brain_relationship r
                      where r.relationship_type in ('extends','implements')
                        and r.target_symbol_id is not null"""):
    sup[r['s']].add(r['t'])


def ancestry(tid, depth=12):
    seen, frontier = set(), {tid}
    for _ in range(depth):
        nxt = set()
        for t in frontier:
            for s in sup.get(t, ()):
                if s not in seen:
                    seen.add(s)
                    nxt.add(s)
        if not nxt:
            break
        frontier = nxt
    return seen


def resolve_receiver(sf, recv):
    ids = file_types.get(sf, {}).get(recv, set())
    if len(ids) == 1:
        return 'S1-same-file', sorted(ids)
    if len(ids) > 1:
        return 'S1-ambiguous', sorted(ids)
    pk = pkg_of(sf)
    if pk:
        ids = pkg_types.get((reactor(sf), pk), {}).get(recv, set())
        if len(ids) == 1:
            return 'S2-same-package', sorted(ids)
        if len(ids) > 1:
            return 'S2-ambiguous', sorted(ids)
    cand = [ip for ip in imports.get(sf, []) if ip.endswith('.' + recv)]
    if cand:
        ids = set()
        for ip in cand:
            ids |= fqn_types.get((reactor(sf), ip), set())
        return ('S3-single-import' if len(ids) == 1 else 'S3-ambiguous'), sorted(ids)
    pkgimp = [ip[:-2] for ip in imports.get(sf, []) if ip.endswith('.*')]
    ids, hits = set(), []
    for p in pkgimp:
        s = pkg_types.get((reactor(sf), p), {}).get(recv, set())
        if s:
            hits.append(p)
            ids |= s
    if len(hits) == 1 and len(ids) == 1:
        return 'S4-on-demand', sorted(ids)
    if len(hits) > 1:
        return 'S4-ambiguous', sorted(ids)
    return 'unresolved', []


ROWS = """select r.id rid, f.relative_path sf, r.line_number ln,
                 ts.name member, ts.id tsid, ts.owner_symbol_id town,
                 tf.relative_path tf, ts.qualified_name tqn,
                 json_extract(r.metadata,'$.javaCallExpression') callee
          from brain_relationship r
          join brain_symbol s on s.id=r.source_symbol_id
          join brain_file f on f.id=s.file_id
          join brain_symbol ts on ts.id=r.target_symbol_id
          join brain_file tf on tf.id=ts.file_id
          where r.project_id=? and r.target_symbol_id is not null
            and r.relationship_type='calls' and f.language='java'
            and json_extract(r.metadata,'$.javaCallExpression') like '%.%'"""

pid = c.execute("select distinct project_id from brain_file where language='java'").fetchone()[0]
c5rids = {r['rid'] for r in json.load(open(os.path.join(OUT, 'c5_rows.json')))['rows']}

stats = collections.Counter()
agree = collections.Counter()
disagree = []          # resolver picked T, javac says a different type
nonest = []

for r in c.execute(ROWS, (pid,)):
    callee = r['callee'] or ''
    dot = callee.rfind('.')
    if dot <= 0:
        continue
    recv, member = callee[:dot], callee[dot + 1:]
    if '.' in recv or not recv or not ('A' <= recv[0] <= 'Z') or not member:
        continue
    if r['tf'] == r['sf']:
        continue
    if file_types.get(r['tf'], {}).get(recv):
        continue                                    # A_false
    cls, ids = resolve_receiver(r['sf'], recv)
    if r['town']:
        inh = any(r['town'] == t or r['town'] in ancestry(t) for t in ids)
        if inh:
            stats['inherited_legal'] += 1
            continue
    stats['Aprime'] += 1
    if r['rid'] in c5rids:
        stats['aprime_c5_282'] += 1

    # HOLE-1: is `recv` a VALUE (variable/field/param) in the source file?
    if file_values.get(r['sf'], {}).get(recv):
        stats['HOLE1_recv_is_a_value_in_source_file'] += 1

    if len(ids) != 1:
        continue
    tid = ids[0]
    cands = members[tid].get(member, [])
    if len(cands) != 1:
        continue
    stats['rebindable'] += 1
    if r['rid'] in c5rids:
        stats['rebindable_c5_282'] += 1

    # HOLE-2: does the resolver's choice match javac?
    cp = M[reactor(r['sf'])]
    f = fqn(r['sf'])
    per = cp.get(f, {}).get(str(r['ln'])) if f else None
    hits = [(x[0], x[1]) for x in per if x[1] == member] if per else []
    if not hits:
        stats['rebindable_no_oracle'] += 1
        continue
    javac_owners = {x[0].split('$')[0] for x in hits}
    my_file = by_id[tid]['file']
    my_fqn = fqn(my_file)
    ok = any(my_fqn == o for o in javac_owners)
    if ok:
        stats['HOLE2_resolver_AGREES_with_javac'] += 1
        agree[(cls, r['rid'] in c5rids)] += 1
    else:
        stats['HOLE2_resolver_DISAGREES_with_javac'] += 1
        if len(disagree) < 12:
            disagree.append(dict(sf=r['sf'], ln=r['ln'], recv=recv, member=member,
                                 mine=my_fqn, javac=sorted(javac_owners), tf=r['tf'], cls=cls))

print('== A-prime population ==')
for k in ('Aprime', 'aprime_c5_282', 'inherited_legal', 'rebindable', 'rebindable_c5_282',
          'rebindable_no_oracle'):
    print(f'  {k:38s} {stats[k]:7d}')

print('\n== HOLE-1: receiver is also a VALUE name in the source file ==')
print(f"  {stats['HOLE1_recv_is_a_value_in_source_file']} of {stats['Aprime']} A-prime rows")
print('  (a row here is not a contradiction by grammar alone)')

print('\n== HOLE-2: my resolver vs javac, on rebindable rows the oracle reaches ==')
print(f"  AGREES   : {stats['HOLE2_resolver_AGREES_with_javac']}")
print(f"  DISAGREES: {stats['HOLE2_resolver_DISAGREES_with_javac']}")
for d in disagree:
    print('  X', d)

json.dump(dict(stats=dict(stats), disagree=disagree),
          open(os.path.join(OUT, 'c5_falsify.json'), 'w'), indent=1)
print('\nwrote', os.path.join(OUT, 'c5_falsify.json'))
