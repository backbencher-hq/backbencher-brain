"""STEP 1 (C5 lane): resolve `Foo.bar()` to its declaring type using JAVA SCOPING
EVIDENCE ONLY, and measure whether that resolution is provably correct.

WHAT C5 IS. The store bound `bar` to a symbol whose FILE declares no type named
`Foo`, while the source wrote `Foo.bar()`. JLS 6.5.5 scopes the qualifier `Foo`
to a type declaration, so which type `Foo` denotes is decided by Java's own
scoping rules, not by preference.

RESOLUTION ORDER (all authoritative, none inferential):
  S1  a type `Foo` declared in the SOURCE FILE itself
  S2  a type `Foo` in the source file's own PACKAGE (JLS 6.5.5.5)
  S3  a single-type import `import a.b.Foo;` (JLS 7.5.1)
  S4  an on-demand import `import a.b.*;` whose package declares `Foo`

REACTOR SCOPING. guava declares com.google.common.util.concurrent.ListenableFutureTask
in BOTH guava/src and android/guava/src. A project-wide lookup sees two candidates and
calls every such receiver ambiguous. The source compiled against ONE reactor — the same
build fact the shipped static-receiver guard needed (3,975 vs 20 rows).

The javac constant-pool oracle supplies the VERDICT only. It never decides a resolution.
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


# ---------- oracle (VERDICT only) ----------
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


# ONLY real type declarations. 'type' is a GENERIC TYPE PARAMETER (`V`), and including
# it made every `Foo.bar()` whose file had a `<V>` look like it declared `Foo`.
TYPE_KINDS = {'class', 'interface', 'enum', 'record', 'annotation'}

by_id = {}
types = []           # (id, simple, qualified, file, reactor)
for r in c.execute("""select s.id,s.name,s.symbol_type,s.qualified_name,s.owner_symbol_id,f.relative_path p
                      from brain_symbol s join brain_file f on f.id=s.file_id
                      where f.language='java'"""):
    by_id[r['id']] = dict(name=r['name'], kind=r['symbol_type'],
                          qn=r['qualified_name'] or '', file=r['p'],
                          owner=r['owner_symbol_id'])
    if r['symbol_type'] in TYPE_KINDS:
        types.append((r['id'], r['name'], r['qualified_name'] or '', r['p']))

# (reactor, package, simple) -> ids  and  (reactor, qualified) -> ids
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


def resolve_receiver(sf, recv):
    """Return (class, [type ids]) — the type the source's `Foo` MUST denote."""
    # S1 — declared in the source file itself
    ids = file_types.get(sf, {}).get(recv, set())
    if len(ids) == 1:
        return 'S1-same-file', sorted(ids)
    if len(ids) > 1:
        return 'S1-ambiguous', sorted(ids)
    # S2 — own package
    pk = pkg_of(sf)
    if pk:
        ids = pkg_types.get((reactor(sf), pk), {}).get(recv, set())
        if len(ids) == 1:
            return 'S2-same-package', sorted(ids)
        if len(ids) > 1:
            return 'S2-ambiguous', sorted(ids)
    # S3 — single-type import of exactly this type
    cand = [ip for ip in imports.get(sf, []) if ip.endswith('.' + recv)]
    if cand:
        ids = set()
        for ip in cand:
            ids |= fqn_types.get((reactor(sf), ip), set())
        return ('S3-single-import' if len(ids) == 1 else 'S3-ambiguous'), sorted(ids)
    # S4 — on-demand import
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
                 ts.name member, tf.relative_path tf, ts.id tsid, ts.qualified_name tqn,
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

res = collections.Counter()
oracle_by = collections.Counter()
act = []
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
    # A — the bound file declares no type named the receiver => contradiction
    if file_types.get(r['tf'], {}).get(recv):
        res['A_false'] += 1
        continue
    res['A_true'] += 1

    cls, ids = resolve_receiver(r['sf'], recv)
    res['resolve:' + cls] += 1

    cp = M[reactor(r['sf'])]
    f = fqn(r['sf'])
    per = cp.get(f, {}).get(str(r['ln'])) if f else None
    hits = [(x[0], x[1]) for x in per if x[1] == r['member']] if per else []
    if not hits:
        verdict = 'no-oracle'
    else:
        tfq = fqn(r['tf'])
        owners = {x[0] for x in hits}
        verdict = 'OK' if any(tfq and (tfq == o or tfq.startswith(o + '.') or o.startswith(tfq + '.'))
                              for o in owners) else 'WRONG'
    oracle_by[(cls, verdict)] += 1

    if cls not in ('S1-same-file', 'S2-same-package', 'S3-single-import', 'S4-on-demand'):
        continue
    if len(ids) != 1:
        continue
    tid = ids[0]
    cands = members[tid].get(member, [])
    act.append(dict(rid=r['rid'], sf=r['sf'], ln=r['ln'], member=member, recv=recv,
                    tf=r['tf'], verdict=verdict, resolve=cls, tid=tid,
                    cands=len(cands), can_rebind=len(cands) == 1,
                    target=cands[0] if len(cands) == 1 else None))

print('== A over the store: static-type receiver, cross-file ==')
print(f"  {'A_true (contradiction)':28s} {res['A_true']:7d}")
print(f"  {'A_false (bound file has it)':28s} {res['A_false']:7d}")

print('\n== how A_true resolves by Java scoping ==')
for k, v in sorted(res.items()):
    if k.startswith('resolve:'):
        print(f'  {k[10:]:22s} {v:7d}')

print('\n== oracle verdict by resolution class (oracle reach only) ==')
for (cls, v), n in sorted(oracle_by.items()):
    print(f'  {cls:20s} {v:10s} {n:6d}')

print('\n== WOULD-ACT population ==')
print('  A_true and uniquely resolved to one type :', len(act))
print('  ... receiver type declares member ONCE (REBIND) :', sum(1 for a in act if a['can_rebind']))
print('  ... zero or N>1 declarations (REFUSE)           :', sum(1 for a in act if not a['can_rebind']))
print('  oracle verdicts, all would-act :', dict(collections.Counter(a['verdict'] for a in act)))
print('  oracle verdicts, rebindable    :', dict(collections.Counter(a['verdict'] for a in act if a['can_rebind'])))

json.dump(dict(res=dict(res), oracle_by={f'{k[0]}|{k[1]}': v for k, v in oracle_by.items()},
               act=act), open(os.path.join(OUT, 'c5_resolve.json'), 'w'), indent=1)
print('\nwrote', os.path.join(OUT, 'c5_resolve.json'))
