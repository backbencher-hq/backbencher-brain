"""Oracle before/after for the C5 guard, run against an arbitrary store.

The oracle is the javac constant-pool owner. It is computed from the CORPUS, never
from brain_symbol, so it can fail — that is the point. Any row whose source class
compiled and whose line has a constant-pool entry is compared.

Usage: python3 validation/java-lane/tools/c5_oracle_cmp.py <db>
Prints verdicts and, crucially, the per-row transitions when given two stores.
"""
import sqlite3, json, collections, os, sys

CORPUS = '.corpus2/guava'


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

Q = """select r.id rid, r.line_number ln, f.relative_path sf, ts.name tn,
              tf.relative_path tf, ts.id tsid, ts.qualified_name tqn
       from brain_relationship r
       join brain_symbol s on s.id=r.source_symbol_id
       join brain_file f on f.id=s.file_id
       join brain_symbol ts on ts.id=r.target_symbol_id
       join brain_file tf on tf.id=ts.file_id
       where r.project_id=? and r.target_symbol_id is not null
         and r.relationship_type='calls' and f.language='java'"""


def verdicts(db):
    c = sqlite3.connect('file:%s?mode=ro' % db, uri=True, timeout=900)
    c.row_factory = sqlite3.Row
    pid = c.execute("select distinct project_id from brain_file where language='java'").fetchone()[0]
    own = {}
    for r in c.execute('select id,name,owner_symbol_id from brain_symbol'):
        own[r['id']] = (r['name'], r['owner_symbol_id'])

    def chain(sid):
        out, cur, n = [], sid, 0
        while cur and n < 20:
            v = own.get(cur)
            if not v:
                break
            out.append(v[0])
            cur = v[1]
            n += 1
        return out

    out = {}
    stat = collections.Counter()
    for r in c.execute(Q, (pid,)):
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
        v = 'OK' if is_ok else 'WRONG'
        if not is_ok:
            cand = [o for o in owners if '$' in o and o.split('$')[0] == tf]
            if cand:
                nested = cand[0].split('$', 1)[1]
                qn = r['tqn'] or ''
                if nested in set(chain(r['tsid'])) or ('.' + nested + '.') in qn or qn.endswith('.' + nested):
                    v = 'FP'
        out[r['rid']] = v
        stat[v] += 1
    c.close()
    return out, stat


def main():
    if len(sys.argv) != 3:
        print('usage: c5_oracle_cmp.py <before.db> <after.db>')
        sys.exit(2)
    b, sb = verdicts(sys.argv[1])
    a, sa = verdicts(sys.argv[2])
    print('== before ==', dict(sb))
    print('== after  ==', dict(sa))
    trans = collections.Counter()
    for rid, vb in b.items():
        va = a.get(rid)
        if va is None:
            trans[(vb, 'GONE(no longer bound)')] += 1
        else:
            trans[(vb, va)] += 1
    print('\n== transitions on rows present in BOTH (orally judged) ==')
    for k, n in sorted(trans.items(), key=lambda x: -x[1]):
        print(f'  {k[0]:7s} -> {k[1]:20s} {n:6d}')
    gain = trans[('WRONG', 'OK')]
    loss = trans[('OK', 'WRONG')]
    print(f'\n  WRONG->OK  : {gain}')
    print(f'  OK->WRONG  : {loss}   <-- MUST BE 0')
    json.dump(dict(before=dict(sb), after=dict(sa),
                   transitions={f'{k[0]}|{k[1]}': v for k, v in trans.items()}),
              open('.tmp-java-lane/c5/c5_oracle_cmp.json', 'w'), indent=1)
    return 0 if loss == 0 else 1


if __name__ == '__main__':
    sys.exit(main())
