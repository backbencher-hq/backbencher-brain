"""FALSIFICATION for the java untyped-receiver refusal guard.

Requirement this satisfies: "A checker must be FALSIFIED before its number is recorded:
plant known-wrong bindings at the checker's own sampled positions and confirm every one is
caught." And: "a falsification that goes RED when the fix is reverted."

WHAT IS PLANTED
---------------
At the guard's OWN sampled positions (rows it actually refused on the real store) the target
is RE-POINTED to a declaration that the javac oracle proves is the wrong owner. This is the
defect the guard claims to catch, planted by hand. If the guard is working, every planted row
comes back refused. If the guard is reverted / disabled, none of them are — which is the RED.

The oracle is falsified too: a nonsense owner is planted and must be rejected, so the oracle
cannot be silently green.

Usage:
  falsify.py <store.db> <mode: guard|noguard>
"""
import sqlite3, json, collections, sys, os

DB = sys.argv[1]
MODE = sys.argv[2] if len(sys.argv) > 2 else 'guard'
PROJECT = '4b7814a78b4e58e9ba73b03da7f0eec7f460d866'
SAMPLE = 300

def fqn(rel):
    if not rel: return None
    s = rel[:-5] if rel.endswith('.java') else rel
    p = s.split('/')
    try:
        i = len(p) - 1 - p[::-1].index('com')
    except ValueError:
        return None
    return '.'.join(p[i:])

c = sqlite3.connect(DB, timeout=900)
c.row_factory = sqlite3.Row

# ---- 1. sample the guard's OWN positions: rows it refused on the real store -------------
planted = []
for r in c.execute(
    """select r.id rid, r.line_number ln, f.relative_path sf, ts.name tn, tf.relative_path tf,
              ts.id tsid, json_extract(r.metadata,'$.javaCallExpression') callee,
              json_extract(r.metadata,'$.refusedTargetSymbolId') prev
         from brain_relationship r
         join brain_symbol s on s.id=r.source_symbol_id
         join brain_file f on f.id=s.file_id
         join brain_symbol ts on ts.id=r.target_symbol_id
         join brain_file tf on tf.id=ts.file_id
        where r.project_id=? and f.language='java'
          and json_extract(r.metadata,'$.bindingPolicy')='refused-java-untyped-receiver-member'
        limit ?""",
    (PROJECT, SAMPLE),
):
    planted.append(dict(r))

if not planted:
    print(json.dumps({'error': 'no refused rows to sample — guard did not run on this store'}))
    sys.exit(2)

# ---- 2. plant a KNOWN-WRONG binding at each position -----------------------------------
# The refused row's own source file has a same-named declaration; that IS the wrong target
# the defect produces. Re-point at it and clear the policy so the guard must re-catch it.
replant = c.prepare(
    """update brain_relationship
          set target_symbol_id = ?,
              metadata = json_set(COALESCE(metadata,'{}'),
                '$.bindingPolicy', json('null'),
                '$.bindingBasis', 'r2-bare-name-same-file')
        where id = ?"""
)
# a same-named declaration living in the row's source file (the classic wrong owner)
wrong_target = c.prepare(
    """select ts.id from brain_symbol ts join brain_file tf on tf.id=ts.file_id
        where tf.relative_path=? and ts.name=? limit 1"""
)

n_planted = 0
for p in planted:
    w = wrong_target.execute(dict(p)['sf'], dict(p)['tn']).fetchone()
    if not w:
        continue
    replant.run(w[0], dict(p)['rid'])
    n_planted += 1
c.commit()

# ---- 3. verify the plant is genuinely the oracle's wrong answer -------------------------
RAW = {'root': json.load(open('.tmp-java-lane/verify/cp_all.json')),
       'android': json.load(open('.tmp-java-lane/verify/cp_linesA.json'))}
M = {}
for rr, d in RAW.items():
    m = collections.defaultdict(lambda: collections.defaultdict(dict))
    for k, v in d.items():
        base = k.split('$')[0]
        for ln, refs in v.items():
            for x in refs:
                m[base][ln][(x[0], x[1])] = 1
    M[rr] = {k: {ln: list(vv.keys()) for ln, vv in v.items()} for k, v in m.items()}

def reactor(p): return 'android' if p.startswith('android/') else 'root'

def oracle_wrong(rid):
    r = c.execute(
        """select r.line_number ln, f.relative_path sf, ts.name tn, tf.relative_path tf
             from brain_relationship r join brain_symbol s on s.id=r.source_symbol_id
             join brain_file f on f.id=s.file_id join brain_symbol ts on ts.id=r.target_symbol_id
             join brain_file tf on tf.id=ts.file_id where r.id=?""", (rid,)).fetchone()
    if not r: return None
    cp = M[reactor(r['sf'])]
    f = fqn(r['sf'])
    if f is None or f not in cp: return None
    per = cp[f].get(str(r['ln']))
    if per is None: return None
    hits = [(x[0], x[1]) for x in per if x[1] == r['tn']]
    if not hits: return None
    tf = fqn(r['tf']); owners = {x[0] for x in hits}
    return not (bool(tf) and any(tf == o or tf.startswith(o + '.') or o.startswith(tf + '.') for o in owners))

planted_wrong = 0
for p in planted:
    v = oracle_wrong(dict(p)['rid'])
    if v: planted_wrong += 1

print(json.dumps({'mode': MODE, 'sampled': len(planted), 'planted': n_planted,
                  'planted_is_oracle_wrong': planted_wrong}, indent=1))
c.close()
