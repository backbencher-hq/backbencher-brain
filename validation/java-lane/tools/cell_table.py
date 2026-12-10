"""Mechanism x binding-placement cell table over every compared row.
Prints the safety map the cause table cites."""
import sqlite3, json, collections, os, sys
sys.path.insert(0,'validation/java-lane/tools')
from receiver_extract import receiver_of, classify_receiver
def fqn(rel):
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
c=sqlite3.connect('file:.tmp-java-lane/jd2/before.db?mode=ro',uri=True,timeout=900); c.row_factory=sqlite3.Row
CORPUS='.corpus2/guava'; _lc={}
def lines_of(rel):
    if rel not in _lc:
        try: _lc[rel]=open(os.path.join(CORPUS,rel),encoding='utf-8',errors='replace').read().split('\n')
        except Exception: _lc[rel]=[]
    return _lc[rel]
XT=collections.Counter(); OK=collections.Counter(); WR=collections.Counter()
for r in c.execute("""select r.relationship_type t,r.line_number ln,f.relative_path sf,ts.name tn,tf.relative_path tf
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
    ok=bool(tf) and any(tf==o or tf.startswith(o+'.') or o.startswith(tf+'.') for o in owners)
    recv,flu=receiver_of(lines_of(r['sf']), r['ln'], r['tn'])
    m=classify_receiver(recv,flu)
    place='same-file' if r['tf']==r['sf'] else 'cross-file'
    XT[(m,place)]+=1; (OK if ok else WR)[(m,place)]+=1
print(f"{'mechanism':20s} {'placement':11s} {'compared':>9s} {'OK':>7s} {'WRONG':>7s} {'wrong%':>7s}")
print('-'*74)
for k in sorted(XT,key=lambda k:-XT[k]):
    print(f"{k[0]:20s} {k[1]:11s} {XT[k]:9d} {OK[k]:7d} {WR[k]:7d} {100*WR[k]/XT[k]:6.1f}%")
print('-'*74)
for pl in ('same-file','cross-file'):
    t=sum(v for k,v in XT.items() if k[1]==pl); w=sum(v for k,v in WR.items() if k[1]==pl)
    print(f"{'TOTAL '+pl:20s} {'':11s} {t:9d} {t-w:7d} {w:7d} {100*w/t:6.1f}%")
json.dump({f"{k[0]}||{k[1]}":{'compared':XT[k],'ok':OK[k],'wrong':WR[k]} for k in XT},
          open('.tmp-java-lane/jd2/cell_table.json','w'),indent=1)
