import pickle,json,collections,sqlite3,os,re
stage='.tmp-julia-stage'
dn,df,fl,fc=pickle.load(open('validation/second-lanes/julia/_tmp-scan5.pkl','rb'))
db=sqlite3.connect(".tmp-julia/projects/1367a55298f0f06802ee7d4d2c39fdc7483318a0/brain.db")
rows=[l.rstrip("\n").split("\t") for l in open("validation/second-lanes/julia/_tmp-unexplained.tsv") if l.strip()][1:]
# each row: pop kind tgt leaf file ln src sym ls le hasErr lineInErrRange
# store sets
s_any=collections.defaultdict(list)
for name,qn,st,path,ln in db.execute("select s.name,s.qualified_name,s.symbol_type,f.relative_path,s.line_start from brain_symbol s join brain_file f on f.id=s.file_id where f.language='julia'"):
    s_any[name].append((qn,st,path,ln))
vocab=json.load(open('validation/second-lanes/julia/_tmp-cvocab.json'))
allv=set().union(*[set(x) for x in vocab.values()])
gen=json.load(open('validation/second-lanes/julia/_tmp-gen3.json'))
imp=json.load(open('validation/second-lanes/julia/_tmp-explicit-imports.json'))
projs=json.load(open('validation/second-lanes/julia/_tmp-projects.json'))
def repo(f): return f.split('/',1)[0]
# present packages: repo roots, project names, stdlib dirs with dirs present
present=set()
for rel in projs:
    txt=open(os.path.join(stage,rel),encoding='utf-8',errors='ignore').read()
    m=re.search(r'^\s*name\s*=\s*"([^"]+)"',txt,re.M)
    if m: present.add(m.group(1))
present.update(['Base','Core','Compiler','JuliaSyntax','JuliaLowering','Random','REPL','InteractiveUtils','Dates','LibGit2','Artifacts','Base64','CRC32c','FileWatching','Future','Logging','Markdown','Mmap','Printf','Profile','Serialization','SharedArrays','Sockets','SuiteSparse_jll','Test','TOML','Unicode','UUIDs'])
# roots dir names as packages
for d in os.listdir(stage):
    present.add(d.replace('.jl',''))
# stdlib dirs present in stage
for d in os.listdir(os.path.join(stage,'julia','stdlib')):
    present.add(d); present.add(d.replace('_jll',''))
# clean scan decl index
anydecl=collections.defaultdict(list)
for k,v in df.items():
    for x in v: anydecl[x[0]].append((k,x[1],x[2],x[3]))
# project deps: map repo dir -> deps set; map nearest project dir for file
def parse_project(path):
    out={'deps':set(),'extras':set(),'weakdeps':set()}
    sec=None
    try: txt=open(path,encoding='utf-8',errors='ignore').read()
    except: return out
    for l in txt.split('\n'):
        s=l.strip()
        if s.startswith('[') and s.endswith(']'):
            sec=s[1:-1].strip().lower(); continue
        if sec in ('deps','extras','weakdeps','targets') and '=' in s:
            k=s.split('=',1)[0].strip()
            if sec=='targets':
                v=s.split('=',1)[1]
                for tok in v.replace('"',' ').replace('[',' ').replace(']',' ').replace(',',' ').split():
                    if tok in ('deps','extras','weakdeps'): continue
                    out.setdefault('targets',set()).add((k,tok)) if False else None
                    out['deps'].add(tok) if False else None
                # targets lists names; treat names as deps for the target
                out['deps'].update(t for t in v.replace('"',' ').replace('[',' ').replace(']',' ').replace(',',' ').split() if t not in ('deps','extras','weakdeps'))
                continue
            if len(k)==1 and k.isalpha() and s[1:].lstrip().startswith('='): pass
            out[sec if sec!='targets' else 'deps'].add(k)
    return out
projcache={}
def project_of(rel):
    # nearest ancestor dir with Project.toml
    d=os.path.dirname(rel)
    while True:
        p=os.path.join(stage,d,'Project.toml') if d else os.path.join(stage,'Project.toml')
        if os.path.exists(p):
            if p not in projcache: projcache[p]=parse_project(p)
            return d, projcache[p]
        if not d: return '', {'deps':set(),'extras':set(),'weakdeps':set()}
        d=os.path.dirname(d)
# tag each row
def where_bound(r):
    f=r[4]; ln=int(r[5]); leaf=r[3]
    lines=fl.get(f,[])
    lo=max(0,ln-6); hi=min(len(lines),ln)
    for l in lines[lo:hi]:
        # find 'where' then { ... }
        i=l.find('where')
        while i>=0:
            j=l.find('{',i)
            if j>=0:
                k=l.find('}',j)
                if k>0:
                    inside=l[j+1:k]
                    for part in inside.split(','):
                        nm=part.strip().split('<')[0].strip()
                        if nm==leaf: return True
            i=l.find('where',i+1)
    return False
def embedded_decl(r):
    # declaration inside triple-quoted string: scan7 style not available; use file raw + simple: take row leaf and search file text for decl before row line? skip
    return False
def sameassign(r):
    f=r[4]; leaf=r[3]; ln=int(r[5])
    ds=[x for x in df.get(f,[]) if x[0]==leaf]
    if not ds: return None
    d=ds[0]
    if d[2]=='assign' and int(d[1])<=ln: return d
    return None
c=collections.Counter()
out=[]
for r in rows:
    f=r[4]; leaf=r[3]; tgt=r[2]; ln=int(r[5]); kind=r[1]
    tags=[]
    if leaf in allv and (('.' not in tgt) or tgt.rsplit('.',1)[0] in {'Core','Base','Intrinsics','Core.Intrinsics','Core.Compiler','Base.CoreLogging'}):
        tags.append('rt')
    if leaf in allv and tgt.startswith('I.'):
        tags.append('rt-alias')
    if leaf in allv and tgt.startswith('Compiler.'):
        tags.append('rt-compiler')
    g=gen.get(leaf)
    if g: tags.append('gen')
    sd=[x for x in df.get(f,[]) if x[0]==leaf]
    if sd: tags.append('samdecl:'+sd[0][2])
    if f.endswith('_ir.jl'): tags.append('ir')
    if kind in ('exports','decorates'): tags.append(kind)
    if where_bound(r): tags.append('where')
    if leaf=='this': tags.append('denylist')
    if leaf in s_any: tags.append('store')
    if leaf in anydecl: tags.append('anydecl')
    # project / imports
    d,proj=project_of(f)
    if tgt and '.' in tgt:
        root=tgt.split('.')[0]
        if root in present: tags.append('q-present')
        elif root in proj['deps']: tags.append('q-dep')
        else: tags.append('q-other')
    else:
        # bare: file has explicit import of leaf from absent pkg? or pkgImports in file
        pass
    c[tuple(tags)]+=1
    out.append((r,tags))
print("tag combos:")
for k,v in c.most_common(40): print(f"{v:5d} {k}")
import json as J
J.dump([[r,t] for r,t in out], open('validation/second-lanes/julia/_tmp-cls.json','w'), ensure_ascii=False)
