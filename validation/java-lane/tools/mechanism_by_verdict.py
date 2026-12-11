"""Cross-tab EVERY compared row (OK and WRONG) by mechanism.
Verdict from javac oracle only. This is what decides whether a refusal rule is safe."""
import sqlite3, json, collections, os, re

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

DB='.tmp-java-lane/jd2/before.db'; CORPUS='.corpus2/guava'
c=sqlite3.connect('file:%s?mode=ro'%DB,uri=True,timeout=900); c.row_factory=sqlite3.Row
_lc={}
def lines_of(rel):
    if rel not in _lc:
        try: _lc[rel]=open(os.path.join(CORPUS,rel),encoding='utf-8',errors='replace').read().split('\n')
        except Exception: _lc[rel]=[]
    return _lc[rel]
def receiver_of(L, ln, nm):
    if not (0 < ln <= len(L)): return None, False
    line=L[ln-1]; idx=line.find(nm)
    if idx<0: return None, False
    pre=line[:idx].rstrip()
    if not pre.endswith('.'): return '', False
    recv=pre[:-1].rstrip()
    if recv:
        m=re.search(r'([A-Za-z_$][A-Za-z0-9_$]*(?:\s*\([^()]*\))?(?:\.[A-Za-z_$][A-Za-z0-9_$]*)*)$', recv)
        return (m.group(1) if m else recv[-40:]).strip(), False
    j=ln-2
    while j>=0 and j>=ln-15:
        prev=L[j].strip()
        if prev and not prev.startswith('.') and not prev.endswith(';'):
            prev=prev.rstrip('.').rstrip()
            m=re.search(r'([A-Za-z_$][A-Za-z0-9_$]*(?:\s*\([^()]*\))?(?:\.[A-Za-z_$][A-Za-z0-9_$]*)*)$', prev)
            if m: return m.group(1).strip(), True
        j-=1
    return None, True

def mech_of(recv, fluent):
    if recv=='super': return 'super.'
    if recv=='this': return 'this.'
    if recv is not None and recv and re.fullmatch(r'[A-Z][A-Za-z0-9_$]*', recv): return 'static-type'
    if fluent: return 'fluent-chain'
    if recv is not None and '(' in recv: return 'method-call-chain'
    if recv is not None and '.' in recv: return 'dotted-chain'
    if recv is not None and recv and re.fullmatch(r'[a-z_$][A-Za-z0-9_$]*', recv): return 'simple-local'
    if recv=='': return 'unqualified'
    return 'not-recoverable'

XT=collections.Counter(); OKT=collections.Counter(); WRT=collections.Counter()
for r in c.execute("""select r.relationship_type t,r.line_number ln,f.relative_path sf,ts.name tn,tf.relative_path tf
 from brain_relationship r join brain_symbol s on s.id=r.source_symbol_id join brain_file f on f.id=s.file_id
 join brain_symbol ts on ts.id=r.target_symbol_id join brain_file tf on tf.id=ts.file_id
 where r.target_symbol_id is not null and f.language='java'"""):
    t=r['t']
    if t=='contains': continue
    cp=M[reactor(r['sf'])]; f=fqn(r['sf'])
    if f is None or f not in cp: continue
    per=cp[f].get(str(r['ln']))
    if per is None: continue
    hits=[(x[0],x[1]) for x in per if x[1]==r['tn']]
    if not hits: continue
    tf=fqn(r['tf']); owners={x[0] for x in hits}
    ok = bool(tf) and any(tf==o or tf.startswith(o+'.') or o.startswith(tf+'.') for o in owners)
    recv,fluent=receiver_of(lines_of(r['sf']), r['ln'], r['tn'])
    m=mech_of(recv,fluent)
    place='same-file' if r['tf']==r['sf'] else 'cross-file'
    XT[(m,place)]+=1
    (OKT if ok else WRT)[(m,place)]+=1

print("MECHANISM x BINDING-PLACEMENT: OK vs WRONG (whole compared population)")
print(f"{'mechanism':22s} {'placement':11s} {'total':>7s} {'OK':>7s} {'WRONG':>7s} {'wrong%':>7s}")
print("-"*75)
G=collections.Counter()
for k in sorted(XT, key=lambda k:-XT[k]):
    tot=XT[k]; ok=OKT[k]; wr=WRT[k]
    print(f"{k[0]:22s} {k[1]:11s} {tot:7d} {ok:7d} {wr:7d} {100*wr/tot:6.1f}%")
    G[k[1]]+=tot
print("-"*75)
for pl in ('same-file','cross-file'):
    tot=sum(v for k,v in XT.items() if k[1]==pl)
    wr=sum(v for k,v in WRT.items() if k[1]==pl)
    print(f"{'TOTAL '+pl:22s} {'':11s} {tot:7d} {tot-wr:7d} {wr:7d} {100*wr/tot:6.1f}%")
json.dump({f"{k[0]}||{k[1]}":{'total':XT[k],'ok':OKT[k],'wrong':WRT[k]} for k in XT},
          open('.tmp-java-lane/jd2/mechanism_by_verdict.json','w'),indent=1)
