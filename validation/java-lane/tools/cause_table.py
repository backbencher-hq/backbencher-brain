"""STEP 1 (canonical): cause table over the whole wrong population, with the
oracle's nested-class blind spot removed.

WHY THIS FILE EXISTS
--------------------
The shipped `ship-oracle.py` compares the target symbol's FILE fqn against the
javac constant-pool OWNER fqn. A method declared in a nested class has owner
`Outer$Nested`, and no file fqn can ever equal that, so every call into a
nested class is scored WRONG regardless of where the store bound it. Those rows
are an instrument defect, not a store defect. They are separated here using the
store's OWNER CHAIN only to locate the CLAIM; the VERDICT still comes from the
javac constant-pool owner.

Verdicts:
  OK            javac owner agrees with the bound symbol's file
  ORACLE-FP     javac names a nested class, and the bound symbol really is a
                member of that nested class -> the binding is right, the
                comparison was wrong
  WRONG         everything else
"""

import sqlite3, json, collections, os, sys
sys.path.insert(0, 'validation/java-lane/tools')
from receiver_extract import receiver_of, classify_receiver

DB = '.tmp-java-lane/jd2/before.db'
CORPUS = '.corpus2/guava'
OUT = '.tmp-java-lane/jd2'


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

_lc = {}


def lines_of(rel):
    if rel not in _lc:
        try:
            _lc[rel] = open(os.path.join(CORPUS, rel), encoding='utf-8',
                            errors='replace').read().split('\n')
        except Exception:
            _lc[rel] = []
    return _lc[rel]


# owner chain, used ONLY to locate the claim, never to decide the verdict
own = {}
for r in c.execute('select id,name,owner_symbol_id from brain_symbol'):
    own[r['id']] = (r['name'], r['owner_symbol_id'])


def chain_names(sid):
    out, cur, n = [], sid, 0
    while cur and n < 20:
        v = own.get(cur)
        if not v:
            break
        out.append(v[0])
        cur = v[1]
        n += 1
    return out


NAMES = {
    'C1': 'untyped method-call / fluent receiver -> bound to same-file namesake',
    'C2': 'untyped dotted receiver a.b.m() -> bound to same-file namesake',
    'C3': 'untyped local / param / field receiver -> bound to same-file namesake',
    'C4': "static receiver Foo.m(): member is NOT owned by Foo, bound in-file",
    'C5': "static receiver Foo.m(): bound to a DIFFERENT file's Foo",
    'C6': 'unnamed / expression receiver -> defaulted binding',
    'C7': 'this.m(): inherited member bound to the in-file declaration',
    'C8': 'super.m(): residual after the shipped super guard',
    'C9': 'unqualified m(): bound to a namesake in the same file',
}


def cause_of(m, place):
    if m in ('method-call-chain', 'fluent-chain'):
        return 'C1'
    if m == 'dotted-chain':
        return 'C2'
    if m == 'simple-local':
        return 'C3'
    if m == 'static-type':
        return 'C4' if place == 'same-file' else 'C5'
    if m == 'unqualified':
        return 'C9'
    if m == 'this.':
        return 'C7'
    if m == 'super.':
        return 'C8'
    return 'C6'


QW = """select r.relationship_type t, r.line_number ln, f.relative_path sf,
 ts.name tn, tf.relative_path tf, ts.qualified_name tqn, ts.id tsid
 from brain_relationship r
 join brain_symbol s  on s.id  = r.source_symbol_id
 join brain_file   f  on f.id  = s.file_id
 join brain_symbol ts on ts.id = r.target_symbol_id
 join brain_file   tf on tf.id = ts.file_id
 where r.target_symbol_id is not null and f.language='java'"""

comp = ok_n = fp_n = wrong_n = 0
cw = collections.Counter()
ctx = collections.Counter()
by_cause_total = collections.Counter()
examples = collections.defaultdict(list)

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
    cz = cause_of(m, place)

    comp += 1
    by_cause_total[cz] += 1
    if is_ok:
        ok_n += 1
    elif is_fp:
        fp_n += 1
    else:
        wrong_n += 1
        cw[cz] += 1
        ctx[cz] += 1
        if len(examples[cz]) < 3:
            examples[cz].append(dict(
                sf=r['sf'], ln=r['ln'], tn=r['tn'], tf=r['tf'],
                own=sorted(owners), recv=recv,
                src=lines_of(r['sf'])[r['ln'] - 1].strip()[:170]))

out = dict(
    compared=comp,
    ok=ok_n,
    wrong_raw=comp - ok_n,
    wrong_raw_pct=round(100 * (comp - ok_n) / comp, 2),
    oracle_false_positive=fp_n,
    wrong_corrected=wrong_n,
    wrong_corrected_pct=round(100 * wrong_n / comp, 2),
    causes=[dict(id=cz, name=NAMES[cz], wrong=cw[cz],
                 share=round(100 * cw[cz] / wrong_n, 2),
                 of_bucket_pct=round(100 * cw[cz] / by_cause_total[cz], 2),
                 bucket_total=by_cause_total[cz])
            for cz, _ in cw.most_common()],
    examples={k: v for k, v in examples.items()},
)
json.dump(out, open(os.path.join(OUT, 'cause_final.json'), 'w'), indent=1)

print(f"compared                 : {comp}")
print(f"OK                       : {ok_n}")
print(f"WRONG as shipped         : {comp-ok_n}  ({100*(comp-ok_n)/comp:.2f}%)")
print(f"  of which oracle false-positive (nested class) : {fp_n}")
print(f"WRONG corrected          : {wrong_n}  ({100*wrong_n/comp:.2f}%)")
print()
print(f"{'id':4s} {'WRONG':>6s} {'share':>6s}  {'of bucket':>9s}  cause")
print('-' * 96)
for cz, n in cw.most_common():
    print(f"{cz:4s} {n:6d} {100*n/wrong_n:5.1f}%  {100*n/by_cause_total[cz]:8.1f}%  {NAMES[cz]}")
print('-' * 96)
print(f"{'':4s} {wrong_n:6d}")
