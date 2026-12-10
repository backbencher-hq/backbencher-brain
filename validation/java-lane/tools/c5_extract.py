"""STEP 1 (C5 lane): extract every C5 row with the evidence needed to bucket it.

C5 = static receiver `Foo.m()`, javac says the owner is some type, the store bound
to a DIFFERENT file's `Foo`, verdict WRONG (nested-class oracle false positives
removed exactly as cause_table.py does).

The verdict still comes from the javac constant-pool oracle. The store supplies
the CLAIM only. Nothing here is a fix; this is the classification commit.

Output: .tmp-java-lane/c5/c5_rows.json  — one record per row with
  sf, ln, member, tf (bound target file), bound owner path/name, javac owners,
  receiver text, javaCallExpression, source line.
"""
import sqlite3, json, collections, os, sys

sys.path.insert(0, 'validation/java-lane/tools')
from receiver_extract import receiver_of, classify_receiver

DB = '.tmp-java-lane/jd2/before.db'
CORPUS = '.corpus2/guava'
OUT = '.tmp-java-lane/c5'
os.makedirs(OUT, exist_ok=True)


def fqn(rel):
    s = rel[:-5] if rel.endswith('.java') else rel
    p = s.split('/')
    try:
        i = len(p) - 1 - p[::-1].index('com')
    except ValueError:
        return None
    return '.'.join(p[i:])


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


OWN = {}
for r in c.execute('select id,name,owner_symbol_id,file_id,symbol_type from brain_symbol'):
    OWN[r['id']] = (r['name'], r['owner_symbol_id'], r['file_id'], r['symbol_type'])


def chain_names(sid):
    out, cur, n = [], sid, 0
    while cur and n < 20:
        v = OWN.get(cur)
        if not v:
            break
        out.append(v[0])
        cur = v[1]
        n += 1
    return out


def chain_path(sid):
    out, cur, n = [], sid, 0
    while cur and n < 20:
        v = OWN.get(cur)
        if not v:
            break
        out.append(v[0])
        cur = v[1]
        n += 1
    return out


QW = """select r.id rid, r.relationship_type t, r.line_number ln, f.relative_path sf,
 ts.name tn, tf.relative_path tf, ts.qualified_name tqn, ts.id tsid,
 ts.owner_symbol_id town, ts.symbol_type tkind,
 json_extract(r.metadata,'$.javaCallExpression') callee,
 json_extract(r.metadata,'$.bindingBasis') basis
 from brain_relationship r
 join brain_symbol s  on s.id  = r.source_symbol_id
 join brain_file   f  on f.id  = s.file_id
 join brain_symbol ts on ts.id = r.target_symbol_id
 join brain_file   tf on tf.id = ts.file_id
 where r.target_symbol_id is not null and f.language='java'"""

rows = []
counter = collections.Counter()
for r in c.execute(QW):
    if r['t'] == 'contains':
        continue
    cp = M[reactor(r['sf'])]
    f = fqn(r['sf'])
    if f is None or f not in cp:
        continue
    per = cp[f].get(str(r['ln']))
    if per is None:
        continue
    hits = [(x[0], x[1]) for x in per if x[1] == r['tn']]
    if not hits:
        continue
    tf = fqn(r['tf'])
    owners = {x[0] for x in hits}
    is_ok = bool(tf) and any(tf == o or tf.startswith(o + '.') or o.startswith(tf + '.')
                             for o in owners)
    is_fp = False
    if not is_ok:
        cand = [o for o in owners if '$' in o and o.split('$')[0] == tf]
        if cand:
            nested = cand[0].split('$', 1)[1]
            qn = r['tqn'] or ''
            names = set(chain_names(r['tsid']))
            if (nested in names or ('.' + nested + '.') in qn or qn.endswith('.' + nested)):
                is_fp = True

    recv, fluent = receiver_of(lines_of(r['sf']), r['ln'], r['tn'])
    m = classify_receiver(recv, fluent)
    place = 'same-file' if r['tf'] == r['sf'] else 'cross-file'
    # C5 requires static-type receiver AND cross-file binding. Anything else is a
    # different cause (C4 is the same-file twin) and is not this lane's population.
    if m != 'static-type' or place != 'cross-file':
        continue
    counter['static_crossfile'] += 1
    if is_ok:
        counter['ok'] += 1
        continue
    if is_fp:
        counter['oracle_fp'] += 1
        continue
    counter['wrong_c5'] += 1
    src = lines_of(r['sf'])
    rows.append(dict(
        rid=r['rid'], sf=r['sf'], ln=r['ln'], member=r['tn'], tf=r['tf'],
        tqn=r['tqn'], tkind=r['tkind'],
        bound_owner_chain=chain_path(r['town']) if r['town'] else [],
        bound_owner_file=OWN.get(r['town'], (None, None, None, None))[2] if r['town'] else None,
        javac_owners=sorted(owners), recv=recv, callee=r['callee'], basis=r['basis'],
        src=(src[r['ln'] - 1].strip() if 0 < r['ln'] <= len(src) else ''),
    ))

json.dump(dict(counter=dict(counter), rows=rows), open(os.path.join(OUT, 'c5_rows.json'), 'w'), indent=1)
print('counter:', dict(counter))
print('C5 rows:', len(rows))
for x in rows[:8]:
    print('---')
    print(' ', x['sf'], x['ln'], x['member'])
    print('  bound  ->', x['tf'])
    print('  javac  ->', x['javac_owners'])
    print('  callee ->', x['callee'], '| recv', x['recv'])
    print('  src    ->', x['src'][:150])
