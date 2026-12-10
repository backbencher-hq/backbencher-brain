"""PAIRED test: same relationship ids decided in BOTH stores. Proves which rows moved
and that no row went OK -> WRONG. Oracle verdicts only."""
import sqlite3, json, collections, sys
def fqn(rel):
    if not rel: return None
    s=rel[:-5] if rel.endswith('.java') else rel
    p=s.split('/')
    try: i=len(p)-1-p[::-1].index('com')
    except ValueError: return None
    return '.'.join(p[i:])
def reactor(p): return 'android' if p.startswith('android/') else 'root'
RAW={'root':json.load(open('.tmp-java-lane/verify/cp_all.json')),
     'android':json.load(open('.tmp-java-lane/verify/cp_linesA.json'))}
M={}
for r,d in RAW.items():
    m=collections.defaultdict(lambda: collections.defaultdict(dict))
    for k,v in d.items():
        base=k.split('$')[0]
        for ln,refs in v.items():
            for x in refs: m[base][ln][(x[0],x[1])]=1
    M[r]={k:{ln:list(vv.keys()) for ln,vv in v.items()} for k,v in m.items()}
def verdicts(db):
    c=sqlite3.connect('file:%s?mode=ro'%db,uri=True,timeout=900); c.row_factory=sqlite3.Row
    out={}
    for r in c.execute("""select r.id rid,r.relationship_type t,r.line_number ln,f.relative_path sf,
      ts.name tn,tf.relative_path tf
      from brain_relationship r join brain_symbol s on s.id=r.source_symbol_id join brain_file f on f.id=s.file_id
      join brain_symbol ts on ts.id=r.target_symbol_id join brain_file tf on tf.id=ts.file_id
      where r.target_symbol_id is not null and f.language='java'"""):
        if r['t']=='contains': continue
        cp=M[reactor(r['sf'])]; f=fqn(r['sf'])
        if f is None or f not in cp: continue
        per=cp[f].get(str(r['ln']))
        if per is None: continue
        hits=[(x[0],x[1]) for x in per if x[1]==r['tn']]
        if not hits: continue
        tf=fqn(r['tf']); owners={x[0] for x in hits}
        out[r['rid']] = bool(tf) and any(tf==o or tf.startswith(o+'.') or o.startswith(tf+'.') for o in owners)
    c.close(); return out
B=verdicts('.tmp-java-lane/jd2/before.db')
A=verdicts('.tmp-java-lane/jd2/after.db')
both=set(B)&set(A)
mv=collections.Counter()
for k in both:
    mv[('OK' if B[k] else 'WRONG')+'-'+('OK' if A[k] else 'WRONG')]+=1
print(f"decided in BOTH stores : {len(both)}")
print(f"  WRONG->OK  (fixed)   : {mv['WRONG-OK']}")
print(f"  OK->WRONG  (BROKEN)  : {mv['OK-WRONG']}")
print(f"  WRONG->WRONG         : {mv['WRONG-WRONG']}")
print(f"  OK->OK               : {mv['OK-OK']}")
removed_wrong=len([k for k in B if B[k]==False and k not in A])
removed_ok   =len([k for k in B if B[k]==True  and k not in A])
added=len([k for k in A if k not in B])
print(f"\nleft the comparable population (refused):")
print(f"  were WRONG : {removed_wrong}")
print(f"  were OK    : {removed_ok}   <-- cost of the guard")
print(f"newly comparable in AFTER: {added}")
json.dump(dict(both=len(both),wrong_to_ok=mv['WRONG-OK'],ok_to_wrong=mv['OK-WRONG'],
  wrong_wrong=mv['WRONG-WRONG'],ok_ok=mv['OK-OK'],removed_wrong=removed_wrong,removed_ok=removed_ok),
  open('.tmp-java-lane/jd2/paired.json','w'),indent=1)
