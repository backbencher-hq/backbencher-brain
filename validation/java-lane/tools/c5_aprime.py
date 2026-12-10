"""STEP 1 (C5 lane) — CLOSING THE HOLE IN DISCRIMINATOR A.

A says: "the bound target's FILE declares no type named the receiver, so the store
is inconsistent with the source's own `Foo.bar()`."

That is only a contradiction if `Foo.bar()` must resolve to `Foo`'s OWN declaration.
It need not: Java heritage means `B.m()` is legal when `A` declares `m` and `B extends A`
(JLS 8.4.8 / 15.12.3 inheritance). If the store bound `m` to `A.m` while the source
wrote `B.m()`, that is a legitimate binding — and A would wrongly flag it.

So A must be tightened to:

  A'  the bound file declares no type named the receiver
      AND the bound symbol's OWNER TYPE is not a supertype of any type `Foo` denotes
      AND the receiver type is not among the bound symbol's declaring type family

Only then is the binding provably inconsistent with the source.

Also measured here: the STORE-WIDE cost of the naive A, so the numbers are honest
about how much of A would have been wrong to act on.
"""
import json, sqlite3, collections, os, sys

OUT = '.tmp-java-lane/c5'
DB = '.tmp-java-lane/jd2/before.db'
CORPUS = '.corpus2/guava'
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

by_id = {}
types = []
for r in c.execute("""select s.id,s.name,s.symbol_type,s.qualified_name,s.owner_symbol_id,
                             s.file_id, f.relative_path p
                      from brain_symbol s join brain_file f on f.id=s.file_id
                      where f.language='java'"""):
    by_id[r['id']] = dict(name=r['name'], kind=r['symbol_type'], qn=r['qualified_name'] or '',
                          file=r['p'], owner=r['owner_symbol_id'], file_id=r['file_id'])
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

# ---- heritage: type id -> set(supertype type ids) ----
sup = collections.defaultdict(set)
for r in c.execute("""select r.source_symbol_id s, r.target_symbol_id t
                      from brain_relationship r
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

stats = collections.Counter()
oracle_by = collections.Counter()
examples_inherited = []
rows = []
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
        stats['A_false'] += 1
        continue
    stats['A_true'] += 1

    # heritage escape: is the bound symbol's owner type an ancestor of the receiver type?
    cls, ids = resolve_receiver(r['sf'], r['recv_placeholder'] if False else recv)
    inherited = False
    if r['town']:
        for tid in ids:
            if r['town'] == tid or r['town'] in ancestry(tid):
                inherited = True
                break
    if inherited:
        stats['A_true_but_INHERITED_legal'] += 1
        if len(examples_inherited) < 6:
            examples_inherited.append((r['sf'], r['ln'], recv, member, r['tf']))
        continue
    stats['A_prime_true'] += 1

    cp = M[reactor(r['sf'])]
    f = fqn(r['sf'])
    per = cp.get(f, {}).get(str(r['ln'])) if f else None
    hits = [(x[0], x[1]) for x in per if x[1] == member] if per else []
    if not hits:
        verdict = 'no-oracle'
    else:
        tfq = fqn(r['tf'])
        owners = {x[0] for x in hits}
        verdict = 'OK' if any(tfq and (tfq == o or tfq.startswith(o + '.') or o.startswith(tfq + '.'))
                              for o in owners) else 'WRONG'
    oracle_by[verdict] += 1
    rows.append(dict(rid=r['rid'], sf=r['sf'], ln=r['ln'], member=member, recv=recv,
                     tf=r['tf'], town=r['town'], verdict=verdict, resolve=cls, ids=ids))

print('== A vs A-prime over the store (static-type receiver, cross-file) ==')
for k in ('A_true', 'A_false', 'A_true_but_INHERITED_legal', 'A_prime_true'):
    print(f'  {k:32s} {stats[k]:7d}')
print('\n== examples A dropped as legal inheritance ==')
for e in examples_inherited:
    print('  ', e)
print('\n== oracle verdicts on A-prime ==')
for k, v in oracle_by.items():
    print(f'  {k:10s} {v:7d}')
json.dump(dict(stats=dict(stats), oracle=dict(oracle_by), rows=rows),
          open(os.path.join(OUT, 'c5_aprime.json'), 'w'), indent=1)
print('\nwrote', os.path.join(OUT, 'c5_aprime.json'))
