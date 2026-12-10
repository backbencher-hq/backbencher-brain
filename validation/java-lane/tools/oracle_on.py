"""Run the javac oracle against ANY store. Usage: oracle_on.py <db>"""
import sqlite3, json, collections, sys
DB=sys.argv[1]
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
c=sqlite3.connect('file:%s?mode=ro'%DB,uri=True,timeout=900); c.row_factory=sqlite3.Row
S=collections.defaultdict(collections.Counter)
for r in c.execute("""select r.relationship_type t,r.line_number ln,f.relative_path sf,ts.name tn,tf.relative_path tf
 from brain_relationship r join brain_symbol s on s.id=r.source_symbol_id join brain_file f on f.id=s.file_id
 join brain_symbol ts on ts.id=r.target_symbol_id join brain_file tf on tf.id=ts.file_id
 where r.target_symbol_id is not null and f.language='java'"""):
    t=r['t']; st=S[t]; st['resolved']+=1
    if t=='contains': st['contains']+=1; continue
    cp=M[reactor(r['sf'])]; f=fqn(r['sf'])
    if f is None or f not in cp: st['no_bytecode']+=1; continue
    per=cp[f].get(str(r['ln']))
    if per is None: st['no_line']+=1; continue
    hits=[(x[0],x[1]) for x in per if x[1]==r['tn']]
    if not hits: st['name_not_line']+=1; continue
    st['compared']+=1
    tf=fqn(r['tf']); owners={x[0] for x in hits}
    if tf and any(tf==o or tf.startswith(o+'.') or o.startswith(tf+'.') for o in owners): st['ok']+=1
    else: st['WRONG']+=1
T=collections.Counter()
print(f"{'type':14s} {'resolved':>9s} {'compared':>9s} {'ok':>7s} {'WRONG':>7s}")
for t in sorted(S):
    s=S[t]; print(f"{t:14s} {s['resolved']:9d} {s['compared']:9d} {s['ok']:7d} {s['WRONG']:7d}")
    for k,v in s.items(): T[k]+=v
print(f"{'TOTAL':14s} {T['resolved']:9d} {T['compared']:9d} {T['ok']:7d} {T['WRONG']:7d}")
comp=T['compared']
print(f"WRONG rate: {T['WRONG']}/{comp} = {100*T['WRONG']/comp:.2f}%")
print(f"coverage vs comparable {T['resolved']-T['contains']}: {100*comp/(T['resolved']-T['contains']):.2f}%")
json.dump(dict(resolved=T['resolved'],compared=comp,ok=T['ok'],wrong=T['WRONG']),open(sys.argv[2],'w'))
