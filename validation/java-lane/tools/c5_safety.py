"""STEP 1 (C5 lane): the SAFETY control.

A discriminator is only usable if it separates the 282 WRONG from the 1,121 OK
rows in the SAME cell (static-type receiver, cross-file binding). This script
computes every candidate on the WHOLE cell and cross-tabulates against the
javac verdict.

Candidates:
  A  bound file declares no type whose simple name == receiver
     ("the store did not even land on a Foo when the source wrote Foo.")
  B  the source file explicitly imports `receiver` as a single-type import
  C  that import's FQN equals the bound target's file FQN  (agreement)
  D  source's own package declares the receiver type (local uniqueness)
"""
import json, sqlite3, collections, os, sys

OUT = '.tmp-java-lane/c5'
DB = '.tmp-java-lane/jd2/before.db'
CORPUS = '.corpus2/guava'
os.makedirs(OUT, exist_ok=True)

sys.path.insert(0, 'validation/java-lane/tools')
from receiver_extract import receiver_of, classify_receiver

rows_data = json.load(open(os.path.join(OUT, 'c5_rows.json')))
WRONG_RIDS = {r['rid'] for r in rows_data['rows']}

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


OWN = {}
for r in c.execute('select id,name,owner_symbol_id,symbol_type from brain_symbol'):
    OWN[r['id']] = (r['name'], r['owner_symbol_id'], r['symbol_type'])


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


TYPE_KINDS = {'class', 'interface', 'enum', 'record', 'annotation', 'type'}

# types by (file, simple name)
types_in_file = collections.defaultdict(set)
for sid, v in OWN.items():
    pass
by_file_name = collections.defaultdict(list)
for r in c.execute("""select s.id,s.name,s.symbol_type,f.relative_path p
                      from brain_symbol s join brain_file f on f.id=s.file_id
                      where f.language='java'"""):
    if r['symbol_type'] in TYPE_KINDS:
        by_file_name[(r['p'], r['name'])].append(r['id'])

type_by_key = collections.defaultdict(set)
for r in c.execute("""select s.id,s.name,s.symbol_type,f.relative_path p
                      from brain_symbol s join brain_file f on f.id=s.file_id
                      where f.language='java'"""):
    if r['symbol_type'] in TYPE_KINDS:
        pk = pkg_of(r['p'])
        if pk:
            type_by_key[(reactor(r['p']), pk, r['name'])].add(r['id'])

# imports: file -> list of (import_path, imported_name)
imports = collections.defaultdict(list)
for r in c.execute("""select f.relative_path p, i.import_path ip, i.imported_name n
                      from brain_import i join brain_file f on f.id=i.file_id
                      where f.language='java'"""):
    imports[r['p']].append((r['ip'], r['n']))

QW = """select r.id rid, r.relationship_type t, r.line_number ln, f.relative_path sf,
 ts.name tn, tf.relative_path tf, ts.qualified_name tqn, ts.id tsid,
 json_extract(r.metadata,'$.javaCallExpression') callee
 from brain_relationship r
 join brain_symbol s  on s.id  = r.source_symbol_id
 join brain_file   f  on f.id  = s.file_id
 join brain_symbol ts on ts.id = r.target_symbol_id
 join brain_file   tf on tf.id = ts.file_id
 where r.target_symbol_id is not null and f.language='java'"""

cell = []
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
    if m != 'static-type' or place != 'cross-file':
        continue
    verdict = 'OK' if is_ok else ('FP' if is_fp else 'WRONG')

    # A — bound file declares a type whose simple name == receiver
    a_bound_file_declares_recv_type = bool(by_file_name.get((r['tf'], recv)))
    # B — explicit single-type import of `recv` in the source file
    imp_targets = []
    for (ip, n) in imports.get(r['sf'], []):
        if not ip:
            continue
        # single-type import: path ends with '.Receiver', imported_name == Receiver
        if n == recv and ip.endswith('.' + recv):
            imp_targets.append(ip)
    b_imported = bool(imp_targets)
    b_import_fqn = imp_targets[0] if imp_targets else None
    # C — that import agrees with the bound target's file
    cf = fqn(r['tf'])
    c_import_agrees = bool(b_import_fqn and cf and (b_import_fqn == cf))
    # D — receiver type declared in the source's own package
    d_local = len(type_by_key.get((reactor(r['sf']), pkg_of(r['sf']) or '', recv), set())) == 1

    cell.append(dict(rid=r['rid'], verdict=verdict, sf=r['sf'], ln=r['ln'], tn=r['tn'],
                     tf=r['tf'], recv=recv, callee=r['callee'], owners=sorted(owners),
                     A=a_bound_file_declares_recv_type, B=b_imported, Bfqn=b_import_fqn,
                     C=c_import_agrees, D=d_local,
                     src=(lines_of(r['sf'])[r['ln']-1].strip() if 0 < r['ln'] <= len(lines_of(r['sf'])) else '')))

print('cell size (static-type, cross-file):', len(cell))
print('verdicts:', collections.Counter(x['verdict'] for x in cell))
json.dump(cell, open(os.path.join(OUT, 'c5_cell.json'), 'w'), indent=1)

print('\n%-3s %8s %8s %8s %8s' % ('', 'OK', 'WRONG', 'FP', 'total'))
for k in ('A', 'B', 'C', 'D'):
    n = {v: sum(1 for x in cell if x[k] and x['verdict'] == v) for v in ('OK', 'WRONG', 'FP')}
    t = sum(1 for x in cell if x[k])
    print('%-3s %8d %8d %8d %8d' % (k, n['OK'], n['WRONG'], n['FP'], t))
    neg = {v: sum(1 for x in cell if not x[k] and x['verdict'] == v) for v in ('OK', 'WRONG', 'FP')}
    print('    NOT %-3s %4d %8d %8d %8d' % ('', neg['OK'], neg['WRONG'], neg['FP'],
                                           sum(1 for x in cell if not x[k])))

print('\n== A (bound file declares no type named receiver): purity ==')
a_true = [x for x in cell if not x['A']]
print('  !A rows:', len(a_true), ' of which WRONG:', sum(1 for x in a_true if x['verdict'] == 'WRONG'),
      ' OK:', sum(1 for x in a_true if x['verdict'] == 'OK'), ' FP:', sum(1 for x in a_true if x['verdict'] == 'FP'))

print('\n== B (explicit single-type import of receiver) ==')
b_yes = [x for x in cell if x['B']]
print('  B rows:', len(b_yes), collections.Counter(x['verdict'] for x in b_yes))
print('\n== B & !A (import present AND bound file cannot be the type) ==')
ba = [x for x in cell if x['B'] and not x['A']]
print('  rows:', len(ba), collections.Counter(x['verdict'] for x in ba))
print('\n== B & !A & !C (import disagrees with bound file) ==')
bac = [x for x in cell if x['B'] and not x['A'] and not x['C']]
print('  rows:', len(bac), collections.Counter(x['verdict'] for x in bac))
print('\n== import agrees with bound file (C) ==')
cy = [x for x in cell if x['C']]
print('  C rows:', len(cy), collections.Counter(x['verdict'] for x in cy))
